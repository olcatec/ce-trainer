/**
 * 呼吸器の画面のキャンバスの、変わらない部分(枠・見出し・目盛りの名前)と、値を入れる文字の置き場を作る。
 * モニターの中身は共通の生体情報モニタ(VentScreen.ts で枠の中に置く)。操作パネルは手順 3 で作るまでの仮の枠
 */
import { Graphics, type Container, type Text } from 'pixi.js'
import type { Translate } from '@/i18n'
import { THEME } from '@/sim/pacemaker/screen/theme'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import { FRAME, type Box, type VentLayout } from './layout'

/** setView で書き換える文字 */
export interface ScreenTexts {
  mode: Text
  alarm: Text
  numerics: Text[]
  settings: Text
  spec: Text
}

function _frame(g: Graphics, box: Box, fill: number): void {
  g.roundRect(box.x, box.y, box.width, box.height, 10)
    .fill(fill)
    .stroke({ width: 1, color: FRAME.border })
}

function _at<T extends Container>(item: T, x: number, y: number, parent: Container): T {
  item.position.set(x, y)
  parent.addChild(item)
  return item
}

/** 枠・見出し・目盛りの名前を root に足し、値を入れる文字を返す。panel は操作パネルの部分(出し入れする) */
export function buildParts(
  root: Container,
  panel: Container,
  spec: VentLayout,
  labels: string[],
  t: Translate
): ScreenTexts {
  const frames = new Graphics()
  _frame(frames, spec.monitor, FRAME.monitorFill)
  _frame(frames, spec.vent, FRAME.fill)
  frames
    .moveTo(spec.header.x, spec.header.y + spec.header.height)
    .lineTo(spec.header.x + spec.header.width, spec.header.y + spec.header.height)
    .stroke({ width: 1, color: FRAME.border })
  for (const lane of spec.lanes) {
    const zero = lane.box.y + lane.box.height * (lane.high / (lane.high - lane.low))
    frames
      .moveTo(lane.box.x, zero)
      .lineTo(lane.box.x + lane.box.width, zero)
      .stroke({ width: 1, color: THEME.gridMajor })
  }
  root.addChild(frames)

  for (const lane of spec.lanes) {
    const name = makeLabel(`${lane.label} ${lane.unit}`, 15, lane.color, true)
    _at(name, lane.box.x + 4, lane.box.y + 2, root)
  }
  const mode = _at(
    makeLabel('--', 20, THEME.text, true),
    spec.header.x + 14,
    spec.header.y + 8,
    root
  )
  const alarm = _at(
    makeLabel('', 20, THEME.danger, true),
    spec.header.x + 220,
    spec.header.y + 8,
    root
  )

  const numerics: Text[] = []
  const box = spec.numerics
  const rows = Math.ceil(labels.length / box.columns)
  const cellWidth = box.width / box.columns
  const cellHeight = box.height / rows
  labels.forEach((label, i) => {
    const x = box.x + (i % box.columns) * cellWidth
    const y = box.y + Math.floor(i / box.columns) * cellHeight
    _at(makeLabel(label, 14, THEME.dim), x, y, root)
    numerics.push(_at(makeLabel('--', 26, THEME.text, true), x + 4, y + 16, root))
  })

  const back = new Graphics()
  _frame(back, spec.panel, FRAME.fill)
  panel.addChild(back)
  const panelTitle = t('操作パネル(手順 3 で作ります。いまは確定した設定を出すだけ)')
  _at(makeLabel(panelTitle, 18, THEME.faint), spec.panel.x + 16, spec.panel.y + 12, panel)
  const settings = _at(
    makeLabel('--', 24, THEME.text, true),
    spec.panel.x + 16,
    spec.panel.y + 52,
    panel
  )
  const specText = _at(makeLabel('', 16, THEME.dim), spec.panel.x + 16, spec.panel.y + 96, panel)
  for (const text of [settings, specText]) {
    text.style.wordWrap = true
    text.style.wordWrapWidth = spec.panel.width - 32
  }
  root.addChild(panel)
  return { mode, alarm, numerics, settings, spec: specText }
}
