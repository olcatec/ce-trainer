/**
 * クイック判定の「いまの設定」の行(モード・レート・タイミングなど)。HTML の一覧と、波形と同じ絵(QuickScreen)の
 * 両方で使う
 */
import type { Translate } from '../screen/actions'
import { isDual, modeLabel } from '../modes'
import type { View } from '../types'

export interface SettingsRow {
  label: string
  value: string
}

export function settingsRows(view: View, t: Translate): SettingsRow[] {
  const s = view.permanent
  const onOff = (on: boolean) => (on ? t('オン') : t('オフ'))
  const rows: SettingsRow[] = [
    { label: t('モード'), value: modeLabel(s.mode, s.rate_response) },
    { label: t('下限レート'), value: t('{value} /分', { value: s.lower_rate_bpm }) }
  ]
  if (isDual(s.mode)) {
    rows.push(
      { label: t('上限レート'), value: t('{value} /分', { value: s.upper_rate_bpm }) },
      { label: t('AV ディレイ'), value: `${s.av_delay_ms} ms` },
      { label: t('PV ディレイ'), value: `${s.pv_delay_ms} ms` },
      { label: t('PVARP'), value: `${s.pvarp_ms} ms` },
      { label: t('オートモードスイッチ'), value: onOff(s.mode_switch) }
    )
  }
  rows.push({ label: t('レート応答'), value: onOff(s.rate_response) })
  if (s.vp_min !== 'off') {
    rows.push({
      label: t('心室ペーシング抑制'),
      value: s.vp_min === 'av_search' ? t('AV 延長サーチ') : t('心房優先')
    })
  }
  return rows
}
