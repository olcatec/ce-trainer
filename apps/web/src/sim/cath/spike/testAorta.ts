/**
 * 測定用の仮の大動脈と、カテーテル・注入の既定の値。本物の解剖ではない(仮の心臓の形 heartShape.ts に合わせて置いた)。
 * BodyParts3D の位置合わせができたら、その値に替える。
 * 大動脈の値は、コアのテスト(crates/sim-cath/tests/fixtures/aorta.json)と同じ(テストで確かめる)
 */
import type { AortaSpec, CatheterSpec, RefluxSpec, VesselName } from '../aortaCore'
import type { Sphere } from './pericardium'

export const TEST_AORTA: AortaSpec = {
  annulus: [-14, -2, 14],
  axis: [-0.45, -0.12, 0.88],
  anterior: [0, -1, 0],
  annulus_radius_mm: 12.5,
  sinus_radius_mm: 17.5,
  sinus_height_mm: 20,
  stj_radius_mm: 14.5,
  ascending_radius_mm: 16,
  arch_radius_mm: 13.5,
  descending_radius_mm: 12.5,
  left_ostium_height_mm: 14,
  right_ostium_height_mm: 17,
  right_ostium_angle_deg: -15,
  ostia_separation_deg: 123,
  centerline: [
    [-34, -9, 55],
    [-40, -10, 82],
    [-28, 6, 106],
    [-4, 28, 112],
    [20, 50, 98],
    [29, 62, 62],
    [28, 63, 0],
    [25, 62, -90],
    [22, 60, -200]
  ],
  arch_start: 1,
  arch_end: 4,
  brachiocephalic: [
    [-38, -6, 96],
    [-44, -4, 125],
    [-62, -4, 150],
    [-105, -8, 160],
    [-160, -10, 150],
    [-205, -10, 110]
  ],
  left_subclavian: [
    [16, 46, 108],
    [28, 42, 135],
    [62, 34, 155],
    [115, 20, 158],
    [165, 5, 145],
    [205, -5, 105]
  ]
}

/** 既定は、大腿からの JL 4(診断用の 5 Fr)で左冠動脈 */
export const DEFAULT_CATHETER: CatheterSpec = {
  kind: 'jl',
  approach: 'femoral',
  vessel: 'lca',
  size: 4,
  french: 5,
  depth_mm: 2.5
}

/**
 * 手押しの注入の目安(調査 docs/research/cath-catheters.md: 左 2.1 mL/秒・右 1.7 mL/秒)。
 * 冠動脈の流れ・洞の容量・残る割合は、実測が見つからなかった推定の値(調整の画面で動かして確かめる)
 */
export function defaultInjection(vessel: VesselName): RefluxSpec {
  const left = vessel === 'lca'
  return {
    start_ms: 800,
    // 手押しの強弱を含む注入量を旧設定とそろえる（5,000 × 0.57865 ≈ 3,400 × 0.85095）。
    duration_ms: 5000,
    rate_ul_s: left ? 2100 : 1700,
    flow_systole_ul_s: left ? 1500 : 900,
    flow_diastole_ul_s: left ? 2800 : 1400,
    pool_volume_ul: 2600,
    residual_per_beat: 0.33,
    plume: 0.5
  }
}

/**
 * 病変で冠動脈が注入を受け入れられない分(acceptance: 受け入れられる割合 0〜1)だけ、冠動脈の流れを減らす。
 * 注入の速さは変えないので、減った分が入口部からカスプへあふれ、強い狭窄・近位の閉塞ほどカスプが濃く染まる
 */
export function withAcceptance(spec: RefluxSpec, acceptance: number): RefluxSpec {
  const a = Math.min(1, Math.max(0, acceptance))
  return {
    ...spec,
    flow_systole_ul_s: spec.flow_systole_ul_s * a,
    flow_diastole_ul_s: spec.flow_diastole_ul_s * a
  }
}

/**
 * 大動脈の基部を、心膜の中に入れる球の並びにする(弁輪から ST 接合部、その上の上行大動脈の下の方まで)。
 * 心膜は上行大動脈の基部を包み、腕頭動脈の起始の少し下で折り返す。どこまで包むかは目安(reach: ST 接合部から上行大動脈の始まりの点までの割合)
 */
export function aortaRootSpheres(spec: AortaSpec, reach = 0.5): Sphere[] {
  const length = Math.hypot(...spec.axis)
  const axis = spec.axis.map(v => v / length)
  const stj = spec.annulus.map((v, k) => v + axis[k]! * spec.sinus_height_mm)
  const ascending = spec.centerline[0]!
  const spheres: Sphere[] = []
  for (let t = 0; t <= 1.0001; t += 0.1) {
    // 弁輪から ST 接合部まで(洞のふくらみ)
    spheres.push({
      center: spec.annulus.map((v, k) => v + (stj[k]! - v) * t),
      radius:
        spec.annulus_radius_mm +
        (spec.sinus_radius_mm - spec.annulus_radius_mm) * Math.sin(Math.PI * t)
    })
  }
  for (let t = 0.1; t <= reach + 1e-4; t += 0.1) {
    spheres.push({
      center: stj.map((v, k) => v + (ascending[k]! - v) * t),
      radius: spec.stj_radius_mm + (spec.ascending_radius_mm - spec.stj_radius_mm) * t
    })
  }
  return spheres
}

/** 入口部の高さ・向き・開きが同じか(症例のパターンで変える所) */
export function sameOstia(a: AortaSpec, b: AortaSpec): boolean {
  return (
    a.left_ostium_height_mm === b.left_ostium_height_mm &&
    a.right_ostium_height_mm === b.right_ostium_height_mm &&
    a.right_ostium_angle_deg === b.right_ostium_angle_deg &&
    a.ostia_separation_deg === b.ostia_separation_deg
  )
}
