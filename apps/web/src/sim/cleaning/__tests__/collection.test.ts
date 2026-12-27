import { describe, expect, it } from 'vitest'
import type { PlayResult } from '@/gamification/profileTypes'
import { entry, rankAt, recordCollection, restore, shelf } from '@/sim/cleaning/collection'
import { deviceAt, GEAR, toolFor, wipeRadius, RARE } from '@/sim/cleaning/devices'
import { cleaningGamification } from '@/sim/cleaning/gamification'

const _id = 'patient-monitor'
function _result(rate: number, elapsedMs: number, combo = 1): PlayResult {
  return {
    sim: 'cleaning',
    caseId: _id,
    mode: 'random',
    points: 0,
    stars: 0,
    items: { areas: rate >= 950, priority: combo > 0, complete: rate === 1000 },
    metrics: { elapsedMs, rate, combo }
  }
}
describe('ピカピカ図鑑', () => {
  it('正面だけでも図鑑に登録でき、全面の最短タイムは別に残る', () => {
    const result = _result(1000, 1500)
    const front = { ...result, metrics: { ...result.metrics, faceMask: 1 } }
    const first = recordCollection({}, front)
    expect(entry(first, _id)).toMatchObject({ collected: true, bestMs: 0 })
    const full = recordCollection(first, _result(1000, 25000))
    expect(entry(recordCollection(full, front), _id).bestMs).toBe(25000)
  })
  it('95%と重点箇所で台数が増え、100%で図鑑に登録する。途中確定は最短タイムを更新しない', () => {
    const first = recordCollection({}, _result(950, 20000))
    expect(first.finished).toBe(1)
    expect(shelf(first)).toEqual([])
    const complete = recordCollection(first, _result(1000, 12541, 2))
    expect(shelf(complete)).toEqual([_id])
    const next = recordCollection(complete, _result(370, 12, 0))
    expect(next.finished).toBe(2)
    expect(entry(next, _id)).toEqual({ plays: 3, rate: 1000, bestMs: 12541, collected: true })
    expect(entry(recordCollection(next, _result(1000, 9081)), _id).bestMs).toBe(9081)
    expect(entry(recordCollection(next, _result(1000, 13000)), _id).bestMs).toBe(12541)
    expect(entry(next, 'infusion-pump').collected).toBe(false)
    expect(restore(JSON.parse(JSON.stringify(next)))).toEqual(next)
  })
  it('アカウントの旧版で星3つなら収集済み。時間は補わない', () => {
    const saved = restore(
      { finished: 8 },
      { [_id]: { plays: 5, bestStars: 3, lastDay: '', dayCount: 0 } }
    )
    expect(entry(saved, _id)).toEqual({ plays: 5, rate: 1000, collected: true, bestMs: 0 })
    const next = cleaningGamification.updateCounters(saved, _result(1000, 15000), undefined)
    expect(next.finished).toBe(9)
    expect(entry(next, _id).bestMs).toBe(15000)
  })
  it('壊れた保存値や未知の機器から収集済みと判定しない', () => {
    for (const data of [
      null,
      {},
      [],
      { finished: -8, plays_defibrillator: 1, rate_defibrillator: 1500 },
      { rate_defibrillator: 1000, finished: 1.7 }
    ]) {
      const book = restore(data)
      expect(book.finished).toBe(0)
      expect(shelf(book)).toHaveLength(0)
    }
    expect(recordCollection({}, { ..._result(1000, 100), caseId: 'unknown' })).toEqual({})
  })
  it('称号と次のレベルまでの進み具合は仕上げ台数で決まる', () => {
    expect(rankAt(1)).toMatchObject({ level: 1, next: 2, progress: 50 })
    expect(rankAt(2)).toMatchObject({ level: 2, next: 4, progress: 0 })
    expect(rankAt(80)).toMatchObject({ level: 8, next: undefined, progress: 100 })
  })
  it('解放前の手動指定は使えない。獲得後はフィットクロスで縁、特大クロスで平面を拭く', () => {
    expect(toolFor(5, 3, true, false)).toBe(2)
    expect(toolFor(6, -1, true, false)).toBe(3)
    expect(wipeRadius(6, -1, false, false)).toBeGreaterThan(wipeRadius(5, -1, false, false))
    expect(toolFor(11, 4, false, false)).toBe(1)
    expect(toolFor(12, -1, false, false)).toBe(4)
    expect(toolFor(12, -1, true, false)).toBe(3)
    expect(wipeRadius(12, -1, false, false)).toBeGreaterThan(wipeRadius(6, -1, false, false))
    GEAR.forEach((tool, i) => expect(toolFor(tool.at, i, true, false)).toBe(i))
  })
  it('新機種を4台で解放し、レア機器と透析用監視装置の枠を維持する', () => {
    for (let seed = 0; seed < 30; seed++) {
      const queue = (n: number) => Array.from({ length: 17 }, (_, i) => deviceAt(i, n, seed))
      expect(queue(3)).not.toContain('pulse-oximeter')
      expect(queue(4).slice(5, 7)).toContain('pulse-oximeter')
      expect(queue(12)[10]).toBe('dialysis-console')
      expect(queue(12).filter(d => d === RARE)).toHaveLength(2)
      expect(queue(12).filter(d => d === 'pulse-oximeter')).toHaveLength(2)
    }
  })
})
