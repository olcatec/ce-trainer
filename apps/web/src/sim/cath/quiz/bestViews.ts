/**
 * 遊んだパターンの形で「病変がよく見える角度」を選ぶ(2026-12-12 オーナー決定: パターンごとに計算し直す)。
 * 候補は、実際によく撮る角度(CardioSYNTAX の 14,219 動画の上位。左 10・右 6)と、それを詰める格子(LAO −45〜60 を 15° ごと・
 * 頭側 −40〜40 を 10° ごと)。よく撮る角度には少し点を足し、差が小さければそちらを選ぶ(実際は角度を少し詰めて撮る)。
 * 良さ = 病変の短縮が少ない(病変の向きとビームのなす角の sin)− 病変の近くに写るほかの血管の重なり。
 * 選ぶのは 2 つ(1 つ目と、どちらかの軸で 30° 以上離れた 2 つ目)
 */
import { Vector3 } from 'three'
import type { VesselName } from '../aortaCore'
import type { CoronaryTree } from '../coronaryCore'
import { FEATURE_KIND, type LesionSpec } from '../lesionSpec'
import { lesionPoint } from '../review/vesselTubes'
import { beamDirection, type CarmAngles } from '@/sim/shared/xray/carmCamera'
import type { CathView } from './caseDoc'
import { injectedSide } from './findings'
import type { Rhythm } from '@/sim/cath/core'
import { viewFraming } from '@/sim/cath/quiz/viewFraming'

/** 実際によく撮る角度(LAO・頭側が正)。CardioSYNTAX の上位 */
export const COMMON_VIEWS: Record<VesselName, readonly CarmAngles[]> = {
  lca: [
    { lao: -15, cranial: -15 },
    { lao: 0, cranial: 0 },
    { lao: 30, cranial: -30 },
    { lao: -30, cranial: 30 },
    { lao: 15, cranial: 15 },
    { lao: 0, cranial: 30 },
    { lao: -30, cranial: 15 },
    { lao: 15, cranial: -30 },
    { lao: 15, cranial: 30 },
    { lao: -15, cranial: 15 }
  ],
  rca: [
    { lao: 30, cranial: 0 },
    { lao: 15, cranial: 15 },
    { lao: 15, cranial: 0 },
    { lao: 30, cranial: 15 },
    { lao: 0, cranial: 30 },
    { lao: 15, cranial: 30 }
  ]
}

export interface RankedView extends CathView {
  /** 病変の写る長さの割合(1: 短縮なし) */
  foreshortening: number
  /** 病変の近くに重なって写る、ほかの血管の点の数 */
  overlap: number
  score: number
}

/** 重なりとみなす、写った距離のゆとり(mm)と、病変のまわりで数えない範囲(mm。病変から出る枝は必ず近くにある) */
const OVERLAP_MARGIN_MM = 1
const NEAR_LESION_MM = 6
/** 重なりの点がこの数で、短縮 1 つ分の重さ */
const OVERLAP_FULL = 6
/** よく撮る角度に足す点 */
const COMMON_BONUS = 0.08

/** 候補の角度(よく撮る角度と、格子) */
function _candidates(vessel: VesselName): { angles: CarmAngles; common: boolean }[] {
  const list = COMMON_VIEWS[vessel].map(angles => ({ angles, common: true }))
  for (let lao = -45; lao <= 60; lao += 15)
    for (let cranial = -40; cranial <= 40; cranial += 10) {
      // 深い LAO に強い頭尾の傾きを重ねる角度は、実際にはまず撮らない
      if (lao >= 60 && Math.abs(cranial) > 20) continue
      if (list.some(c => c.angles.lao === lao && c.angles.cranial === cranial)) continue
      list.push({ angles: { lao, cranial }, common: false })
    }
  return list
}

const _at = (tree: CoronaryTree, i: number) =>
  new Vector3(tree.points[i * 5], tree.points[i * 5 + 1], tree.points[i * 5 + 2])

