/**
 * 呼吸器の画面のキャンバスの、変わらない部分(モニターと呼吸器の画面の枠・上の段の区切り)。
 * モニターの中身は共通の生体情報モニタ、呼吸器の画面の中身は header.ts・waveLanes.ts・readoutView.ts、
 * 操作パネルは panelView.ts
 */
import { Graphics, Rectangle, type Container } from 'pixi.js'
import { FRAME, type Box, type VentLayout } from './layout'

/** 見た目(width × height)はそのままで、当たりの範囲を min 四方以上に広げる(中心はそろえる。layout.ts の MIN_TOUCH) */
export function widenHitArea(target: Container, width: number, height: number, min: number): void {
  const w = Math.max(width, min)
  const h = Math.max(height, min)
  target.hitArea = new Rectangle((width - w) / 2, (height - h) / 2, w, h)
}

function _frame(g: Graphics, box: Box, fill: number): void {
  g.roundRect(box.x, box.y, box.width, box.height, 10)
    .fill(fill)
    .stroke({ width: 1, color: FRAME.border })
}

/** モニターと呼吸器の画面の枠 */
export function buildFrames(spec: VentLayout): Graphics {
  const g = new Graphics()
  if (spec.showMonitor) _frame(g, spec.monitor, FRAME.monitorFill)
  _frame(g, spec.vent, FRAME.fill)
  const h = spec.header
  g.moveTo(h.x, h.y + h.height)
    .lineTo(h.x + h.width, h.y + h.height)
    .stroke({ width: 1, color: FRAME.border })
  return g
}
