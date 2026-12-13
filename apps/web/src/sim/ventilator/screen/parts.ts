/**
 * 呼吸器の画面のキャンバスの、変わらない部分(モニターと呼吸器の画面の枠・上の段の区切り)。
 * モニターの中身は共通の生体情報モニタ、呼吸器の画面の中身は header.ts・waveLanes.ts・readoutView.ts、
 * 操作パネルは panelView.ts
 */
import { Graphics } from 'pixi.js'
import { FRAME, type Box, type VentLayout } from './layout'

function _frame(g: Graphics, box: Box, fill: number): void {
  g.roundRect(box.x, box.y, box.width, box.height, 10)
    .fill(fill)
    .stroke({ width: 1, color: FRAME.border })
}

/** モニターと呼吸器の画面の枠 */
export function buildFrames(spec: VentLayout): Graphics {
  const g = new Graphics()
  _frame(g, spec.monitor, FRAME.monitorFill)
  _frame(g, spec.vent, FRAME.fill)
  const h = spec.header
  g.moveTo(h.x, h.y + h.height)
    .lineTo(h.x + h.width, h.y + h.height)
    .stroke({ width: 1, color: FRAME.border })
  return g
}
