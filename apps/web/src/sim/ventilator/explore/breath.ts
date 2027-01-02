import type { VentSettings, VentMode } from '@/sim/ventilator/types'
import type { Lung } from './presets'

export type ExploreSettings = Partial<VentSettings> & { mode: VentMode }
// 自由学習の全条件で共通の圧上限（0.01 cmH₂O）。準備運転のピーク圧からの自動設定を防ぐ。
export const EXPLORE_PAW_HIGH_CCM = 5000

export const INITIAL_SETTINGS: ExploreSettings = {
  mode: 'PCV',
  vt_ml: 400,
  pinsp_ccm: 1000,
  rate_bpm: 12,
  ti_ms: 1000,
  peep_ccm: 500
}

function _patient(lung: Lung) {
  if (lung.kind === 'test')
    return {
      patient: {
        kind: 'test_lung',
        compliance_ulpc: lung.compliance * 1000,
        resistance_cres: lung.resistance * 100
      }
    }

  // 病態の比較は肺・胸壁・気道のみを変える。人工呼吸器の設定や自発呼吸は症例から持ち込まない。
  return {
    patient: { sex: 'male', height_cm: 170 },
    lung: { ...lung.curve, compartments: [{ w_pct: 100 }] },
    chest_wall: { compliance_ulpc: lung.chest * 1000 },
    airway: { rin_cres: lung.rin * 100, rex_cres: lung.rex * 100, flow_limit: lung.limit },
    tube: { id_dmm: 80, humidifier: { type: 'heated' } },
    // 自発呼吸は任意。既存の検証用モデル（effort-psv.json）の駆動条件を各例で共通に使う。
    ...(lung.effort
      ? {
          effort: { f0_bpm: 16, ti_ms: 1000, pmus1_ccm: 1000 },
          drive: { sigma_pct: 100, pset_dmmhg: 400 },
          gas: { vco2_mlpm: 400 }
        }
      : {}),
    // 非テスト肺の初期化に必要な架空の履歴（linear.json と同条件）。画面にも成績にも出さない。
    history: {
      blood_gases: [
        {
          at_min: -240,
          ph_milli: 7400,
          paco2_dmmhg: 400,
          pao2_dmmhg: 900,
          hco3_dmmol: 240,
          fio2_pct: 21
        },
        {
          at_min: -30,
          ph_milli: 7400,
          paco2_dmmhg: 400,
          pao2_dmmhg: 1800,
          hco3_dmmol: 240,
          fio2_pct: 40
        }
      ],
      chest_xrays: [{ at_min: -60 }]
    }
  }
}

export function lungScenario(lung: Lung, settings: ExploreSettings): string {
  return JSON.stringify({
    id: 'vd-900',
    version: 1,
    sim: 'ventilator',
    kind: 'drill',
    debrief: { diagnosis: '肺の状態', explanation: '肺の状態', exam_note: '肺の状態' },
    exam_topics: ['rt3-pft-compliance'],
    ..._patient(lung),
    circuit: { cc_ulpc: 1500, rexv_cres: 200 },
    machine: { settings, alarm_limits: { paw_high_ccm: EXPLORE_PAW_HIGH_CCM } }
  })
}
