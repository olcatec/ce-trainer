/**
 * 操作パネルの「設定」の項目をグループに分け、グループごとに枠と見出しを付けて並べる配置(純粋な関数。2026-12-15 オーナー指示:
 * タイルをただ並べるのでなく、グループごとに整え、大きさも変える)。
 * - 主な設定(モード・1 回換気量/吸気圧/PS/IPAP/APRV の圧・回数・PEEP/EPAP・酸素濃度)は大きいタイル。複数社とも、いつも見る主な
 *   設定を大きく先頭に置き、細かい設定(時間・トリガー)を小さく後ろに置く(docs/research/ventilator-ui.md の共通の作法)
 * - 吸気の時間と形・トリガーと終了・無呼吸とマスク は小さいタイル。行に余裕があれば、いくつかのグループを同じ行に並べる
 * 並びはグループの中ではコアの settings_spec() の並びのまま
 */
import type { MessageKey } from '@/i18n'
import type { Box } from './layout'

export type SettingGroupId = 'main' | 'timing' | 'trigger' | 'other'

export const SETTING_GROUP_LABEL: Record<SettingGroupId, MessageKey> = {
  main: '主な設定',
  timing: '吸気の時間と形',
  trigger: 'トリガーと終了',
  other: '無呼吸・マスク'
}

const _GROUP_OF: Record<string, SettingGroupId> = {
  mode: 'main',
  nppv_type: 'main',
  vt_ml: 'main',
  pinsp_ccm: 'main',
  ps_ccm: 'main',
  ipap_ccm: 'main',
  aprv_high_ccm: 'main',
  aprv_low_ccm: 'main',
  rate_bpm: 'main',
  nppv_rate_bpm: 'main',
  peep_ccm: 'main',
  epap_ccm: 'main',
  fio2_pct: 'main',
  ti_ms: 'timing',
  pause_ms: 'timing',
  flow_shape: 'timing',
  rise_ms: 'timing',
  aprv_high_ms: 'timing',
  aprv_low_ms: 'timing',
  nppv_ti_ms: 'timing',
  nppv_max_ti_ms: 'timing',
  nppv_rise_ms: 'timing',
  // ATC は吸気の圧の形を変える(立ち上がりと同じグループ)
  atc_pct: 'timing',
  trigger_type: 'trigger',
  flow_trigger_mlpm: 'trigger',
  pressure_trigger_ccm: 'trigger',
  psv_cycle_pct: 'trigger',
  apnea_ms: 'other',
  mask_type: 'other'
}

const _ORDER: SettingGroupId[] = ['main', 'timing', 'trigger', 'other']

/** 項目のグループ(表に無い項目は「無呼吸・マスク」の後ろに回さず、主な設定でも細かい設定でもない other に入れる) */
export function settingGroupOf(field: string): SettingGroupId {
  return _GROUP_OF[field] ?? 'other'
}

export interface SettingGroup<T> {
  id: SettingGroupId
  items: T[]
}

/** 項目をグループに分ける(空のグループは出さない。グループの中の並びは元のまま) */
export function groupSettings<T>(items: T[], fieldOf: (item: T) => string): SettingGroup<T>[] {
  return _ORDER
    .map(id => ({ id, items: items.filter(item => settingGroupOf(fieldOf(item)) === id) }))
    .filter(group => group.items.length > 0)
}

export interface TileRect {
  /** 元の並び(groupSettings に渡した並び)の番号 */
  index: number
  x: number
  y: number
  width: number
  height: number
  large: boolean
}

export interface GroupRect {
  id: SettingGroupId
  x: number
  y: number
  width: number
  height: number
}

export interface SettingsLayoutOptions {
  /** 主な設定の 1 行の列の数の上限 */
  mainColumns: number
  /** 細かい設定の 1 行のタイルの数の上限(同じ行に並べるグループの合計) */
  smallColumns: number
  /** 小さいタイルの高さの上限(指で押す的の大きさ) */
  smallHeight: number
  /** 見出しの高さ */
  header: number
}

const _GAP = 6
const _PAD = 6
/** 大きいタイルは小さいタイルのこの倍の高さ */
const _LARGE = 1.4

/**
 * グループの枠とタイルの場所。主な設定は自分の行(列が足りなければ折り返す)、細かい設定は行に収まる限り同じ行に並べる。
 * 高さは、区画の高さに収まるように小さいタイルの高さを決め(上限 smallHeight)、大きいタイルはその 1.4 倍
 */
export function layoutSettings(
  groups: SettingGroup<{ index: number }>[],
  box: Box,
  options: SettingsLayoutOptions
): { tiles: TileRect[]; groups: GroupRect[] } {
  // 行に分ける: [グループの番号の並び, 大きいか, 列の数]
  type Row = { groups: number[]; large: boolean; columns: number }
  const rows: Row[] = []
  groups.forEach((group, g) => {
    if (group.id === 'main') {
      const lines = Math.ceil(group.items.length / options.mainColumns)
      const columns = Math.ceil(group.items.length / lines)
      rows.push({ groups: [g], large: true, columns })
      return
    }
    const last = rows[rows.length - 1]
    const count = group.items.length
    if (last && !last.large && last.columns + count <= options.smallColumns) {
      last.groups.push(g)
      last.columns += count
    } else {
      rows.push({ groups: [g], large: false, columns: Math.min(count, options.smallColumns) })
    }
  })
  // 主な設定の行の中のタイルの行の数(折り返し)
  const tileLines = (row: Row) =>
    row.groups.length === 1 ? Math.ceil(groups[row.groups[0]!]!.items.length / row.columns) : 1
  const smallLines = rows.filter(r => !r.large).reduce((n, r) => n + tileLines(r), 0)
  const largeLines = rows.filter(r => r.large).reduce((n, r) => n + tileLines(r), 0)
  const fixed =
    rows.length * (options.header + _PAD * 2) +
    (rows.length - 1) * _GAP +
    rows.reduce((n, r) => n + (tileLines(r) - 1) * _GAP, 0)
  const unit = Math.max(1, (box.height - fixed) / (smallLines + largeLines * _LARGE))
  const small = Math.min(options.smallHeight, unit)
  const large = Math.min(options.smallHeight * _LARGE, unit * _LARGE)

  const tiles: TileRect[] = []
  const groupRects: GroupRect[] = []
  let y = box.y
  for (const row of rows) {
    const lines = tileLines(row)
    const tileHeight = row.large ? large : small
    const rowHeight = options.header + _PAD * 2 + lines * tileHeight + (lines - 1) * _GAP
    // 行の幅を、グループのタイルの数で分ける(グループの間は _GAP)
    const inner = box.width - _GAP * (row.groups.length - 1)
    let x = box.x
    for (const g of row.groups) {
      const group = groups[g]!
      const single = row.groups.length === 1
      const count = single ? row.columns : group.items.length
      const width = single ? box.width : (inner * count) / row.columns
      groupRects.push({ id: group.id, x, y, width, height: rowHeight })
      const tileWidth = (width - _PAD * 2 - _GAP * (count - 1)) / count
      group.items.forEach((item, i) => {
        const column = i % count
        const line = Math.floor(i / count)
        tiles.push({
          index: item.index,
          x: x + _PAD + column * (tileWidth + _GAP),
          y: y + options.header + _PAD + line * (tileHeight + _GAP),
          width: tileWidth,
          height: tileHeight,
          large: row.large
        })
      })
      x += width + _GAP
    }
    y += rowHeight + _GAP
  }
  tiles.sort((a, b) => a.index - b.index)
  return { tiles, groups: groupRects }
}
