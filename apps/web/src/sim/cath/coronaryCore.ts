/**
 * コア(WebAssembly)の冠動脈の木の薄い包み。木は論文の計測値(Dodge 1988・1992)から作る(crates/sim-cath/src/anatomy)。
 * 指定の項目名は、コアの TreeSpec と同じ(JSON でそのまま渡す)
 */
import type { CoronaryShape } from '@/wasm/sim-cath/sim_cath'
import type { HeartFrame } from './core'
import { DEFAULT_POSE, type HeartPose } from './heartPose'

export type Dominance = 'right' | 'balanced' | 'left'

/** 病変。コア(症例の形)の Lesion と同じ */
export interface LesionSpec {
  /** AHA の区域("1"〜"15"・"4AV"・"4PD") */
  segment: string
  kind: 'stenosis' | 'cto' | 'acute_occlusion'
  /** 区域の中の位置(0〜100) */
  position_pct: number
  /** 狭窄度(25・50・75・90・99・100) */
  severity_pct: number
  /** 長さ(0.1 mm) */
  length_dmm: number
  /** 偏心(0〜100) */
  eccentricity_pct: number
}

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
  lesions: LesionSpec[]
  /** 細い枝(論文の表に無い小枝)の多さ(0〜100) */
  twigs_pct: number
  /** 心臓の大きさと傾き。入口部は、同じ姿勢を当てた大動脈から渡す(heartPose.ts) */
  heart: HeartPose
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
  /** 点ごとに [x, y, z, 半径(mm), 造影剤が届くまでの時間(ms。流れで進む時間。届かなければ 1e9)] */
  points: Float32Array
  /** 点ごとの、届く造影剤の濃さ(0〜1) */
  density: Float32Array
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
  veins: CoronaryVeins
}

/** 冠静脈(静脈相。コアの anatomy/veins.rs) */
export interface CoronaryVeins {
  /** 点ごとに [x, y, z, 半径(mm), 静脈の始まりから届くまでの時間(ms)] */
  points: Float32Array
  /** 点ごとの濃さ(静脈の入口の濃さに掛ける) */
  density: Float32Array
  /** 静脈ごとの点の範囲と、どちらの造影で染まるか(1: 左・2: 右・3: 両方) */
  list: { first: number; count: number; drains: number }[]
}

/** コアの形を読み、コアの側のものは捨てる */
export function readCoronaryTree(shape: CoronaryShape): CoronaryTree {
  try {
    const flat = shape.branches()
    const branches = []
    for (let i = 0; i < flat.length; i += 2) branches.push({ first: flat[i]!, count: flat[i + 1]! })
    const h = shape.heart()
    const flatVeins = shape.veins()
    const list = []
    for (let i = 0; i < flatVeins.length; i += 3)
      list.push({ first: flatVeins[i]!, count: flatVeins[i + 1]!, drains: flatVeins[i + 2]! })
    return {
      veins: { points: shape.vein_points(), density: shape.vein_densities(), list },
      points: shape.points(),
      density: shape.densities(),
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
  seed: 1,
  twigs_pct: 80,
  heart: { ...DEFAULT_POSE },
  // 見え方の確かめのための、#7 の 75 % 狭窄
  lesions: [
    {
      segment: '7',
      kind: 'stenosis',
      position_pct: 50,
      severity_pct: 75,
      length_dmm: 80,
      eccentricity_pct: 30
    }
  ]
}
