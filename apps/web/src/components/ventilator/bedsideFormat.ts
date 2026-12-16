/** 点検の区画の文言(場所の名前・結果の文)。判断は sim/ventilator/bedside/inspection.ts */
import type { MessageKey, Translate } from '@/i18n'
import { formatRemaining } from '@/sim/ventilator/exam'
import {
  isAbnormal,
  LOW_CUFF_CCM,
  type BedsideEntry,
  type InspectResult,
  type InspectStatus,
  type SiteStage
} from '@/sim/ventilator/bedside/inspection'
import type { Site } from '@/sim/ventilator/types'

export const SITE_LABELS: Record<Site, MessageKey> = {
  insp_limb: '吸気の枝',
  exp_limb: '呼気の枝',
  water_trap: 'ウォータートラップ',
  humidifier: '加温加湿器・人工鼻',
  exp_filter: '呼気側のフィルター',
  y_piece: 'Y ピースの接続',
  cuff_pilot: 'カフ(パイロットバルーン)',
  tube_depth: 'チューブの固定の位置',
  mask: 'マスク',
  gas_supply: 'ガスの供給と電源'
}

const _STATUS: Record<Exclude<InspectStatus, 'value'>, MessageKey> = {
  normal: '異常なし',
  loose: '接続がゆるい',
  water: '水がたまっている',
  water_full: '水がいっぱい',
  clogged: '目詰まり',
  hme_on_heated: '加温加湿器の回路に人工鼻が付いている(人工鼻が水を吸って重い)',
  misconnected: '加温加湿器が呼気の枝に付いている(吸気・呼気の誤接続)',
  non_emergency_outlet: '非常用でない(白い)コンセントにつながっている(停電でバッテリー駆動)',
  open: '外れている',
  displaced: 'ずれている'
}

export const STAGE_LABELS: Record<SiteStage, MessageKey> = {
  unchecked: '未点検',
  inspecting: '点検中',
  normal: '異常なし',
  abnormal: '異常あり',
  fixing: '直している',
  fixed: '直した',
  unchanged: '直した(変化なし)'
}

/** 点検の結果の文(カフ圧・チューブの深さは値で出す) */
export function inspectText(t: Translate, result: InspectResult): string {
  if (result.status !== 'value') return t(_STATUS[result.status])
  if (result.site === 'cuff_pilot') {
    const cmh2o = Math.round((result.value ?? 0) / 100)
    return isAbnormal(result)
      ? t('カフ圧 {value} cmH2O(低い: {min} 未満)', { value: cmh2o, min: LOW_CUFF_CCM / 100 })
      : t('カフ圧 {value} cmH2O', { value: cmh2o })
  }
  const cm = ((result.value ?? 0) / 10).toFixed(1)
  const start = ((result.reference ?? 0) / 10).toFixed(1)
  return t('口角で {value} cm(始めは {start} cm)', { value: cm, start })
}

/** 結果の一覧の 1 行(「2:15 呼気の枝: 水がたまっている」) */
export function entryText(t: Translate, entry: BedsideEntry): string {
  const site = t(SITE_LABELS[entry.site])
  const time = formatRemaining(entry.tick)
  if (entry.type === 'inspect') {
    return t('{time} 点検 {site}: {result}', { time, site, result: inspectText(t, entry) })
  }
  return t(
    entry.changed
      ? '{time} 直す {site}: 直しました'
      : '{time} 直す {site}: 変わったところはありませんでした',
    {
      time,
      site
    }
  )
}
