/**
 * 結果の画面の 3D: 冠動脈の木(コアの CoronaryTree)を、点ごとの太さのままの管にする(狭窄は細く・閉塞は糸のように見える)。
 * 色は冠動脈ごと(左前下行枝と左主幹部・左回旋枝・右冠動脈)。責任病変の点と、区域の番号を置く点も決める
 */
import { BufferAttribute, BufferGeometry, Color, Vector3 } from 'three'
import { SEGMENT_LABELS, type CoronaryTree } from '../coronaryCore'
import { vesselGroup, VESSEL_GROUPS } from '@/sim/cath/review/vesselFocus'
import type { LesionSpec } from '../lesionSpec'
import { coronaryOf, type CoronaryName } from '../quiz/findings'
import { segmentRuns } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '../xray/vesselLayer'

export type TreeLike = Pick<CoronaryTree, 'points' | 'branches' | 'side' | 'segments'> & {
  /** 追加した末梢枝の先頭の番号 → 分岐した元の点の番号 */
  terminalOrigins?: ReadonlyMap<number, number>
}

/** 管の周りの頂点の数 */
export const RADIAL = 10
/** 管の太さの下限(mm。閉塞でも、つながりが見えるように) */
export const MIN_RADIUS_MM = 0.25
/** 冠動脈ごとの色(凡例と同じ) */
export const CORONARY_COLORS: Record<CoronaryName, number> = {
  lmt: 0xf05252,
  lad: 0xf05252,
  lcx: 0x4f8ff7,
  rca: 0x2fbf71
}

const _at = (tree: TreeLike, i: number) =>
  new Vector3(
    tree.points[i * POINT_STRIDE],
    tree.points[i * POINT_STRIDE + 1],
    tree.points[i * POINT_STRIDE + 2]
  )
const _radius = (tree: TreeLike, i: number) => tree.points[i * POINT_STRIDE + 3]!

/**
 * 点ごとの冠動脈。区域の番号の無い点(中隔枝・小さな枝など)は、その枝の起始に一番近い、番号のある点に合わせる
 */
export function pointCoronaries(tree: TreeLike): CoronaryName[] {
  const count = tree.points.length / POINT_STRIDE
  const result: (CoronaryName | null)[] = Array.from({ length: count }, (_, i) => {
    const label = SEGMENT_LABELS[tree.segments[i]!]
    return label ? coronaryOf(label) : null
  })
  const labelled = result.flatMap((name, i) => (name ? [i] : []))
  for (const branch of tree.branches) {
    const parent = tree.terminalOrigins?.get(branch.first)
    if (parent !== undefined) {
      result.fill(result[parent]!, branch.first, branch.first + branch.count)
      continue
    }
    const origin = _at(tree, branch.first)
    let nearest: CoronaryName = tree.side[branch.first] === 1 ? 'rca' : 'lad'
    let best = Infinity
    for (const i of labelled) {
      if (tree.side[i] !== tree.side[branch.first]) continue
      const distance = _at(tree, i).distanceToSquared(origin)
      if (distance < best) [best, nearest] = [distance, result[i]!]
    }
    for (let i = branch.first; i < branch.first + branch.count; i++) result[i] ??= nearest
  }
  return result.map(name => name ?? 'lad')
}

/** 主要な血管の枝か(AHA の区域の番号のある点を含む。中隔枝・右室枝・小さな枝は入らない) */
export function isMainBranch(tree: TreeLike, branch: { first: number; count: number }): boolean {
  for (let i = branch.first; i < branch.first + branch.count; i++) if (tree.segments[i]) return true
  return false
}

/**
 * 枝ごとの管(位置・法線・色)。管の向きは、前の輪の向きを引き継いでねじれないようにする。
 * mainOnly のときは主要な血管の枝だけ
 */
