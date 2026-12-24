/**
 * 操作パネルに出す項目の選び方(純粋な関数)。モードごとの項目と並びはコアの settings_spec() のまま。
 * NPPV は型で効く項目が違うので、画面が型を見て出し分ける(docs/models/ventilator.md「画面の口」):
 * CPAP は IPAP・回数・吸気時間など呼吸を送る項目が効かず、S は機械の呼吸(回数・吸気時間)が無い
 */
import type { FieldSpec, SettingsSpec, VentMode } from '../types'

const _NPPV_HIDDEN: Record<string, readonly string[]> = {
  CPAP: [
    'ipap_ccm',
    'nppv_rate_bpm',
    'nppv_ti_ms',
    'nppv_max_ti_ms',
    'nppv_rise_ms',
    'psv_cycle_pct'
  ],
  S: ['nppv_rate_bpm', 'nppv_ti_ms']
}

/** そのモード(NPPV は型も)で出す設定の項目 */
export function visibleFields(spec: SettingsSpec, mode: VentMode, nppvType: string): FieldSpec[] {
  const fields = spec.modes.find(item => item.mode === mode)?.fields ?? []
  if (mode !== 'NPPV') return fields
  const hidden = new Set(_NPPV_HIDDEN[nppvType] ?? [])
  return fields.filter(field => !hidden.has(field.field))
}

/**
 * 切り替えられるモード。NPPV と挿管のモードの間はコアが受け付けない(症例が別)ので、同じ側のモードだけを出す
 */
export function modeOptions(spec: SettingsSpec, current: VentMode): VentMode[] {
  const nppv = current === 'NPPV'
  return spec.modes.map(item => item.mode).filter(mode => (mode === 'NPPV') === nppv)
}
