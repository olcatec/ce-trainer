import { SURFACE_DEVICES } from '@/sim/cleaning/surfaces'
import { shallowRef } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { categoryOf } from '@/sim/cleaning/categories'
import type { Device } from '@/sim/cleaning/devices'
import { useEvents } from '@/sim/cleaning/events'
import { STARTERS } from '@/sim/cleaning/lineup'
import { viewFor } from '@/sim/cleaning/exterior'
import { standardRadius } from '@/sim/cleaning/part'
import { rushSize } from '@/sim/cleaning/rushBalance'
import { RUSH_SIZE, rushQueue } from '@/sim/cleaning/rushQueue'
import { modelKey, UNITS } from '@/sim/cleaning/units'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('ラッシュで広い正面だけを最大1.5倍に補正する', () => {
  for (const device of SURFACE_DEVICES) {
    const { level, radius } = rushSize({ device, unit: 0 })
    const base = standardRadius(viewFor(device).panels)
    if (level === 3) expect(radius).toBeGreaterThan(base)
    else expect(radius).toBe(base)
    expect(radius).toBeLessThanOrEqual(Math.round(base * 1.5))
  }
})
it('ラッシュは一巡まで全個体を一度ずつ出し、周の境でも機種と分野を散らす', () => {
  const all = SURFACE_DEVICES.flatMap(d => (UNITS[d] ?? [d]).map((_, i) => modelKey(d, i)))
  const starts = new Set<Device>()
  for (let draw = 0; draw < 20; draw++) {
    const queue = rushQueue(draw)
    queue.start()
    expect(STARTERS).toContain(queue.at(0).device)
    starts.add(queue.at(0).device)
    let lastLevel = 0
    const recent: Device[] = []
    for (let n = 0; n < 2; n++) {
      const seen = new Set<string>()
      for (let step = 0; step < RUSH_SIZE; step++) {
        const { device, unit } = queue.at(n * RUSH_SIZE + step)
        seen.add(modelKey(device, unit))
        const level = rushSize({ device, unit }).level
        if (RUSH_SIZE === 107) {
          if (!n && step < 3) expect(level).toBeLessThan(3)
          if (lastLevel === 3) expect(level).toBeLessThan(3)
        }
        lastLevel = level
        if (recent.length && RUSH_SIZE === 107) {
          expect(categoryOf(device)).not.toBe(categoryOf(recent.at(-1)!))
          expect(recent.slice(-8)).not.toContain(device)
        }
        recent.push(device)
      }
      expect(seen).toEqual(new Set(all))
    }
  }
  expect(starts).toEqual(new Set(STARTERS.filter(d => SURFACE_DEVICES.includes(d))))
})
it('再挑戦と再訪は定番から。先読みでは進まず、2台目以降に未出題の機器を残す', () => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k),
    setItem: (k: string, v: string) => data.set(k, v)
  })
  const events = useEvents(shallowRef({}), 27)
  const seen = new Set<Device>()
  let last: Device | undefined
  for (let i = 0; i < RUSH_SIZE + 2; i++) {
    events.pick('rush', false)
    const first = events.slot(0)
    expect(STARTERS).toContain(first.device)
    expect(first.device).not.toBe(last)
    last = first.device
    const reload = useEvents(shallowRef({}), i === 0 ? 27 : 54)
    reload.pick('rush', false)
    expect(reload.slot(0)).toEqual(first)
    events.shown(first.device)
    const next = events.slot(0, true)
    expect(next.device).not.toBe(first.device)
    expect(events.slot(0, true)).toEqual(next)
    events.advance(true)
    expect(events.slot(0)).toEqual(next)
    events.shown(next.device)
    seen.add(first.device)
    seen.add(next.device)
  }
  expect(seen).toEqual(new Set(SURFACE_DEVICES))
})
it('旧形式の保存位置は維持し、残りに定番がなければ1台追加して元の列に戻る', () => {
  let saved = ''
  vi.stubGlobal('localStorage', {
    getItem: () => saved,
    setItem: (_: string, v: string) => {
      saved = v
    }
  })
  // 旧形式で最後の1台が定番以外の並びを使う。
  const last = (seed: number) => {
    saved = JSON.stringify([seed, RUSH_SIZE - 1, RUSH_SIZE])
    return rushQueue(1)
  }
  const queue = Array.from({ length: 10 }, (_, seed) => last(seed)).find(
    candidate => !STARTERS.includes(candidate.at(0).device)
  )!
  const pending = queue.at(0)
  queue.start()
  expect(STARTERS).toContain(queue.at(0).device)
  expect(queue.at(1)).toEqual(pending)
  queue.shown(0)
  const restored = rushQueue(2)
  expect(restored.at(0)).toEqual(pending)
  restored.start()
  expect(restored.at(0).device).not.toBe(queue.at(0).device)
  expect(restored.at(1)).toEqual(pending)
})
it('通常清拭で指定した個体と次に予約した個体はラッシュを挟んでも変わらない', () => {
  const events = useEvents(shallowRef({}), 27)
  events.request('thermometer', false, 1)
  events.request('thermometer', true, 2)
  events.pick('rush', false)
  events.pick(undefined, false)
  expect(events.slot(0)).toMatchObject({ device: 'thermometer', unit: 1 })
  expect(events.slot(0, true)).toMatchObject({ device: 'thermometer', unit: 2 })
  events.advance(true)
  expect(events.slot(1)).toMatchObject({ device: 'thermometer', unit: 2 })
})
