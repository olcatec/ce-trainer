/**
 * 「冠動脈を作って学ぶ」の状態(2026-12-16 オーナー決定)。
 * 走行は種から作る(症例の走行のパターンと同じ分布。quiz/variants.ts の variantAnatomy)。優位の型は固定もできる。
 * 病変は「区域+区域の中の位置」で持つので、走行を変えても同じ解剖の場所に残る。
 * いまの走行に無い区域の病変は、消さずに外しておく(走行を戻すと戻る)
 */
import type { VesselName } from '../aortaCore'
import { SEGMENT_LABELS, type Dominance } from '../coronaryCore'
import { DEFAULT_POSE } from '../heartPose'
import { collateralRoute, normalizeLesion } from '../lab/lesionControls'
import type { LesionSpec } from '../lesionSpec'
import type { CathCaseDoc } from '../quiz/caseDoc'
import { variantAnatomy, VARIANT_COUNT, type VariantAnatomy } from '../quiz/variants'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

/** 優位の型の選び方(auto は走行と一緒に引く) */
export type DominanceChoice = 'auto' | Dominance

/** 置ける病変の数(1 つの区域に 1 つ。2026-12-16 オーナー決定) */
export const MAX_LESIONS = SEGMENT_LABELS.length - 1
/** 種の範囲(1〜) */
export const SEED_MAX = 999_999

export interface ExploreState {
  seed: number
  dominance: DominanceChoice
  lesions: LesionSpec[]
  angles: CarmAngles
  /** 造影している冠動脈 */
  vessel: VesselName
  /** 反対側にも同時に造影する(CTO の側副血行路を見る。CTO があるときだけ効く) */
  dual: boolean
}

/** 始めの状態の、種以外 */
export const INITIAL_VIEW = { angles: { lao: -30, cranial: -25 }, vessel: 'lca' } as const

/** 走行の元の形(症例でよく使う標準の値。ここから種でばらつかせる) */
const BASE_ANATOMY: CathCaseDoc['anatomy'] = {
  dominance: 'right',
  size_pct: { lad: 100, lcx: 100, rca: 100 },
  tortuosity_pct: 30,
  variation_pct: 40,
  seed: 1,
  twigs_pct: 80,
  heart: { ...DEFAULT_POSE }
}

const ALL_DOMINANCES: readonly Dominance[] = ['right', 'balanced', 'left']

/** 新しい種(1〜SEED_MAX) */
export function randomSeed(random: () => number = Math.random): number {
  return 1 + Math.floor(random() * SEED_MAX)
}

/**
 * 種と優位の型の選び方から、走行(木の形と入口部)を作る。同じ種・選び方なら毎回同じ形。
 * パターンの番号は種から決める(5 つに 1 つは、やや極端な走行になる。variantExtremes.ts)。
 * 対角枝・鈍縁枝の数は病変に合わせない(病変を置いても走行が変わらないように)
 */
export function exploreAnatomy(seed: number, dominance: DominanceChoice): VariantAnatomy {
  const fixed = dominance === 'auto' ? null : dominance
  const base = { ...BASE_ANATOMY, seed, dominance: fixed ?? BASE_ANATOMY.dominance }
  return variantAnatomy(base, 1 + (seed % VARIANT_COUNT), {
    required: [],
    allowed: fixed ? [fixed] : ALL_DOMINANCES
  })
}

/** 木の点ごとの区域の番号(コアの segments)から、木にある区域 */
export function presentSegments(segments: ArrayLike<number>): Set<string> {
  const present = new Set<string>()
  for (let i = 0; i < segments.length; i++) {
    const code = segments[i]!
    if (code) present.add(SEGMENT_LABELS[code]!)
  }
  return present
}

export interface FittedLesions {
  /** いまの走行に置く病変(コアに渡す形) */
  active: LesionSpec[]
  /** active の病変の、元の一覧の番号 */
  activeIndex: number[]
  /** 外した病変(区域がいまの走行に無い)の、元の一覧の番号 */
  suspended: number[]
}

/**
 * 病変を、いまの走行(present の区域・優位の型)に合わせる。区域が無い病変は外す。
 * CTO の側副血行路は、優位の型に合わせて道を引き直す(供血・受ける区域が無ければ側副は付けない)
 */
export function fitLesions(
  lesions: readonly LesionSpec[],
  present: ReadonlySet<string>,
  dominance: Dominance
): FittedLesions {
  const fitted: FittedLesions = { active: [], activeIndex: [], suspended: [] }
  lesions.forEach((lesion, n) => {
    if (!present.has(lesion.segment)) {
      fitted.suspended.push(n)
      return
    }
    let next = lesion
    const first = lesion.cto?.collaterals[0]
    if (lesion.cto && first) {
      const again = collateralRoute(
        first.kind,
        lesion.segment,
        dominance,
        first.werner_cc,
        first.rentrop
      )
      const ok = present.has(again.donor) && present.has(again.recipient)
      next = { ...lesion, cto: { ...lesion.cto, collaterals: ok ? [again] : [] } }
    }
    fitted.active.push(next)
    fitted.activeIndex.push(n)
  })
  return fitted
}

/** 区域に病変を置く(その区域の病変があれば置き換える。1 つの区域に 1 つ)。置いた病変の番号を返す */
export function setLesion(lesions: LesionSpec[], lesion: LesionSpec): number {
  const at = lesions.findIndex(item => item.segment === lesion.segment)
  if (at >= 0) {
    lesions[at] = lesion
    return at
  }
  lesions.push(lesion)
  return lesions.length - 1
}

/** 区域・位置に置く、75 % の短い狭窄(テストと古い形の既定) */
export function newLesion(segment: string, positionPct: number): LesionSpec {
  return normalizeLesion(
    {
      segment,
      kind: 'stenosis',
      position_pct: Math.round(Math.min(100, Math.max(0, positionPct))),
      severity_pct: 75,
      length_dmm: 80,
      eccentricity_pct: 0
    },
    {}
  )
}

/**
 * 既存の画面(造影・3D・よく見える角度)が読める形にした症例。解説・答えは持たない
 * (quiz は形をそろえるためだけ。結果・採点には使わない)
 */
export function exploreDoc(
  seed: number,
  anatomy: VariantAnatomy,
  lesions: LesionSpec[],
  start: { angles: CarmAngles; vessel: VesselName }
): CathCaseDoc {
  return {
    id: `explore-${seed}`,
    version: 1,
    sim: 'cath',
    tier: 1,
    // 症例と同じく安静の呼吸(2026-12-17 オーナー決定)
    patient: { heart_rate_bpm: 70, breath: 'quiet' },
    anatomy: anatomy.anatomy,
    aorta: anatomy.aorta,
    lesions,
    start: { vessel: start.vessel, ...start.angles },
    quiz: { segment: lesions[0]?.segment ?? '', accept: [], severity: 75, severity_accept: [] },
    debrief: { diagnosis: '', explanation: '', views: [] }
  }
}
