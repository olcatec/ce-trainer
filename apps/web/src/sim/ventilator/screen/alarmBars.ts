/**
 * アラームの上下限のバーの中身(純粋な関数。描くのは alarmBarsView.ts、DOM の操作も同じものを使う)。
 * 項目ごとに 1 本のバーに、下限と上限の印と、いまの実測の値(リアルタイム)を並べる(2026-12-14 オーナー指示)。
 * 上下限と実測の値を 1 つの目盛りに並べる作法は、Hamilton(縦の列に上下限と実測の線)・Getinge(上下限と実測の値を並べ、
 * 値を押して調整)・Dräger と Medtronic(上限・下限のボタンを押して調整 → 確定)を融合した独自の形
 * (docs/research/ventilator-ui.md「アラームの上下限の画面」)。
 * 項目・範囲・刻み・「0 は切」はコアの settings_spec().alarm_limits(項目の名前 `<種類>_high_<単位>` / `<種類>_low_<単位>`
 * で上限と下限を組にする)。実測の値は、コアがアラームの判定に使うものと同じ値を view から取る(alarm.rs の Outside)
 */
import type { MessageKey, Translate } from '@/i18n'
import type { View } from '../types'
import { displayUnit, formatField } from './fields'
import type { PanelItem } from './panelModel'
import { hiddenReadouts, type ReadoutKey } from './readouts'
import type { AlarmPriority } from './ventTheme'

export type LimitBound = 'high' | 'low'

export interface AlarmBar {
  /** 種類(paw・mv・vt・rate・etco2・spo2 など。コアの AlarmKind の前半) */
  key: string
  label: MessageKey | null
  /** 画面の単位(cmH2O・L/min など) */
  unit: string
  high: PanelItem | null
  low: PanelItem | null
  /** いまの実測の値(コアの整数の単位。まだ無ければ null) */
  current: number | null
  /** 計算の問いの間で隠す(測定値の欄と同じ。readouts.ts の hiddenReadouts) */
  hidden: boolean
  /** バーの表示の幅(コアの単位) */
  domain: { min: number; max: number }
  /** 実測の値が確定した上下限の外にある(コアの判定と同じく、下限の 0 = 切 は外れない) */
  outside: LimitBound | null
  /** 外れたときの色の優先度(鳴っていればコアの優先度・鳴る前はコアの AlarmKind::priority と同じ表) */
  priority: AlarmPriority
  /** コアのアラームが鳴っている側(alarm_status にある。鳴っていなければ null)。鳴っている間はバーとその閾値の色を変える */
  sounding: LimitBound | null
}

/** 種類の名前 */
const _LABEL: Record<string, MessageKey> = {
  paw: '気道内圧',
  mv: '分時換気量',
  vt: '1 回換気量',
  rate: '呼吸回数',
  etco2: 'EtCO2',
  spo2: 'SpO2',
  hr: 'HR',
  abp: 'ART(収縮期)'
}

/**
 * 外れたときの優先度。コアの AlarmKind::priority(machine/alarm.rs)と同じ表
 * (鳴る前の外れ: 1 回換気量などは数呼吸続けて外れてから鳴るので、その前から色を出す)
 */
const _PRIORITY: Record<string, AlarmPriority> = {
  paw: 'high',
  mv: 'high',
  spo2: 'high',
  vt: 'medium',
  rate: 'medium',
  etco2: 'medium',
  hr: 'medium',
  abp: 'medium'
}

/** いまの実測の値(コアの単位)。コアがアラームの判定に使う値と同じ */
const _CURRENT: Record<string, (view: View) => number | null | undefined> = {
  paw: view => view.last_breath?.peak_ccm,
  vt: view => view.last_breath?.vte_ml,
  mv: view => view.trend?.minute_volume_mlpm,
  rate: view => view.trend?.rate_total_bpm,
  etco2: view => view.etco2_dmmhg,
  spo2: view => view.monitor?.spo2_permil,
  hr: view => view.monitor?.hr_bpm,
  abp: view => view.monitor?.sbp_mmhg
}

/** 計算の問いの間に隠す測定値と同じ量 */
const _READOUT: Record<string, ReadoutKey> = { mv: 'mve' }

const _FIELD = /^(.+?)_(high|low)_/

/** バーの右端の候補(切りのよい数 × 10 の累乗) */
const _NICE = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]

/** value 以上で切りのよい数 */
export function niceCeil(value: number): number {
  if (value <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(value))
  const nice = _NICE.find(n => n * power >= value - 1e-9) ?? 10
  return nice * power
}