export function buildVesselGeometry(tree: TreeLike, mainOnly = false): BufferGeometry {
  const coronaries = pointCoronaries(tree)
  const positions: number[] = []
  const normals: number[] = []
  const colors: number[] = []
  const groups: number[] = []
  const index: number[] = []
  const color = new Color()
  for (const branch of tree.branches) {
    if (branch.count < 2 || (mainOnly && !isMainBranch(tree, branch))) continue
    const last = branch.first + branch.count - 1
    const minRadius = tree.terminalOrigins?.has(branch.first) ? 0 : MIN_RADIUS_MM
    let normal: Vector3 | null = null
    for (let i = branch.first; i <= last; i++) {
      const p = _at(tree, i)
      const tangent = _at(tree, Math.min(i + 1, last))
        .sub(_at(tree, Math.max(i - 1, branch.first)))
        .normalize()
      if (normal) normal.addScaledVector(tangent, -normal.dot(tangent))
      if (!normal || normal.lengthSq() < 1e-6) {
        const helper = Math.abs(tangent.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)
        normal = helper.cross(tangent)
      }
      normal.normalize()
      const binormal = new Vector3().crossVectors(tangent, normal)
      const r = Math.max(minRadius, _radius(tree, i))
      const group = VESSEL_GROUPS.indexOf(vesselGroup(coronaries[i]!))
      color.setHex(CORONARY_COLORS[coronaries[i]!])
      const ring = positions.length / 3
      for (let j = 0; j < RADIAL; j++) {
        const angle = (2 * Math.PI * j) / RADIAL
        const dir = normal
          .clone()
          .multiplyScalar(Math.cos(angle))
          .addScaledVector(binormal, Math.sin(angle))
        positions.push(p.x + dir.x * r, p.y + dir.y * r, p.z + dir.z * r)
        normals.push(dir.x, dir.y, dir.z)
        groups.push(group)
        colors.push(color.r, color.g, color.b)
      }
      if (i === branch.first) continue
      const previous = ring - RADIAL
      for (let j = 0; j < RADIAL; j++) {
        const k = (j + 1) % RADIAL
        // 周方向 × 接線が外向き。手前の面で深度と光沢を計算する。
        index.push(previous + j, ring + k, ring + j, previous + j, previous + k, ring + k)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('vesselGroup', new BufferAttribute(new Uint8Array(groups), 1))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  geometry.setIndex(index)
  return geometry
}

export interface TreePoint {
  index: number
  position: Vector3
  radius: number
}

/**
 * 責任病変の点。区域の中の位置(position_pct)の点から、前後 8 点(およそ 8 mm)で一番細い所(狭窄の芯)。
 * 区域が木に無ければ null
 */
export function lesionPoint(
  tree: TreeLike,
  lesion: Pick<LesionSpec, 'segment' | 'position_pct'>
): TreePoint | null {
  const run = segmentRuns(tree).get((SEGMENT_LABELS as readonly string[]).indexOf(lesion.segment))
  if (!run?.length) return null
  const at = Math.round((lesion.position_pct / 100) * (run.length - 1))
  let best = run[at]!
  for (let k = Math.max(0, at - 8); k <= Math.min(run.length - 1, at + 8); k++)
    if (_radius(tree, run[k]!) < _radius(tree, best)) best = run[k]!
  return { index: best, position: _at(tree, best), radius: _radius(tree, best) }
}

/** 区域の番号のある点の、区域と区域の中の位置(病変の position_pct と同じ数え方)。押して病変を置くのに使う */
export interface SegmentPosition {
  index: number
  segment: string
  positionPct: number
}

/** 区域内で最初の枝の点を、病変指定と同じ割合で並べる。 */
export function segmentPositions(tree: Pick<TreeLike, 'branches' | 'segments'>): SegmentPosition[] {
  const list: SegmentPosition[] = []
  for (const [code, run] of segmentRuns(tree)) {
    const span = Math.max(1, run.length - 1)
    run.forEach((index, i) =>
      list.push({
        index,
        segment: SEGMENT_LABELS[code]!,
        positionPct: Math.round((i / span) * 100)
      })
    )
  }
  return list
}

/** 区域の番号を置く点(区域の中ほど) */
export function segmentLabelPoints(tree: TreeLike): { label: string; position: Vector3 }[] {
  return [...segmentRuns(tree)].map(([code, run]) => ({
    label: SEGMENT_LABELS[code]!,
    position: _at(tree, run[Math.floor(run.length / 2)]!)
  }))
}

/** 木の点を包む球(中心と半径。カメラを合わせる) */
export function treeBounds(tree: TreeLike): { center: Vector3; radius: number } {
  const min = new Vector3(Infinity, Infinity, Infinity)
  const max = new Vector3(-Infinity, -Infinity, -Infinity)
  const count = tree.points.length / POINT_STRIDE
  for (let i = 0; i < count; i++) {
    const p = _at(tree, i)
    min.min(p)
    max.max(p)
  }
  const center = min.clone().add(max).multiplyScalar(0.5)
  return { center, radius: max.distanceTo(min) / 2 }
}
