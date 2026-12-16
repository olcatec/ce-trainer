import { describe, expect, it } from 'vitest'
import { computeMonitorLayout, defaultMonitorConfig } from '../layout'

describe('モニタの区画', () => {
  it('wide: 波形は左に 4 段(心電図 → 動脈圧 → 脈波 → カプノグラム)・数値の窓は右に縦一列', () => {
    const layout = computeMonitorLayout(defaultMonitorConfig('wide'), 960, 420)
    expect(layout.lanes.map(lane => lane.trace.kind)).toEqual(['ecg', 'abp', 'pleth', 'co2'])
    expect(layout.tiles.map(tile => tile.key)).toEqual(['hr', 'abp', 'spo2', 'etco2', 'rr'])
    const waveRight = Math.max(...layout.lanes.map(lane => lane.x + lane.width))
    const [first] = layout.tiles
    for (const tile of layout.tiles) {
      expect(tile.x).toBe(first!.x)
      expect(tile.width).toBe(first!.width)
      expect(tile.x).toBeGreaterThanOrEqual(waveRight)
      expect(tile.x + tile.width).toBeLessThanOrEqual(960)
    }
    // 上から順に、すき間なく積む
    layout.tiles.slice(1).forEach((tile, i) => {
      const above = layout.tiles[i]!
      expect(tile.y).toBeCloseTo(above.y + above.height)
    })
    expect(layout.tiles[0]!.y).toBe(layout.band.height)
    const last = layout.tiles[layout.tiles.length - 1]!
    expect(last.y + last.height).toBeCloseTo(420)
  })

  it('帯は上・段は帯の下から下端まで', () => {
    const layout = computeMonitorLayout(defaultMonitorConfig('wide'), 960, 420)
    expect(layout.band).toMatchObject({ x: 0, y: 0, width: 960 })
    expect(layout.lanes[0]!.y).toBe(layout.band.height)
    const last = layout.lanes[layout.lanes.length - 1]!
    expect(last.y + last.height).toBeCloseTo(420)
  })

  it('compact: 心電図と動脈圧の 2 段にし、数値を大きくする', () => {
    const wide = computeMonitorLayout(defaultMonitorConfig('wide'), 720, 360)
    const compact = computeMonitorLayout(defaultMonitorConfig('compact'), 720, 360)
    expect(compact.lanes.map(lane => lane.trace.kind)).toEqual(['ecg', 'abp'])
    // 数値の項目は減らさない
    expect(compact.tiles.map(tile => tile.key)).toEqual(['hr', 'abp', 'spo2', 'etco2', 'rr'])
    const size = (layout: typeof wide, key: string) =>
      layout.tiles.find(tile => tile.key === key)!.valueSize
    expect(size(compact, 'hr')).toBeGreaterThan(size(wide, 'hr'))
    expect(size(compact, 'abp')).toBeGreaterThan(size(wide, 'abp'))
    // 心拍数と動脈圧の窓は右の列の上から大きく、残りは下の行に横に詰める
    const waveRight = compact.lanes[0]!.x + compact.lanes[0]!.width
    expect(compact.tiles.every(tile => tile.x >= waveRight)).toBe(true)
    expect(compact.tiles[0]!.y).toBe(compact.band.height)
    expect(compact.tiles[1]!.y).toBeGreaterThan(compact.tiles[0]!.y)
    const rest = compact.tiles.slice(2)
    expect(new Set(rest.map(tile => tile.y)).size).toBe(1)
    expect(rest[0]!.y).toBeGreaterThan(compact.tiles[1]!.y)
  })

  it('compact で残す段の数を選べる', () => {
    const config = { ...defaultMonitorConfig('compact'), compactTraces: 1 }
    expect(computeMonitorLayout(config, 390, 220).lanes).toHaveLength(1)
  })
})
