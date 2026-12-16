/**
 * 生体情報モニタの色と字。呼吸器の画面の色(各シミュレータの theme.ts)とは分ける。
 *
 * 配色は、オーナーの指示(2026-12-13)で国内のベッドサイドモニタ(日本光電)の画面構成に寄せたもの。
 * 値は公開のカタログの写真(解像度が低い)から読んだ**推定**で、製品の色の指定ではない
 * (docs/research/ventilator-screen.md の A-8)。ロゴ・社名・製品名・独自の機能名は出さない。
 */
import type { MonitorAlarmPriority, MonitorNumericKey, MonitorTraceKind } from './types'

export const MONITOR_THEME = {
  /** 黒の背景 */
  bg: 0x000000,
  /** 上の帯 */
  band: 0x0c0f14,
  /** 区切りの線 */
  divider: 0x2a2f38,
  /** 消去の帯の先の線 */
  sweepCursor: 0x3b4252,
  /** 字の既定・薄い字 */
  text: 0xe8ecf2,
  dim: 0x8a93a3,
  /** 反転した数値の字 */
  inverseText: 0x000000
} as const

/** 波形と数値の色(写真から読んだ推定: 心電図 緑・動脈圧 赤・SpO2 水色・CO2 白) */
export const TRACE_COLOR: Record<MonitorTraceKind, number> = {
  ecg: 0x22ee55,
  abp: 0xff3b3b,
  pleth: 0x2ee6ff,
  co2: 0xf2f2f2,
  resp: 0xf5d547
}

/** 数値の窓の色(NIBP・体温は写真で読めなかったので独自に決めた) */
export const NUMERIC_COLOR: Record<MonitorNumericKey, number> = {
  hr: TRACE_COLOR.ecg,
  abp: TRACE_COLOR.abp,
  spo2: TRACE_COLOR.pleth,
  etco2: TRACE_COLOR.co2,
  rr: TRACE_COLOR.co2,
  nibp: 0xe9a8ff,
  temp: 0xffb35c
}

/** アラームの優先度の色(添付文書の表示灯の色: 緊急 赤・警戒 黄・注意 青) */
export const ALARM_COLOR: Record<MonitorAlarmPriority, number> = {
  crisis: 0xff2a2a,
  warning: 0xffd60a,
  advisory: 0x2f8cff
}

/** 点滅するか(緊急・警戒は点滅、注意は点灯) */
export const ALARM_BLINKS: Record<MonitorAlarmPriority, boolean> = {
  crisis: true,
  warning: true,
  advisory: false
}

/** 点滅の周期(ms)。緊急は速く、警戒はゆっくり */
export const ALARM_BLINK_MS: Record<MonitorAlarmPriority, number> = {
  crisis: 500,
  warning: 1000,
  advisory: 0
}

/** 優先度の順(大きいほど高い) */
export const ALARM_RANK: Record<MonitorAlarmPriority, number> = {
  crisis: 3,
  warning: 2,
  advisory: 1
}

/** 数字は欧文のフォントを先に当てる(記号が化けないように) */
export const MONITOR_FONT =
  '"Segoe UI", "Helvetica Neue", Arial, "Hiragino Sans", "Yu Gothic UI", Meiryo, system-ui, sans-serif'

/** 掃引の 1 周の時間と、消去の帯の幅(ms) */
export const SWEEP = { windowMs: 6000, gapMs: 200, sampleMs: 4 } as const
