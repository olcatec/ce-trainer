import { readFileSync } from 'node:fs'
import { Ray, Vector3 } from 'three'
import { expect, describe, it } from 'vitest'
import { initSync } from '@/wasm/sim-cleaning/sim_cleaning'
import { Board } from '@/sim/cleaning/board'
import { contact } from '@/sim/cleaning/contact'
import { Dirt } from '@/sim/cleaning/dirt'
import { VIEWS } from '@/sim/cleaning/exterior'
import { panelPoint, panelNormal } from '@/sim/cleaning/faces'
import { gripAim } from '@/sim/cleaning/grip'
import { readAgents } from '@/sim/cleaning/readAgents'
import { BEAD_LIMIT, Droplets, beadAt } from '@/sim/cleaning/droplets'

initSync({
  module: new Uint8Array(
    readFileSync(new URL('../../../wasm/sim-cleaning/sim_cleaning_bg.wasm', import.meta.url))
  )
})
const _rules = readAgents()
const _ids = ['patient-monitor', 'defibrillator', 'pulse-oximeter'] as const
describe('取っ手の清拭', () => {
  it.each(_ids)('%sの裏側2区画は上面から独立し、手前を拭いても奥に抜けない', device => {
    const dirt = new Dirt()
    const board = new Board(device, dirt, 1, false, _rules)
    const panels = board.panels
    const upper = panels.find(p => p.material === 'grip' && !p.underside)!
    const lower = panels.filter(p => p.underside)
    expect(lower).toHaveLength(2)
    expect(upper.height + lower[0]!.height + lower[1]!.height).toBeCloseTo(
      2 * Math.PI * upper.radius!
    )
    const throughCase = new Ray(new Vector3(0, 0, -upper.y), new Vector3(0, 1, 0))
    expect(contact(throughCase, panels)).toBeUndefined()
    for (const panel of lower) {
      const sign = panel.underside === 'front' ? 1 : -1
      const n = panelNormal(panel, panel.y)
      expect(n[1]).toBeLessThan(0)
      expect(n[2] * sign).toBeGreaterThan(0)
      board.focus(panels.indexOf(panel))
      expect(board.cleared).toBe(false)
      for (let pass = 0; pass < 3 && !board.cleared; pass++) {
        const y = gripAim(panel, board.target()[1])
        for (const x of [-panel.width / 2, 0, panel.width / 2]) {
          const point = new Vector3(...panelPoint(panel, x, y))
          const dir = new Vector3(0, Math.sin(0.09), -sign * Math.cos(0.09))
          const hit = contact(new Ray(point.addScaledVector(dir, -500), dir), panels)
          expect(hit?.index).toBe(board.index)
          board.wipe(hit!.x, hit!.y, 0, 0, false)
        }
        board.lift()
      }
      expect(board.cleared).toBe(true)
    }
    board.focus(panels.indexOf(upper))
    expect(board.cleared).toBe(false)
    expect(board.faces.slice(0, 4).every(f => f.rate === 0)).toBe(true)
    board.dispose()
    dirt.dispose()
  })
  it('清拭後に裏だけ残ったら、手前、奥の順で案内する', () => {
    const dirt = new Dirt()
    const board = new Board('patient-monitor', dirt, 1, false, _rules)
    function clear() {
      for (let i = 0; i < 500 && !board.cleared; i++) {
        const [x, y] = board.target()
        board.wipe(x, y, 12, -1, false)
        board.lift()
      }
      expect(board.cleared).toBe(true)
    }
    board.panels.forEach((p, i) => {
      if (!p.underside) {
        board.focus(i)
        clear()
      }
    })
    expect(board.gripLeft).toBe('front')
    expect(board.next()).toBe(true)
    clear()
    expect(board.gripLeft).toBe('back')
    board.next()
    clear()
    expect(board.gripLeft).toBeUndefined()
    expect(board.metrics).toMatchObject({ remaining: 0, priority: 0 })
    board.dispose()
    dirt.dispose()
  })
})
describe('水滴と泡', () => {
  it('動かないときは粒を増やさず、移動時も上限内。時間と機器交換で消える', () => {
    const p = VIEWS['patient-monitor'].panels[0]!
    const drops = new Droplets()
    drops.add(p, 0, p.y, 15, 0, false)
    const n = drops.beads.length
    drops.add(p, 0, p.y, 15, 100, false)
    expect(drops.beads.length).toBe(n)
    for (let i = 0; i < 100; i++) drops.add(p, (i % 8) * 10, p.y, 15, 120, true)
    expect(drops.beads.length).toBe(BEAD_LIMIT)
    for (const b of drops.beads) {
      const pos = beadAt(b, 220)!
      expect(pos.radius).toBeGreaterThan(0)
      expect(Math.abs(pos.x - p.x)).toBeLessThan(p.width / 2)
      expect(beadAt(b, 700)).toBeUndefined()
    }
    drops.reset()
    expect(drops.beads).toHaveLength(0)
  })
})
