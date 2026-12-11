/**
 * コア(WebAssembly)の冠動脈の木の薄い包み。木は論文の計測値(Dodge 1988・1992)から作る(crates/sim-cath/src/anatomy)。
 * 指定の項目名は、コアの TreeSpec と同じ(JSON でそのまま渡す)
 */
import type { CoronaryShape } from '@/wasm/sim-cath/sim_cath'
import type { HeartFrame } from './core'

export type Dominance = 'right' | 'balanced' | 'left'

/** 木の指定。コアの TreeSpec と同じ */
export interface TreeSpec {
  dominance: Dominance
  /** 血管ごとの大きさ(100 が標準) */
  size_pct: { lad: number; lcx: number; rca: number }
  /** 蛇行の強さ(0〜100) */
  tortuosity_pct: number
  /** 論文の平均の形からの、人ごとのばらつき(0〜100) */
  variation_pct: number
  seed: number
}

/** AHA の区域の書き方。番号はコアの Segment::code(0 は番号の無い枝) */
export const SEGMENT_LABELS = [
  '',
  '1',
  '2',
  '3',
  '4AV',
  '4PD',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
  '13',
  '14',
  '15'
] as const

export interface CoronaryTree {
  /** 点ごとに [x, y, z, 半径, 入口部からの距離](mm) */
  points: Float32Array
  /** 枝ごとの、最初の点の番号と点の数 */
  branches: { first: number; count: number }[]
  /** 枝の名前(論文の記号) */
  names: string[]
  /** 点ごとの冠動脈(0: 左・1: 右) */
  side: Uint8Array
  /** 点ごとの AHA の区域(SEGMENT_LABELS の番号) */
  segments: Uint8Array
  /** 木に合わせた心臓の向きと、房室間溝の半径(mm) */
  heart: { frame: HeartFrame; girthMm: number }
}

/** コアの形を読み、コアの側のものは捨てる */
export function readCoronaryTree(shape: CoronaryShape): CoronaryTree {
  try {
    const flat = shape.branches()
    const branches = []
    for (let i = 0; i < flat.length; i += 2) branches.push({ first: flat[i]!, count: flat[i + 1]! })
    const h = shape.heart()
    return {
      points: shape.points(),
      branches,
      names: shape.names().split(','),
      side: shape.sides(),
      segments: shape.segments(),
      heart: {
        frame: {
          apex: [h[0]!, h[1]!, h[2]!],
          base: [h[3]!, h[4]!, h[5]!],
          left: [h[6]!, h[7]!, h[8]!],
          roof: h[9]!
        },
        girthMm: h[10]!
      }
    }
  } finally {
    shape.free()
  }
}

export const DEFAULT_TREE: TreeSpec = {
  dominance: 'right',
  size_pct: { lad: 100, lcx: 100, rca: 100 },
  tortuosity_pct: 35,
  variation_pct: 0,
  seed: 1
}
