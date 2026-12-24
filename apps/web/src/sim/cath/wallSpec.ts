/**
 * 左室の壁運動(AHA 17 区域ごとの収縮)。コア(症例の形)の Wall と同じ項目名(JSON でそのまま渡す)。
 * 倍率は冠動脈の木(病変の先の血流・側副血行路)から自動で決まり、梗塞と区域ごとの上書きをここに書く。
 * 文献と値は docs/research/cath-lv-wall-motion.md(2026-12-12 オーナー決定)
 */
import type { CoronaryShape } from '@/wasm/sim-cath/sim_cath'

export type WallMotion = 'normal' | 'hypokinesis' | 'severe_hypokinesis' | 'akinesis' | 'dyskinesis'

export interface InfarctSpec {
  /** 責任病変の冠動脈の区域("1"〜"15"・"4AV"・"4PD") */
  segment: string
  /** 区域の中の位置(0〜100)。ここより先の灌流域が梗塞 */
  position_pct: number
  /** 壁の厚さのうち梗塞の割合(%) */
  transmural_pct: number
  phase: 'acute' | 'chronic'
}

export interface WallSpec {
  infarcts: InfarctSpec[]
  /** AHA 17 区域ごとの上書き */
  overrides: { lv_segment: number; motion: WallMotion }[]
}

export const EMPTY_WALL: WallSpec = { infarcts: [], overrides: [] }

/** 区域ごとの上書きの選び方(順に切り替える) */
export const WALL_MOTIONS: { value: WallMotion; label: string; short: string }[] = [
  { value: 'normal', label: '正常', short: '正' },
  { value: 'hypokinesis', label: '低収縮', short: '低' },
  { value: 'severe_hypokinesis', label: '高度の低収縮', short: '高低' },
  { value: 'akinesis', label: '無収縮', short: '無' },
  { value: 'dyskinesis', label: '奇異性収縮', short: '奇' }
]

/** AHA 17 区域の名前(Cerqueira 2002) */
export const LV_SEGMENT_NAMES = [
  '基部 前壁',
  '基部 前中隔',
  '基部 下中隔',
  '基部 下壁',
  '基部 下側壁',
  '基部 前側壁',
  '中部 前壁',
  '中部 前中隔',
  '中部 下中隔',
  '中部 下壁',
  '中部 下側壁',
  '中部 前側壁',
  '心尖部 前壁',
  '心尖部 中隔',
  '心尖部 下壁',
  '心尖部 側壁',
  '心尖'
] as const

/** 倍率を、壁運動の段階の言葉にする(目安) */
export function wallGrade(factor: number): string {
  if (factor > 1.08) return '過収縮'
  if (factor >= 0.85) return '正常'
  if (factor >= 0.45) return '低収縮'
  if (factor >= 0.15) return '高度の低収縮'
  if (factor >= -0.08) return '無収縮'
  return '奇異性収縮'
}

export interface WallMap {
  /** HeartMotion.setWall に渡す値(段の数 2 つと倍率の格子) */
  map: Float64Array
  /** AHA 17 区域ごとの倍率の平均 */
  segments: number[]
}

/** コアの形から、壁運動の倍率を読む(shape はまだ捨てていないこと) */
export function readWall(shape: CoronaryShape, wall: WallSpec = EMPTY_WALL): WallMap {
  const flat = shape.wall(JSON.stringify(wall))
  const cells = flat[0]! * flat[1]!
  return {
    map: flat.slice(0, 2 + cells),
    segments: [...flat.slice(2 + cells, 2 + cells + 17)]
  }
}