/** 潰瘍のくぼみ・解離の偽腔が内腔の横に分かれる向き。血栓など内腔の中の影は除く。 */
function _wallDirection(tree: CoronaryTree, index: number, axis: Vector3) {
  const { list, points, anchor } = tree.features
  for (const f of list) {
    if (f.kind !== FEATURE_KIND.lumen && f.kind !== FEATURE_KIND.stain) continue
    const i = f.first + Math.floor(f.count / 2)
    const at = anchor[i]!
    if (at < 0 || Math.abs(at - index) > 8 || tree.segments[at] !== tree.segments[index]) continue
    const radial = new Vector3().fromArray(points, i * 5).sub(_at(tree, at))
    radial.addScaledVector(axis, -radial.dot(axis))
    if (radial.length() > tree.points[at * 5 + 3]!) return radial.normalize()
  }
  return null
}

export function rankViews(
  tree: CoronaryTree,
  lesion: Pick<LesionSpec, 'segment' | 'position_pct'>,
  rhythm?: Rhythm
): RankedView[] {
  const point = lesionPoint(tree, lesion)
  if (!point) return []
  const vessel = injectedSide(lesion.segment)
  const branch = tree.branches.find(b => point.index >= b.first && point.index < b.first + b.count)!
  const last = branch.first + branch.count - 1
  const before = Math.max(point.index - 5, branch.first)
  const after = Math.min(point.index + 5, last)
  const framing = rhythm && viewFraming(tree, [before, point.index, after], rhythm)
  const refs = [before, after].map(i => _at(tree, i))
  const direction = _at(tree, Math.min(point.index + 3, last))
    .sub(_at(tree, Math.max(point.index - 3, branch.first)))
    .normalize()
  const wall = _wallDirection(tree, point.index, direction)
  // 重なりを数える点: 同じ側の、細い枝でない枝の点(病変のまわりは数えない)
  const side = tree.side[point.index]
  const others: { position: Vector3; radius: number; sameBranch: boolean }[] = []
  tree.branches.forEach((b, k) => {
    if (tree.names[k]!.startsWith('twig') || tree.names[k]!.startsWith('septal')) return
    for (let i = b.first; i < b.first + b.count; i++) {
      if (tree.side[i] !== side) continue
      const position = _at(tree, i)
      if (b === branch && position.distanceTo(point.position) < NEAR_LESION_MM) continue
      others.push({ position, radius: tree.points[i * 5 + 3]!, sameBranch: b === branch })
    }
  })
  return _candidates(vessel)
    .map(({ angles, common }) => {
      const beam = beamDirection(angles)
      const normal = new Vector3().crossVectors(direction, beam)
      const foreshortening = normal.length()
      const separation = wall ? Math.abs(normal.dot(wall)) : 0
      // 投影面での距離。最狭部に加え、前後約 5 mm の参照部に別の枝が重なる角度も避ける。
      const delta = new Vector3()
      const overlaps = (p: Vector3, q: Vector3, radius: number) => {
        delta.subVectors(p, q)
        return delta.lengthSq() - delta.dot(beam) ** 2 < radius ** 2
      }
      let overlap = 0
      let refOverlap = 0
      for (const o of others) {
        const margin = o.radius + OVERLAP_MARGIN_MM
        if (
          o.position.distanceToSquared(point.position) >= NEAR_LESION_MM ** 2 &&
          overlaps(o.position, point.position, point.radius + margin)
        )
          overlap++
        if (
          !o.sameBranch &&
          (overlaps(o.position, refs[0]!, margin) || overlaps(o.position, refs[1]!, margin))
        )
          refOverlap++
      }
      const score =
        foreshortening -
        Math.min(1, overlap / OVERLAP_FULL) +
        (common ? COMMON_BONUS : 0) -
        Math.min(0.12, refOverlap * 0.02) -
        (framing?.(angles) ?? 0) +
        0.45 * separation
      return { vessel, ...angles, foreshortening, overlap, score }
    })
    .sort((a, b) => b.score - a.score)
}

/** よく見える角度を 2 つ(2 つ目は 1 つ目とどちらかの軸で 30° 以上離れたもの) */
export function bestViews(
  tree: CoronaryTree,
  lesion: Pick<LesionSpec, 'segment' | 'position_pct'>,
  rhythm?: Rhythm
): RankedView[] {
  const ranked = rankViews(tree, lesion, rhythm)
  const first = ranked[0]
  if (!first) return []
  const second = ranked.find(
    v => Math.abs(v.lao - first.lao) >= 30 || Math.abs(v.cranial - first.cranial) >= 30
  )
  return second ? [first, second] : [first]
}
