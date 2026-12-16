/**
 * 描画の試作の PixiJS の配置(スマホの縦向き。docs/specs/ventilator-screen.md)。
 * 上: 生体情報モニタ(約 25 %)と呼吸器の波形(約 28 %)。「操作」のタブのときだけ、下に操作パネル(約 40 %)を足す
 */
import { Container, Graphics } from 'pixi.js'
import { t } from '@/i18n'
import { THEME } from '@/sim/pacemaker/screen/theme'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { SignalId } from './fakeSignals'

export const SPIKE_WIDTH = 720
/** モニターと波形の区画の高さ(論理の px) */
export const SPIKE_TOP_HEIGHT = 800
/** 操作パネルの区画の高さ */
export const SPIKE_PANEL_HEIGHT = 600

/** 波形の帯の 1 つ */
export interface SpikeLane {
  id: SignalId
  label: string
  color: number
  x: number
  y: number
  width: number
  height: number
}

export const MONITOR_BOX = { x: 6, y: 6, width: 708, height: 372 } as const
export const VENT_BOX = { x: 6, y: 386, width: 708, height: 408 } as const

const _MONITOR_LANE = { x: 14, y: 16, width: 456, height: 88 }
const _VENT_LANE = { x: 14, y: 432, width: 692, height: 92 }

const _MONITOR: Array<[SignalId, string, number]> = [
  ['ecg', 'II', THEME.ecg],
  ['art', 'ART', 0xf87171],
  ['pleth', 'SpO2', 0x22d3ee],
  ['co2', 'CO2', 0xfacc15]
]
const _VENT: Array<[SignalId, string, number]> = [
  ['paw', 'Paw', 0xfb923c],
  ['flow', 'Flow', 0x7dd3fc],
  ['volume', 'Vol', 0xc4b5fd]
]

/** モニター 4 本と呼吸器 3 本の帯 */
export function spikeLanes(): SpikeLane[] {
  const monitor = _MONITOR.map(([id, label, color], i) => ({
    id,
    label,
    color,
    ..._MONITOR_LANE,
    y: _MONITOR_LANE.y + i * _MONITOR_LANE.height
  }))
  const vent = _VENT.map(([id, label, color], i) => ({
    id,
    label,
    color,
    ..._VENT_LANE,
    y: _VENT_LANE.y + i * _VENT_LANE.height
  }))
  return [...monitor, ...vent]
}

/** 2 つの機械の枠(モニターと呼吸器は別の機械として描く) */
export function makeSpikeFrames(): Graphics {
  const g = new Graphics()
  for (const box of [MONITOR_BOX, VENT_BOX]) {
    g.roundRect(box.x, box.y, box.width, box.height, 10)
      .fill(THEME.card)
      .stroke({ width: 1, color: THEME.border })
  }
  return g
}

/** 操作パネルの仮の形(ボタンの並びだけ。押しても何も起きない) */
export function makeSpikePanel(): Container {
  const panel = new Container()
  panel.position.set(0, SPIKE_TOP_HEIGHT)
  const back = new Graphics()
    .roundRect(6, 4, SPIKE_WIDTH - 12, SPIKE_PANEL_HEIGHT - 12, 10)
    .fill(THEME.card)
    .stroke({ width: 1, color: THEME.border })
  panel.addChild(back)
  const title = makeLabel(t('操作パネル(試作の仮の形)'), 20, THEME.dim)
  title.position.set(20, 18)
  panel.addChild(title)
  const labels = [
    t('モード'),
    t('1 回換気量'),
    t('呼吸回数'),
    'PEEP',
    'FiO2',
    t('吸気時間'),
    t('吸気ホールド'),
    t('呼気ホールド'),
    t('アラーム'),
    t('消音'),
    t('酸素 100 %'),
    t('確定')
  ]
  labels.forEach((label, i) => {
    const x = 20 + (i % 3) * 228
    const y = 64 + Math.floor(i / 3) * 128
    const button = new Graphics()
      .roundRect(x, y, 212, 112, 12)
      .fill(i === labels.length - 1 ? THEME.accent : THEME.button)
    const text = makeLabel(label, 24, THEME.text, true)
    text.anchor.set(0.5)
    text.position.set(x + 106, y + 56)
    panel.addChild(button, text)
  })
  return panel
}
