/**
 * 測定用の仮の大動脈と、カテーテル・注入の既定の値。本物の解剖ではない(仮の心臓の形 heartShape.ts に合わせて置いた)。
 * BodyParts3D の位置合わせができたら、その値に替える。
 * 大動脈の値は、コアのテスト(crates/sim-cath/tests/fixtures/aorta.json)と同じ(テストで確かめる)
 */
import type { AortaSpec, CatheterSpec, RefluxSpec, VesselName } from '../aortaCore'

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
    duration_ms: 3400,
    rate_ul_s: left ? 2100 : 1700,
    flow_systole_ul_s: left ? 1500 : 900,
    flow_diastole_ul_s: left ? 2800 : 1400,
    pool_volume_ul: 2600,
    residual_per_beat: 0.33,
    plume: 0.5
  }
}
