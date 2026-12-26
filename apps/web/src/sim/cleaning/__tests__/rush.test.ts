import { SURFACE_DEVICES } from '@/sim/cleaning/surfaces'
import { readFileSync } from 'node:fs'
import { ref, shallowRef } from 'vue'
import { describe, it, expect, vi } from 'vitest'
import { workClock } from '@/sim/cleaning/clock'
import { initSync } from '@/wasm/sim-cleaning/sim_cleaning'
import { Board } from '@/sim/cleaning/board'
import { Dirt } from '@/sim/cleaning/dirt'
import { UNITS } from '@/sim/cleaning/units'
import { RUSH_SIZE } from '@/sim/cleaning/rushQueue'
import { useEvents } from '@/sim/cleaning/events'
import { readAgents } from '@/sim/cleaning/readAgents'
import { useRush, rushPoints, RUSH_VERSION } from '@/sim/cleaning/rush'

initSync({
  module: new Uint8Array(
    readFileSync(new URL('../../../wasm/sim-cleaning/sim_cleaning_bg.wasm', import.meta.url))
  )
})
const _rules = readAgents()
describe('返却ラッシュ', () => {
  it('表示中の機器交代だけを除外し、非表示の間は時間を消費して、復帰時に一度だけ確定する', () => {
    const events = useEvents(shallowRef({}), 2)
    const rush = useRush(events.current, ref(0))
    const dirt = new Dirt()
    const board = new Board('infusion-pump', dirt, 2, false, _rules, false, false, true)
    const time = vi.spyOn(performance, 'now').mockReturnValue(0)
    let live = false
    const finish = vi.fn()
    const tab = { hidden: false }
    vi.stubGlobal('document', tab)
    const clock = workClock(ref(0), () => live, rush, finish)
    try {
      events.pick('rush', false)
      rush.reset()
      time.mockReturnValue(5000)
      clock.reset()
      events.advance(true)
      clock.exchange(true)
      time.mockReturnValue(5200)
      tab.hidden = true
      clock.exchange(true)
      time.mockReturnValue(5300)
      tab.hidden = false
      clock.exchange(true)
      time.mockReturnValue(8100)
      clock.exchange(false)
      clock.tick(board)
      clock.reset()
      live = true
      clock.tick(board)
      expect(rush.remainingMs()).toBe(59900)
      live = false
      time.mockReturnValue(68000)
      clock.tick(board)
      clock.reset()
      live = true
      expect(clock.tick(board)).toBe(true)
      expect(rush.remainingMs()).toBe(0)
      expect(clock.tick(board)).toBe(false)
      expect(finish).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
      time.mockRestore()
      board.dispose()
      dirt.dispose()
    }
  })
  it('予約の取り消し、割り込み後の復帰、全機種の先読みと指定区画の全面清拭', () => {
    const events = useEvents(shallowRef({}), 42)
    const before = events.slot(0)
    expect(events.pick('rush', true)).toBe(false)
    expect(events.slot(0)).toEqual(before)
    events.pick(undefined, true)
    expect(events.queued.value).toBeUndefined()
    events.pick('rush', true)
    events.advance(true)
    const ids = new Set<string>()
    const dirt = new Dirt()
    for (let i = 0; i < RUSH_SIZE; i++) {
      const { device, seed, unit } = events.slot(0)
      ids.add(device + ':' + unit)
      const b = new Board(device, dirt, seed, false, _rules, false, false, true, 'full', unit)
      expect(b.panels).toHaveLength(1)
      expect(b.panel.face).toBe('front')
      for (let n = 0; n < 800 && !b.cleared; n++) {
        const [x, y] = b.target()
        expect(b.wipe(x, y, 2, 1, false)!.worked).toBeGreaterThan(0)
        b.lift()
      }
      expect(b.metrics.remaining).toBe(0)
      b.dispose()
      const next = events.slot(0, true)
      events.advance(true)
      expect(events.slot(0)).toEqual(next)
    }
    dirt.dispose()
    expect(ids.size).toBe(SURFACE_DEVICES.length === 100 ? 107 : SURFACE_DEVICES.length)
    events.pick(undefined, false)
    expect(events.slot(0)).toEqual({ device: 'infusion-pump', seed: 2 })
  })
  it('個別に切り出した外装は5面とも拭き切れる', () => {
    const dirt = new Dirt()
    for (const id of SURFACE_DEVICES) {
      const labels = UNITS[id]
      if (!labels) continue
      for (const [unit, label] of labels.entries()) {
        const board = new Board(id, dirt, 1, false, _rules, false, false, false, 'full', unit)
        expect(board.panels, label).toHaveLength(5)
        expect(
          board.panels.every(p => p.contour?.samples.some(Boolean)),
          label
        ).toBe(true)
        for (let n = 0; n < 2000 && board.metrics.remaining; n++) {
          if (board.cleared) board.next()
          const [x, y] = board.target()
          board.wipe(x, y, 2, 1, false)
          board.lift()
        }
        expect(board.metrics.remaining, label).toBe(0)
        board.dispose()
      }
    }
    dirt.dispose()
  })
  it('最初の操作待ちを除き、次の台の待ち時間を含む整数60000msで一度だけ確定', () => {
    const events = useEvents(shallowRef({}), 3)
    const rate = ref(0)
    const r = useRush(events.current, rate)
    expect(r.tick(60000, true)).toBe(false)
    events.pick('rush', false)
    r.reset()
    expect(r.tick(90000, false)).toBe(false)
    expect(r.tick(5000, true)).toBe(false)
    expect(r.remainingMs()).toBe(55000)
    const first = {
      device: 'patient-monitor' as const,
      total: 1000,
      remaining: 0,
      elapsedMs: 5000,
      priority: 0
    }
    r.complete(first)
    events.advance(true)
    expect(r.tick(54999, false)).toBe(false)
    expect(r.tenths.value).toBe(1)
    rate.value = 999
    expect(r.points.value).toBe(199)
    expect(r.tick(1, true)).toBe(true)
    expect(r.tick(10, true)).toBe(false)
    expect(r.tenths.value).toBe(0)
    expect(r.end({ ...first, remaining: 1 })).toMatchObject({
      points: 199,
      completed: 1,
      best: 199,
      version: RUSH_VERSION
    })
    r.reset()
    expect(r.previous.value).toBeUndefined()
    expect(r.tick(60001, true)).toBe(true)
    expect(r.end({ ...first, remaining: 960 })).toMatchObject({
      points: 4,
      completed: 0,
      best: 199
    })
    expect(rushPoints(3, 1000)).toBe(400)
  })
})
