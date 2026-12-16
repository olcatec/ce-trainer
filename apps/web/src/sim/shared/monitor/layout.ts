/**
 * モニタの区画の割り付け(純粋な関数)。上に帯、左に波形の段、右に数値の窓。
 * wide: 数値の窓は右に縦一列。compact(スマホ): 段を減らし(既定 2 段)、数値の窓を大きくする
 * (上の段に合わせた大きな窓を縦に並べ、残りの項目は最後の行に横に詰める)。
 */
import type { MonitorConfig, MonitorNumericKey, MonitorTrace } from './types'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface TileLayout extends Rect {
  key: MonitorNumericKey
  /** 値の字の大きさ(px) */
  valueSize: number
}

export interface MonitorLayout {
  band: Rect
  lanes: Array<Rect & { trace: MonitorTrace }>
  tiles: TileLayout[]
}

/** 項目ごとの窓の重み(縦一列のときの高さの割合) */
const _WEIGHT: Record<MonitorNumericKey, number> = {
  hr: 1.25,
  abp: 1.25,
  spo2: 1.1,
  etco2: 0.9,
  rr: 0.8,
  nibp: 0.9,
  temp: 0.7
}

/** 帯の高さ・数値の列の幅の割合 */
const _BAND = { wide: 0.08, compact: 0.12 } as const
const _COLUMN = { wide: 0.3, compact: 0.46 } as const

function _value(height: number, width: number): number {
  return Math.max(12, Math.floor(Math.min(height * 0.6, width * 0.34)))
}

function _column(keys: MonitorNumericKey[], area: Rect): TileLayout[] {
  const total = keys.reduce((sum, key) => sum + _WEIGHT[key], 0)
  let y = area.y
  return keys.map(key => {
    const height = (area.height * _WEIGHT[key]) / total
    const tile = {
      key,
      x: area.x,
      y,
      width: area.width,
      height,
      valueSize: _value(height, area.width)
    }
    y += height
    return tile
  })
}

function _compactTiles(keys: MonitorNumericKey[], area: Rect, rows: number): TileLayout[] {
  const big = keys.slice(0, rows)
  const rest = keys.slice(rows)
  const rowHeight = area.height / (big.length + (rest.length > 0 ? 0.8 : 0))
  const tiles: TileLayout[] = big.map((key, i) => ({
    key,
    x: area.x,
    y: area.y + i * rowHeight,
    width: area.width,
    height: rowHeight,
    valueSize: _value(rowHeight, area.width)
  }))
  const y = area.y + big.length * rowHeight
  const width = area.width / Math.max(1, rest.length)
  const height = area.y + area.height - y
  rest.forEach((key, i) => {
    tiles.push({
      key,
      x: area.x + i * width,
      y,
      width,
      height,
      valueSize: _value(height, width * 1.6)
    })
  })
  return tiles
}

export function computeMonitorLayout(
  config: MonitorConfig,
  width: number,
  height: number
): MonitorLayout {
  const kind = config.layout
  const bandHeight = Math.round(height * _BAND[kind])
  const band = { x: 0, y: 0, width, height: bandHeight }
  const columnWidth = Math.round(width * _COLUMN[kind])
  const waveWidth = width - columnWidth
  const body = height - bandHeight
  const traces =
    kind === 'compact' ? config.traces.slice(0, config.compactTraces ?? 2) : config.traces
  const laneHeight = body / Math.max(1, traces.length)
  const lanes = traces.map((trace, i) => ({
    trace,
    x: 0,
    y: bandHeight + i * laneHeight,
    width: waveWidth,
    height: laneHeight
  }))
  const area = { x: waveWidth, y: bandHeight, width: columnWidth, height: body }
  const tiles =
    kind === 'compact'
      ? _compactTiles(config.numerics, area, Math.max(1, traces.length))
      : _column(config.numerics, area)
  return { band, lanes, tiles }
}

/** よく使う並び。心電図(II)→ 動脈圧 → 脈波 → カプノグラム。カプノグラムはコアの点を受け取る */
export function defaultMonitorConfig(layout: MonitorConfig['layout']): MonitorConfig {
  return {
    traces: [
      { kind: 'ecg', source: 'synth' },
      { kind: 'abp', source: 'synth' },
      { kind: 'pleth', source: 'synth' },
      { kind: 'co2', source: 'samples' }
    ],
    numerics: ['hr', 'abp', 'spo2', 'etco2', 'rr'],
    layout
  }
}
