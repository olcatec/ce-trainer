import { describe, expect, it } from 'vitest'
import { cleaningGamification } from '@/sim/cleaning/gamification'
import { recapPoints, recent, withRecap, addDevice, bestRate } from '@/sim/cleaning/recaps'
import { packCleaning, unpackCleaning } from '@/sim/cleaning/profile'
import { normalizeSim, emptySim } from '@/gamification/progress'
import { recordCollection } from '@/sim/cleaning/collection'
import { DEVICES } from '@/sim/cleaning/devices'

describe('清拭結果', () => {
  it('同じプレイに追加し、機種100件と通常・ラッシュ各5回を保持する', () => {
    const profile = emptySim(10)
    for (const [i, id] of DEVICES.entries()) {
      profile.counters = recordCollection(profile.counters, {
        sim: 'cleaning',
        caseId: id,
        mode: 'random',
        points: 30,
        stars: 3,
        metrics: {
          sessionAt: Math.floor(i / 2) + 1,
          version: 10,
          elapsedMs: 5000,
          rate: 1000,
          combo: (i % 2) + 1
        },
        items: { areas: true, priority: true, complete: true }
      })
      profile.counters = withRecap(profile.counters, 'rush', {
        at: i + 1,
        version: 1,
        count: 1,
        perfect: 1,
        rate: 750,
        ms: 60000,
        combo: 0
      })
    }
    const packed = packCleaning(profile)
    expect(Object.keys(packed.counters).length).toBeLessThanOrEqual(100)
    const c = normalizeSim(unpackCleaning(packed), 10).counters
    expect(c.finished).toBe(100)
    expect(recent(c, 'normal').map(row => row.at)).toEqual([50, 49, 48, 47, 46])
    expect(recent(c, 'normal')[0]).toMatchObject({
      at: 50,
      version: 10,
      ms: 10000,
      rate: 2000,
      combo: 2,
      count: 2,
      perfect: 2
    })
    expect(recent(c, 'rush').map(row => row.at)).toEqual([100, 99, 98, 97, 96])
  })
  it('全機種の満点を第10版の採点と照合する', () => {
    for (const device of DEVICES) {
      const score = cleaningGamification.score({
        device,
        total: 100,
        remaining: 0,
        priority: 0,
        elapsedMs: 5000
      })
      const row = addDevice(undefined, 1, 10, 1000, 5000, 1, score.difficulty, 3)
      expect(recapPoints(row)).toBe(score.points)
    }
  })
  it('過去の30秒ラッシュは履歴に残し、60秒の自己ベストには含めない', () => {
    const row = { at: 1, version: 1, count: 2, perfect: 2, rate: 750, ms: 30000, combo: 0 }
    const previous = withRecap({ quickBest1: 2750 }, 'rush', row)
    expect(bestRate(previous, 1)).toBe(0)
    const saved = withRecap({ ...previous, rushBest1: 1000 }, 'rush', {
      ...row,
      at: 2,
      ms: 60000,
      count: 1,
      perfect: 1,
      rate: 0
    })
    expect(recent(saved, 'rush').map(r => r.ms)).toEqual([60000, 30000])
    expect(bestRate(saved, 1)).toBe(1000)
  })
  it('欠損や範囲外の指標、別版のベストを使わない', () => {
    const c = withRecap({}, 'normal', addDevice(undefined, 100, 10, 999, 3210, 0, 1, 0))
    expect(recent({ ...c, normal0_at: Number.MAX_SAFE_INTEGER }, 'normal')).toEqual([])
    expect(recent({ ...c, normal0_rate: 1001 }, 'normal')).toEqual([])
    expect(recent({ normal0_at: 100 }, 'normal')).toEqual([])
    expect(bestRate({ rushBest2: 4000 }, 1)).toBe(0)
  })
})
