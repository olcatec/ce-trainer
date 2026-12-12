/**
 * 病変の指定。コア(症例の形)の Lesion と同じ項目名(JSON でそのまま渡す)。
 * 見え方の文献と値は docs/research/cath-lesions.md
 */
import type { CoronaryShape } from '@/wasm/sim-cath/sim_cath'

/** 内腔の形(Ambrose)。繊維性・脂質性は造影では分からないので、形で表す */
export type Morphology = 'smooth' | 'irregular' | 'ulcerated' | 'overhanging' | 'multiple'
export type Calcification = 'none' | 'mild' | 'severe'
/** 解離: NHLBI の A〜F と、SCAD の 1〜4 */
export type Dissection =
  | 'nhlbi_a'
  | 'nhlbi_b'
  | 'nhlbi_c'
  | 'nhlbi_d'
  | 'nhlbi_e'
  | 'nhlbi_f'
  | 'scad1'
  | 'scad2a'
  | 'scad2b'
  | 'scad3'
  | 'scad4'

export interface CollateralSpec {
  kind: 'septal' | 'epicardial'
  /** 供血する側の区域 */
  donor: string
  /** 受ける側(閉塞の先)の区域 */
  recipient: string
  /** Werner の CC(0〜2) */
  werner_cc: number
  /** Rentrop(0〜3) */
  rentrop: number
}

export interface CtoSpec {
  stump: 'tapered' | 'blunt'
  calcification: Calcification
  bend_gt45: boolean
  /** ブリッジ側副の本数(0〜6) */
  bridging: number
  collaterals: CollateralSpec[]
}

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
  cto?: CtoSpec
  morphology?: Morphology
  calcification?: Calcification
  /** TIMI の血栓の分類(0〜5) */
  thrombus?: number
  dissection?: Dissection
}

/** 病変のまわりの形の写り方(コアの FeatureKind::code) */
export const FEATURE_KIND = {
  calcium: 0,
  lumen: 1,
  defect: 2,
  stain: 3,
  stagnant: 4
} as const

/** 病変のまわりの形(石灰化・潰瘍・血栓・解離・側副血行路。コアの anatomy/feature.rs) */
export interface LesionFeatures {
  /** 点ごとに [x, y, z, 半径(mm), 造影剤が届くまでの時間(ms。届かなければ 1e9)] */
  points: Float32Array
  /** 点ごとの濃さ(石灰化では骨に対する濃さ・欠損では引く割合) */
  density: Float32Array
  /** 点ごとの、濃さを借りる木の点の番号(無ければ -1) */
  anchor: Int32Array
  /** 形ごとの点の範囲・写り方・どちらの造影で写るか(0: 左・1: 右)・流れ去る時定数(ms) */
  list: { first: number; count: number; kind: number; side: number; washoutMs: number }[]
}

export function readLesionFeatures(shape: CoronaryShape): LesionFeatures {
  const flat = shape.features()
  const list = []
  for (let i = 0; i < flat.length; i += 5)
    list.push({
      first: flat[i]!,
      count: flat[i + 1]!,
      kind: flat[i + 2]!,
      side: flat[i + 3]!,
      washoutMs: flat[i + 4]!
    })
  return {
    points: shape.feature_points(),
    density: shape.feature_densities(),
    anchor: shape.feature_anchors(),
    list
  }
}
