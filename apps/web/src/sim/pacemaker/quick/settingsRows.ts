/**
 * クイック判定の「いまの設定」の行。HTML の一覧と、波形と同じ絵(QuickScreen)の両方で使う。
 * 見るべき値をまとめて短くする(2026-12-21 オーナー指示: モード・レート / AV・PV ディレイ / 出力。PVARP などは出さない)。
 * レート応答はモードの R(DDDR など)で表す
 */
import type { Translate } from '../screen/actions'
import { formatPulseWidth, formatVolts } from '../format'
import { isDual, modeLabel } from '../modes'
import type { View } from '../types'

export interface SettingsRow {
  label: string
  value: string
}

export function settingsRows(view: View, t: Translate): SettingsRow[] {
  const s = view.permanent
  const dual = isDual(s.mode)
  const mode = modeLabel(s.mode, s.rate_response)
  const rate = dual ? `${s.lower_rate_bpm}/${s.upper_rate_bpm}` : `${s.lower_rate_bpm}`
  const rows: SettingsRow[] = [{ label: t('モード・レート'), value: `${mode} ${rate}` }]
  if (dual) rows.push({ label: t('AV/PV ディレイ'), value: `${s.av_delay_ms}/${s.pv_delay_ms} ms` })
  const output = (cv: number, us: number) => `${formatVolts(cv)} ${formatPulseWidth(us)}`
  const outputs = [
    ...(view.has_a_lead ? [`A ${output(s.a_amplitude_cv, s.a_pulse_width_us)}`] : []),
    `V ${output(s.v_amplitude_cv, s.v_pulse_width_us)}`
  ]
  rows.push({ label: t('出力'), value: outputs.join('  ') })
  return rows
}
