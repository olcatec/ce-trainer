import { describe, expect, it } from 'vitest'
import { monitorHeight, screenAtlas } from '@/sim/ventilator/screen/atlas'

describe('液晶の切り出しと操作範囲', () => {
  it.each([
    ['overview', false, 1200, 424, 644],
    ['overview', true, 1200, 424, 1034],
    ['wide', false, 1200, 672, 652],
    ['wide', true, 1200, 672, 1042],
    ['compact', false, 720, 432, 948],
    ['compact', true, 720, 432, 1304]
  ] as const)(
    '%s 開閉 %s の波形・ボタンをそれぞれの液晶に収める',
    (kind, open, width, split, height) => {
      const atlas = screenAtlas(kind, open)
      expect(monitorHeight(kind)).toBe(split)
      expect(atlas.width).toBe(width)
      expect(atlas.topHeight).toBe(split + height)
      expect(atlas.monitor.y + atlas.monitor.height).toBeLessThan(split)
      const boxes = [
        atlas.header,
        atlas.vent,
        atlas.readouts,
        atlas.panel,
        ...atlas.lanes.map(lane => lane.box),
        atlas.panelBoxes.actions,
        atlas.panelBoxes.tiles,
        atlas.panelBoxes.bars
      ]
      for (const box of boxes) {
        expect(box.y).toBeGreaterThanOrEqual(split)
        expect(box.y + box.height).toBeLessThanOrEqual(split + height)
        expect(box.x + box.width).toBeLessThanOrEqual(width)
      }
    }
  )
})
