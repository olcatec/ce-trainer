/** 同じ Pixi キャンバスにモニタと呼吸器を縦に配置し、境界で 2 枚の液晶に分ける。 */
import {
  ventLayout,
  type Box,
  type ScreenLayout,
  type VentLayout
} from '@/sim/ventilator/screen/layout'

export type DisplayLayout = ScreenLayout | 'overview'

export function monitorHeight(layout: DisplayLayout): number {
  if (layout === 'overview') return ventLayout('wide').vent.y
  return layout === 'wide' ? 672 : 432
}

export function screenAtlas(kind: DisplayLayout, open: boolean): VentLayout {
  if (kind === 'overview') return ventLayout('wide', open)
  const spec = ventLayout(kind, open)
  const split = monitorHeight(kind)
  const shift = split + 8 - spec.vent.y
  const move = (box: Box) => ({ ...box, y: box.y + shift })
  const panel = spec.panelBoxes
  return {
    ...spec,
    topHeight: spec.topHeight + spec.panelHeight + shift,
    panelHeight: 0,
    showMonitor: true,
    monitor: { x: 8, y: 8, width: spec.width - 16, height: split - 16 },
    header: move(spec.header),
    vent: move(spec.vent),
    lanes: spec.lanes.map(lane => ({ ...lane, box: move(lane.box) })),
    readouts: move(spec.readouts),
    loops: spec.loops && move(spec.loops),
    holdPopup: move(spec.holdPopup),
    panel: move(spec.panel),
    panelBoxes: {
      ...panel,
      tabs: move(panel.tabs),
      close: panel.close && move(panel.close),
      message: move(panel.message),
      adjust: move(panel.adjust),
      actions: move(panel.actions),
      tiles: move(panel.tiles),
      bars: move(panel.bars)
    }
  }
}
