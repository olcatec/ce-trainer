/**
 * コア(WebAssembly)の冠動脈の木の薄い包み。木は論文の計測値(Dodge 1988・1992)から作る(crates/sim-cath/src/anatomy)。
 * 指定の項目名は、コアの TreeSpec と同じ(JSON でそのまま渡す)
 */
import type { CoronaryShape } from '@/wasm/sim-cath/sim_cath'
import type { HeartFrame } from './core'
import { DEFAULT_POSE, type HeartPose } from './heartPose'
import { readLesionFeatures, type LesionFeatures, type LesionSpec } from './lesionSpec'

export type { LesionSpec } from './lesionSpec'
import { readWall, type WallMap, type WallSpec } from './wallSpec'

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
  lesions: LesionSpec[]
  /** 細い枝(論文の表に無い小枝)の多さ(0〜100) */
  twigs_pct: number
  /** 走行のゆらぎの強さ(0〜100。省くと 0)。症例の走行のパターン(quiz/variants.ts)が使う */
  course_pct?: number
  /** 後下行枝が後室間溝を下りる割合(25: 1/4〜100: 心尖まで。省くと 75) */
  pd_reach_pct?: number
  /** 前下行枝の終わり方(0〜39: 心尖の手前・40〜59: 心尖まで・60〜100: 回り込む。省くと 100) */
  lad_reach_pct?: number
  /** 左主幹部の長さ(100 が平均。40〜200。省くと 100) */
  lm_length_pct?: number
  /** 枝の細かい蛇行の強さ(0〜100。省くと全体の蛇行に連動) */
  branch_tortuosity_pct?: number
  /** 対角枝の数(0〜3。省くと 3) */
  diagonals?: number
  /** 教材で第 1 対角枝の起始を前下行枝近位部（#6）に指定した場合 */
  proximal_d1?: boolean
  /** 鈍縁枝の数(1〜3。省くと 3) */
  marginals?: number
  /** 右冠動脈の後側壁枝の数(0〜3。省くと 2) */
  posterolaterals?: number
  /** 中間枝の有無(0・1。省くと 0) */
  ramus?: number
  /** 羊飼いの杖型の右冠動脈の、近位が持ち上がる高さ(mm。0〜20。省くと 0) */
  rca_crook_mm?: number
  /** 心臓の大きさと傾き。入口部は、同じ姿勢を当てた大動脈から渡す(heartPose.ts) */
  heart: HeartPose
  /** 左室の壁運動(梗塞・区域ごとの上書き)。コアの木の指定には入れず、木から倍率を作るときに渡す */
  wall?: WallSpec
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
  /** 末梢枝の配置用の病変前の [x, y, z, 半径(mm), 起始を避ける印]。不要なら空。 */
  branchReference: Float32Array
  /** 点ごとに [x, y, z, 半径(mm), 造影剤が届くまでの時間(ms。流れで進む時間。届かなければ 1e9)] */
  points: Float32Array
  /** 点ごとの、届く造影剤の濃さ(0〜1) */
  density: Float32Array
  /** 点ごとに [反対側の造影で側副血行路から届くまでの時間(ms。届かなければ 1e9), その濃さ] */
  cross: Float32Array
  /** 病変のまわりの形 */
  features: LesionFeatures
  /** 枝ごとの、最初の点の番号と点の数 */
  branches: { first: number; count: number }[]
  /** 枝ごとの分岐元の点番号。大動脈から直接出る枝は -1。 */
  branchOrigins: Int32Array
  /** 枝の名前(論文の記号) */
  names: string[]
  /** 点ごとの冠動脈(0: 左・1: 右) */
  side: Uint8Array
  /** 点ごとの AHA の区域(SEGMENT_LABELS の番号) */
  segments: Uint8Array
  /** 木に合わせた心臓の向きと、房室間溝の半径(mm) */
  heart: { frame: HeartFrame; girthMm: number }
  veins: CoronaryVeins
  /** 左室の壁運動の倍率(木の血流と、指定の梗塞・上書きから) */
  wall: WallMap
  /**
   * 冠動脈(0: 左・1: 右)ごとの、注入を受け入れられる割合(病変が無ければ 1)。
   * 強い狭窄・閉塞が近位にあるほど小さく、受け入れられない分は入口部からカスプへあふれる
   */
  acceptance: [number, number]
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

function _pair(values: Float32Array): [number, number] {
  return [values[0] ?? 1, values[1] ?? 1]
}

/** コアの形を読み、コアの側のものは捨てる */
export function readCoronaryTree(shape: CoronaryShape, wall?: WallSpec): CoronaryTree {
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
      wall: readWall(shape, wall),
      points: shape.points(),
      branchReference: shape.branch_reference(),
      density: shape.densities(),
      cross: shape.cross(),
      features: readLesionFeatures(shape),
      branches,
      branchOrigins: shape.branch_origins(),
      names: shape.names().split(','),
      side: shape.sides(),
      segments: shape.segments(),
      acceptance: _pair(shape.acceptance()),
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
