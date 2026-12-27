import { expect, it } from 'vitest'
import { ref, shallowRef } from 'vue'
import { CATEGORIES, GROUPS, categoryOf, progressOf } from '@/sim/cleaning/categories'
import { DEVICES } from '@/sim/cleaning/devices'
import { restore } from '@/sim/cleaning/collection'
import { useEvents } from '@/sim/cleaning/events'
import { RUSH_MS, useRush } from '@/sim/cleaning/rush'

it('図鑑の全100機種が重複なく所属し、既存の100%登録からメダルを復元する', () => {
  const all = Object.values(GROUPS).flat()
  expect(all).toHaveLength(100)
  expect([...all].sort()).toEqual([...DEVICES].sort())
  const data: Record<string, number> = {}
  for (const id of DEVICES) {
    data['plays_' + id] = 1
    data['rate_' + id] = 1000
  }
  const book = restore(data)
  for (const name of CATEGORIES) expect(progressOf(book, name).complete).toBe(true)
  for (const id of DEVICES) {
    const progress = progressOf({ ...book, ['rate_' + id]: 999 }, categoryOf(id))
    expect(progress.complete).toBe(false)
    expect(progress.missing).toEqual([id])
  }
})

it('再挑戦でもラッシュの自己ベストを保ち、選択中と次回予約の機種を変えない', () => {
  const events = useEvents(shallowRef({}), 1)
  events.request('aed', false)
  events.request('ventilator', true)
  const before = events.slot(1)
  const next = events.slot(1, true)
  const game = useRush(events.current, ref(0))
  events.pick('rush', false)
  const row = {
    device: 'infusion-pump' as const,
    total: 100,
    priority: 0,
    remaining: 0,
    elapsedMs: 1000
  }
  for (const completed of [1, 0]) {
    game.reset()
    expect(game.tick(RUSH_MS, false)).toBe(false)
    expect(game.tick(RUSH_MS - 1, true)).toBe(false)
    if (completed) game.complete(row)
    expect(game.tick(1, true)).toBe(true)
    expect(game.end({ ...row, remaining: 75 })).toMatchObject({
      best: 125,
      points: completed * 100 + 25,
      durationMs: 60000
    })
  }
  events.pick(undefined, false)
  expect(events.slot(1)).toEqual(before)
  expect(events.slot(1, true)).toEqual(next)
})
