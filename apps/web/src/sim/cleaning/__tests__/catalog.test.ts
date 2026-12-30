import { describe, expect, it } from 'vitest'
import { shallowRef } from 'vue'
import { emptySim, normalizeSim } from '@/gamification/progress'
import { cleaningAssets } from '@/sim/cleaning/assets'
import { DEVICES, EXTRA, NAMES, deviceAt } from '@/sim/cleaning/devices'
import { VIEWS } from '@/sim/cleaning/exterior'
import { entry, recordCollection, restore } from '@/sim/cleaning/collection'
import { useEvents } from '@/sim/cleaning/events'
import { packCleaning, unpackCleaning } from '@/sim/cleaning/profile'
import { NEW_NAMES } from '@/sim/cleaning/catalog'
import { MESSAGE_KEYS } from '@/i18n/keys'
import { contourDepth } from '@/sim/cleaning/contour'

describe('追加機器', () => {
  it('94機種の名称、モデル、ポスター、5方向の判定データがそろう', () => {
    expect(Object.keys(NEW_NAMES)).toHaveLength(94)
    if (!Object.keys(cleaningAssets).length) return
    expect(new Set(DEVICES).size).toBe(100)
    for (const id of DEVICES) {
      expect(cleaningAssets['./models/mobile/mobile-' + id + '.glb']).toBeTruthy()
    }
    for (const id of EXTRA) {
      expect(MESSAGE_KEYS).toContain(NAMES[id])
      for (const ext of ['glb', 'webp'])
        expect(cleaningAssets['./models/' + id + '.' + ext]).toBeTruthy()
      expect(VIEWS[id].panels).toHaveLength(5)
      for (const p of VIEWS[id].panels) {
        const c = p.contour!
        expect(c.samples.some(Boolean)).toBe(true)
        expect(contourDepth(p, c, p.x + p.width, p.y)).toBeUndefined()
      }
    }
  })
  it('図鑑で指定した1台の終了後は元の列に戻り、予約の先読みと搬入は一致する', () => {
    const e = useEvents(shallowRef({}), 123)
    const first = e.slot(0)
    expect(e.request('ventilator', false)).toBe(true)
    expect(e.slot(0).device).toBe('ventilator')
    expect(e.request('aed', true)).toBe(false)
    expect(e.slot(0).device).toBe('ventilator')
    const next = e.slot(0, true)
    e.advance(true)
    expect(e.slot(1)).toEqual(next)
    expect(e.slot(1).device).toBe('aed')
    e.advance(true)
    expect(e.slot(2)).toEqual(first)
  })
  it('通常の列でも追加機種を一巡できる', () => {
    const ids = Array.from({ length: 300 }, (_, i) => deviceAt(i, 12, 91)).filter(id =>
      EXTRA.some(e => e === id)
    )
    expect(new Set(ids.slice(0, EXTRA.length))).toEqual(new Set(EXTRA))
  })
  it('旧記録を復元して全機種を仕上げても保存項目数の上限内で最高率と最短時間が戻る', () => {
    const profile = emptySim(10)
    const old = { finished: 1, plays_aed: 1, rate_aed: 1000, ms_aed: 3300 }
    profile.counters = normalizeSim(unpackCleaning({ counters: old }), 10).counters
    for (const id of DEVICES) {
      profile.counters = recordCollection(profile.counters, {
        sim: 'cleaning',
        mode: 'random',
        caseId: id,
        items: { areas: true, priority: true, complete: true },
        stars: 3,
        points: 30,
        metrics: { elapsedMs: 8200, rate: 1000, combo: 1 }
      })
    }
    const stored = packCleaning(profile)
    expect(Object.keys(stored.counters).length).toBeLessThanOrEqual(100)
    const restored = restore(normalizeSim(unpackCleaning(stored), 10).counters)
    expect(restored.finished).toBe(DEVICES.length + 1)
    for (const id of DEVICES)
      expect(entry(restored, id)).toMatchObject({
        collected: true,
        bestMs: id === 'aed' ? 3300 : 8200
      })
  })
})
