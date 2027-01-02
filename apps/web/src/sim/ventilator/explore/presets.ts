import type { MessageKey } from '@/i18n'

interface TestLung {
  kind: 'test'
  compliance: number // mL/cmH₂O
  resistance: number // cmH₂O/(L/s)
}

interface ClinicalLung {
  kind: 'clinical'
  source: string
  effort?: boolean
  // 症例の圧–量曲線、胸壁と気道。チューブと回路は病態間でそろえる。
  curve: { b_ml: number; c_ccm: number; d_ccm: number; pl0_ccm: number }
  chest: number // mL/cmH₂O
  rin: number // cmH₂O/(L/s)
  rex: number // cmH₂O/(L/s)
  limit?: { q0_mlps: number; g_mlps_per_l: number }
}

export type Lung = TestLung | ClinicalLung

export interface LungPreset {
  id: string
  group: MessageKey
  label: MessageKey
  note: MessageKey
  lung: Lung
}

export const STANDARD: LungPreset = {
  id: 'standard',
  group: 'テスト肺',
  label: '標準',
  note: '吸気で増える量と、呼気で流量が 0 に近づく様子を見てみましょう。',
  lung: { kind: 'test', compliance: 50, resistance: 10 }
}

export const LUNG_PRESETS: readonly LungPreset[] = [
  STANDARD,
  {
    id: 'stiff',
    group: 'テスト肺',
    label: '硬い肺',
    note: '標準と比べ、PCV では換気量、VCV ではピーク圧に注目してください。',
    lung: { kind: 'test', compliance: 25, resistance: 10 }
  },
  {
    id: 'resistance',
    group: 'テスト肺',
    label: '気道抵抗の上昇',
    note: '標準と比べ、呼気の流量が 0 に近づくまでの時間を見てください。',
    lung: { kind: 'test', compliance: 50, resistance: 30 }
  },
  {
    id: 'mixed',
    group: 'テスト肺',
    label: '硬い肺＋高い抵抗',
    note: '硬さと抵抗を両方変えた例です。片方だけを変えたときと比べましょう。',
    lung: { kind: 'test', compliance: 25, resistance: 30 }
  },
  {
    id: 'ards',
    group: '肺の膨らみにくさ',
    label: 'ARDS（中等症の例）',
    note: '吸気の終わりの膨らみを、重症の例と同じ換気設定で比べましょう。',
    lung: {
      kind: 'clinical',
      source: 'vt-002',
      curve: { b_ml: 1150, c_ccm: 1400, d_ccm: 600, pl0_ccm: 200 },
      chest: 170,
      rin: 6,
      rex: 7
    }
  },
  {
    id: 'severe-ards',
    group: '肺の膨らみにくさ',
    label: 'ARDS（重症の例）',
    note: '中等症の例から切り替えて、換気量とピーク圧を見比べましょう。',
    lung: {
      kind: 'clinical',
      source: 'vt-003',
      curve: { b_ml: 620, c_ccm: 1600, d_ccm: 600, pl0_ccm: 200 },
      chest: 150,
      rin: 7,
      rex: 8
    }
  },
  {
    id: 'copd',
    group: '呼気の流れにくさ',
    label: 'COPD 増悪の例',
    note: '呼気流量に制限がある例です。次の吸気の直前まで流量を追ってみましょう。',
    lung: {
      kind: 'clinical',
      source: 'vt-005',
      curve: { b_ml: 4000, c_ccm: 800, d_ccm: 700, pl0_ccm: 300 },
      chest: 200,
      rin: 12,
      rex: 15,
      limit: { q0_mlps: 60, g_mlps_per_l: 100 }
    }
  },
  {
    id: 'asthma',
    group: '呼気の流れにくさ',
    label: '喘息発作の例',
    note: '吸気と呼気の抵抗が違う例です。呼気側の流量の形を見てください。',
    lung: {
      kind: 'clinical',
      source: 'vt-006',
      curve: { b_ml: 3500, c_ccm: 800, d_ccm: 700, pl0_ccm: 300 },
      chest: 200,
      rin: 10,
      rex: 30,
      limit: { q0_mlps: 40, g_mlps_per_l: 80 }
    }
  }
]

export const LUNG_GROUPS = [...new Set(LUNG_PRESETS.map(item => item.group))]

export interface LungSelection {
  preset: LungPreset
  lung: Lung
}

/** 値の持ち越しを防ぐため、プリセットの選択時は肺全体を入れ替える。 */
export function selectLung(preset: LungPreset): LungSelection {
  return { preset, lung: { ...preset.lung } }
}

export function isEdited(selection: LungSelection): boolean {
  const { preset, lung } = selection
  const start = preset.lung
  if (lung.kind === 'test' && start.kind === 'test')
    return lung.compliance !== start.compliance || lung.resistance !== start.resistance
  if (lung.kind === 'clinical' && start.kind === 'clinical')
    return (
      lung.chest !== start.chest ||
      lung.rin !== start.rin ||
      lung.rex !== start.rex ||
      !!lung.effort !== !!start.effort
    )
  return true
}
