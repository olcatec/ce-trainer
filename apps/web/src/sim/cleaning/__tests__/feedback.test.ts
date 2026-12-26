import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { initSync } from '@/wasm/sim-cleaning/sim_cleaning'
import { Board } from '@/sim/cleaning/board'
import { Dirt } from '@/sim/cleaning/dirt'
import { deviceAt, RARE, TOOLS } from '@/sim/cleaning/devices'
import { readAgents } from '@/sim/cleaning/readAgents'
import { STAINS } from '@/sim/cleaning/soil'
import { assistLevel } from '@/sim/cleaning/assist'
import { nextCombo, wideBonus, coverage } from '@/sim/cleaning/gamification'
import { strokeSound } from '@/sim/cleaning/sound'
import { Trail } from '@/sim/cleaning/trail'

const _wasm = readFileSync(
  new URL('../../../wasm/sim-cleaning/sim_cleaning_bg.wasm', import.meta.url)
)
initSync({ module: new Uint8Array(_wasm) })
const _rules = readAgents()
describe('仕上げと連続清拭', () => {
  it('重点箇所と95%で連続、途中確定で途切れ、3台ごとに次の1台だけ範囲を広げる', () => {
    const m = {
      device: 'patient-monitor' as const,
      remaining: 50,
      total: 1000,
      priority: 0,
      elapsedMs: 14500
    }
    expect(nextCombo(2, m)).toBe(3)
    expect(nextCombo(2, { ...m, remaining: 51 })).toBe(0)
    expect(nextCombo(2, { ...m, priority: 1 })).toBe(0)
    expect(nextCombo(2, { ...m, remaining: 0, elapsedMs: 90000 })).toBe(3)
    expect([0, 1, 2, 3, 4, 5, 6, 7].filter(wideBonus)).toEqual([3, 6])
  })
  it.each(TOOLS)('%s でボーナス中も重ね拭きの相性と分母は同じ', tool => {
    const results = [false, true].map(boosted => {
      const dirt = new Dirt()
      const board = new Board('defibrillator', dirt, 4, false, _rules, boosted)
      board.focus(1)
      const result = board.wipe(72, 80, 12, TOOLS.indexOf(tool), false)!
      const total = board.total
      board.dispose()
      dirt.dispose()
      return { ...result, total }
    })
    expect(results[1]!.worked).toBeGreaterThan(results[0]!.worked)
    expect(results[1]!.total).toBe(results[0]!.total)
    expect(results[1]!.agent).toBe(results[0]!.agent)
  })
  it('残り10%から実際の未完了セルに印を出し、判定・時間を変えず、100%で全て消す', () => {
    expect([899, 900, 919, 920, 969, 970, 999, 1000].map(n => assistLevel(1000 - n, 1000))).toEqual(
      [0, 1, 1, 2, 2, 3, 3, 0]
    )
    const dirt = new Dirt()
    const board = new Board(RARE, dirt, 8, false, _rules)
    let shown = false
    for (let n = 0; n < 1500 && board.metrics.remaining; n++) {
      if (board.cleared) board.next()
      const [x, y] = board.target()
      board.wipe(x, y, 0, -1, false)
      board.lift()
      const stats = board.metrics
      board.flush()
      expect(board.metrics).toEqual(stats)
      expect(board.marks.length > 0).toBe(coverage(stats) >= 900 && coverage(stats) < 1000)
      const mark = board.marks.find(m => m.panel === board.panel)
      if (mark) {
        expect([mark.x, mark.y]).toEqual(board.target().slice(0, 2))
        shown = true
      }
    }
    expect(shown).toBe(true)
    expect(board.metrics.remaining).toBe(0)
    expect(board.marks.length).toBe(0)
    board.dispose()
    dirt.dispose()
  })
  it('初回は6〜10台目に必ず1台。乱数の種からレア枠を再現でき、透析機器を置き換えない', () => {
    const slots = new Set<number>()
    for (let draw = 0; draw < 50; draw++) {
      const queue = Array.from({ length: 60 }, (_, i) => deviceAt(i, i, draw))
      const first = queue.indexOf(RARE)
      expect(first).toBeGreaterThanOrEqual(5)
      expect(first).toBeLessThan(10)
      slots.add(first)
      expect(queue[10]).toBe('dialysis-console')
      expect(deviceAt(first, 0, draw)).toBe(RARE)
      for (let i = 5; i < 55; i += 6)
        expect(queue.slice(i, i + 6).filter(x => x === RARE)).toHaveLength(1)
    }
    expect(slots.size).toBe(5)
  })
  it('汚れと道具でそれぞれ音の設定が変わり、長さがバッファに収まる', () => {
    const sounds = STAINS.flatMap(stain => TOOLS.map((_, i) => strokeSound(stain, i)))
    expect(new Set(sounds.map(s => JSON.stringify(s))).size).toBe(STAINS.length * TOOLS.length)
    expect(sounds.every(s => s.length > 0 && s.length <= 0.23)).toBe(true)
  })
  it('余光は240msで消える。再度の清拭、動きを減らす設定のいずれでも判定用の色を維持する', () => {
    const bytes = Uint8Array.of(50, 100, 150, 0, 5, 10, 15, 0)
    const trail = new Trail(bytes)
    trail.add(3, 100)
    trail.step(220)
    expect(bytes[3]).toBe(128)
    trail.add(7, 220)
    trail.add(3, 250)
    trail.step(460)
    expect(bytes[3]).toBeGreaterThan(0)
    expect(bytes[7]).toBe(0)
    trail.step(Infinity)
    expect(trail.active).toBe(false)
    expect([...bytes]).toEqual([50, 100, 150, 0, 5, 10, 15, 0])
  })
})
