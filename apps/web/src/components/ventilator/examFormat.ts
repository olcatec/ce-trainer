/** 検査のパネルの文言の組み立て(時刻・その時の設定)。計算は sim/ventilator/exam.ts */
import type { Translate } from '@/i18n'
import { modeLabel, settingParts, signedMinutes, type SettingId } from '@/sim/ventilator/exam'
import type { BloodGasRecord, RecordSource } from '@/sim/ventilator/types'

/** 「−20 分」「+3 分」 */
export function formatTime(t: Translate, record: { at_min: number; source: string }): string {
  return t('{min} 分', { min: signedMinutes(record) })
}

export function formatSource(t: Translate, source: RecordSource): string {
  return source === 'history' ? t('症例の前') : t('プレイ中')
}

function _setting(t: Translate, id: SettingId, value: number): string {
  switch (id) {
    case 'vt':
      return t('VT {value} mL', { value })
    case 'pinsp':
      return t('吸気圧 {value}', { value })
    case 'ps':
      return t('PS {value}', { value })
    case 'rate':
      return t('回数 {value}/分', { value })
    case 'peep':
      return t('PEEP {value}', { value })
    case 'aprv_high':
      return t('High {value}', { value })
    case 'aprv_low':
      return t('Low {value}', { value })
    case 'ipap':
      return t('IPAP {value}', { value })
    case 'epap':
      return t('EPAP {value}', { value })
  }
}

/** 「FiO2 35 %・VCV・VT 500 mL・回数 16/分・PEEP 0」(圧は cmH2O。人工呼吸器につながっていなければそう書く) */
export function formatSettings(t: Translate, record: BloodGasRecord): string {
  const parts = [t('FiO2 {value} %', { value: record.fio2_pct })]
  const mode = record.settings.mode
  if (mode === null) {
    parts.push(t('人工呼吸器なし'))
  } else {
    parts.push(modeLabel(mode))
    for (const part of settingParts(record.settings)) parts.push(_setting(t, part.id, part.value))
  }
  return parts.join('・')
}