function _num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * バーの表示の幅。左端は下限の範囲の下端(下限が無ければ 0)。右端は、上限が有れば
 * 上限・下限・実測の値のいちばん大きいものの 1.25 倍を切りのよい数に上げ、上限の範囲の上端で止める
 * (範囲の全体を出すと、1 回換気量の 0〜3000 mL のようにふだんの値が端に寄って読めないため)。
 * 上限が無ければ(SpO2)下限の範囲の上端
 */
export function barDomain(
  high: PanelItem | null,
  low: PanelItem | null,
  current: number | null
): { min: number; max: number } {
  const lowSpec = low?.spec.kind === 'number' ? low.spec : null
  const highSpec = high?.spec.kind === 'number' ? high.spec : null
  const min = lowSpec?.min ?? 0
  if (!highSpec) return { min, max: lowSpec?.max ?? min + 1 }
  const values = [high?.value, high?.confirmed, low?.value, low?.confirmed, current]
    .map(_num)
    .filter((v): v is number => v !== null)
  const top = Math.max(highSpec.min, ...values)
  const max = Math.min(highSpec.max, niceCeil(min + (top - min) * 1.25))
  return { min, max: Math.max(max, min + 1) }
}

/** 値のバーの上の位置(0〜1。表示の幅の外は端に寄せる) */
export function barRatio(bar: Pick<AlarmBar, 'domain'>, value: number): number {
  const { min, max } = bar.domain
  return Math.min(1, Math.max(0, (value - min) / (max - min)))
}

/** 下限が「切」(0 で鳴らない) */
export function isOff(item: PanelItem | null): boolean {
  return item?.spec.kind === 'number' && item.spec.zero_off === true && item.value === 0
}

function _outside(
  current: number | null,
  high: PanelItem | null,
  low: PanelItem | null
): LimitBound | null {
  if (current === null) return null
  const top = _num(high?.confirmed)
  const bottom = _num(low?.confirmed)
  if (top !== null && current > top) return 'high'
  if (bottom !== null && bottom > 0 && current < bottom) return 'low'
  return null
}

/** アラームの上下限の項目(PanelModel.items('alarms'))を、種類ごとのバーにまとめる(並びはコアの並び) */
export function alarmBars(items: PanelItem[], view: View | null): AlarmBar[] {
  const groups = new Map<string, { high: PanelItem | null; low: PanelItem | null }>()
  for (const item of items) {
    const match = _FIELD.exec(item.spec.field)
    if (!match) continue
    const key = match[1]!
    const group = groups.get(key) ?? { high: null, low: null }
    group[match[2] as LimitBound] = item
    groups.set(key, group)
  }
  const hidden = view ? hiddenReadouts(view) : new Set<ReadoutKey>()
  return [...groups].map(([key, { high, low }]) => {
    const raw = view ? _CURRENT[key]?.(view) : null
    const current = _num(raw)
    const readout = _READOUT[key]
    const outside = _outside(current, high, low)
    const status = view?.alarm_status.find(
      s => s.alarm === `${key}_high` || s.alarm === `${key}_low`
    )
    const sounding: LimitBound | null = status
      ? status.alarm.endsWith('_high')
        ? 'high'
        : 'low'
      : null
    const spec = (high ?? low)!.spec
    return {
      key,
      label: _LABEL[key] ?? null,
      unit: displayUnit(spec).unit,
      high,
      low,
      current,
      hidden: readout !== undefined && hidden.has(readout),
      domain: barDomain(high, low, current),
      outside,
      priority: status?.priority ?? _PRIORITY[key] ?? 'medium',
      sounding
    }
  })
}

/** バーの 1 行の文(今の値・上限・下限・外れているか。DOM の操作の読み上げ用) */
export function alarmBarText(bar: AlarmBar, t: Translate): string {
  const value = (item: AlarmBar['high'], raw: number | null) => {
    if (!item || raw === null) return '--'
    const spec = item.spec
    const text =
      spec.kind === 'number' ? formatField({ ...spec, zero_off: false }, raw, t) : String(raw)
    return `${text} ${bar.unit}`
  }
  const limit = (item: AlarmBar['high']) =>
    item && item.value !== undefined ? formatField(item.spec, item.value, t) : '--'
  const sample = bar.high ?? bar.low
  const state =
    bar.outside === 'high'
      ? t('(上限を超えています)')
      : bar.outside === 'low'
        ? t('(下限を下回っています)')
        : ''
  return t('{name}: 今 {value}・上限 {high}・下限 {low}{state}', {
    name: bar.label ? t(bar.label) : bar.key,
    value: bar.hidden ? '***' : value(sample, bar.current),
    high: limit(bar.high),
    low: limit(bar.low),
    state
  })
}
