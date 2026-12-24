/**
 * 呼吸器の画面と操作パネルの色(生体情報モニタの色 sim/shared/monitor/theme.ts とは分ける。別の機械のため)。
 * 1 社の配色を写さない(docs/research/ventilator-ui.md)。慣習として取り入れたのは、複数社に共通の
 * 「アラームの優先度の高は赤・中は黄」と「選んでいる間は色が変わる」だけ。ほかの色は見分けやすさで独自に決めた
 */
import { THEME } from '@/sim/pacemaker/screen/theme'

export const VENT_THEME = {
  ...THEME,
  /** 呼吸器の画面の地 */
  screen: 0x0a1120,
  /** 波形の目盛りの線 */
  grid: 0x16233a,
  /** 0 の線 */
  zero: 0x3a4a66,
  /** 波形の色(独自。圧・流量・換気量を見分けやすい 3 色) */
  paw: 0xfacc15,
  flow: 0x38bdf8,
  volume: 0xa78bfa,
  /** 選んでいる項目(選ぶ → 調整 の間) */
  selected: 0x2dd4bf,
  /** まだ確定していない変更 */
  pending: 0xf59e0b,
  /** アラームの優先度の色(高=赤・中=黄は複数社に共通。低は独自に青緑) */
  alarmHigh: 0xef4444,
  alarmMedium: 0xfacc15,
  alarmLow: 0x22d3ee,
  /** アラームの帯の字(赤の上は白、黄・青緑の上は黒) */
  onAlarmHigh: 0xffffff,
  onAlarmOther: 0x0b0f17,
  /** 患者がトリガーした呼吸の印(リアルタイムの波形の ▼) */
  trigger: 0x4ade80,
  /** ホールドの結果の「不安定」の印 */
  unstable: 0xfb923c
} as const

export type AlarmPriority = 'high' | 'medium' | 'low'

/** 優先度ごとの地の色と字の色 */
export function alarmColors(priority: AlarmPriority): { fill: number; text: number } {
  switch (priority) {
    case 'high':
      return { fill: VENT_THEME.alarmHigh, text: VENT_THEME.onAlarmHigh }
    case 'medium':
      return { fill: VENT_THEME.alarmMedium, text: VENT_THEME.onAlarmOther }
    case 'low':
      return { fill: VENT_THEME.alarmLow, text: VENT_THEME.onAlarmOther }
  }
}
