import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dailyCaseId, jstDay, previousDay } from '../day'
import { levelOf, levelProgress, MAX_LEVEL, titleOf, xpToReach } from '../level'
import { XP_RULES, xpForPlay } from '../xp'

describe('日本時間の日付', () => {
  it('日付の境目は日本時間の 0 時', () => {
    expect(jstDay(new Date('2026-12-11T14:59:59Z'))).toBe('2026-12-11')
    expect(jstDay(new Date('2026-12-11T15:00:00Z'))).toBe('2026-12-12')
  })
  it('前の日は月・年をまたぐ', () => {
    expect(previousDay('2026-03-01')).toBe('2026-02-28')
    expect(previousDay('2027-01-01')).toBe('2026-12-31')
  })
  it('今日の症例は日付とシミュレータで決まり、一覧の順に依らない', () => {
    const ids = ['pm-001', 'pm-002', 'pm-003', 'pm-004']
    const today = dailyCaseId('pacemaker', '2026-12-11', ids)
    expect(ids).toContain(today)
    expect(dailyCaseId('pacemaker', '2026-12-11', [...ids].reverse())).toBe(today)
    expect(dailyCaseId('pacemaker', '2026-12-11', [])).toBeNull()
    const week = ['01', '02', '03', '04', '05', '06', '07'].map(day =>
      dailyCaseId('pacemaker', `2026-12-${day}`, ids)
    )
    expect(new Set(week).size).toBeGreaterThan(1)
  })
})

describe('レベル', () => {
  it('XP の曲線と称号', () => {
    expect(levelOf(0)).toBe(1)
    expect(levelOf(99)).toBe(1)
    expect(levelOf(100)).toBe(2)
    expect(levelOf(xpToReach(10))).toBe(10)
    expect(levelOf(10 ** 9)).toBe(MAX_LEVEL)
    expect(titleOf(1)).toBe('見習い')
    expect(titleOf(5)).toBe('一人立ち')
    expect(titleOf(20)).toBe('マスター')
  })
  it('次のレベルまでの幅', () => {
    expect(levelProgress(150)).toEqual({ level: 2, into: 50, span: 200 })
    expect(levelProgress(xpToReach(MAX_LEVEL) + 5).span).toBeNull()
  })
})

describe('XP', () => {
  const base = { points: 100, stars: 1, previousBestStars: 1, daily: false, playsTodayBefore: 0 }
  it('点がそのまま XP。新しく取った星ごとに +50', () => {
    expect(xpForPlay(base).total).toBe(100)
    expect(xpForPlay({ ...base, stars: 3, previousBestStars: 1 }).total).toBe(200)
    expect(xpForPlay({ ...base, stars: 0, previousBestStars: 2 }).starBonus).toBe(0)
  })
  it('今日の症例は ×1.5、同じ日の 3 回目からは ×0.5', () => {
    expect(xpForPlay({ ...base, daily: true }).total).toBe(150)
    expect(xpForPlay({ ...base, playsTodayBefore: 1 }).total).toBe(100)
    const third = xpForPlay({ ...base, playsTodayBefore: 2 })
    expect([third.repeat, third.total]).toEqual([true, 50])
  })
  it('1 回の上限(ルールと同じ)を超えない。上級の満点・今日の症例・新しい星 3 つでも削らない', () => {
    const most = xpForPlay({ ...base, points: 290, stars: 3, previousBestStars: 0, daily: true })
    expect(most.total).toBe(585)
    expect(most.total).toBeLessThanOrEqual(XP_RULES.maxPerPlay)
    const rules = readFileSync(new URL('../../../../../firestore.rules', import.meta.url), 'utf8')
    expect(rules).toContain(`'xp', 0, ${XP_RULES.maxPerPlay})`)
    expect(rules).toContain(`resource.data.xp) + ${XP_RULES.maxPerPlay};`)
    expect(xpForPlay({ ...base, points: 10_000 }).total).toBe(XP_RULES.maxPerPlay)
  })
})
