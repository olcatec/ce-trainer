import { describe, expect, it } from 'vitest'
import { pacemakerGamification } from '@/sim/pacemaker/gamification'
import type { CaseInfo, PlayResult } from '../profileTypes'
import { applyResult, emptySim, emptyUser, normalizeSim, normalizeUser } from '../progress'
import type { SimGamification } from '../types'

const _cases: CaseInfo[] = [
  { id: 'pm-001', category: 'conduction', problem: 'none' },
  { id: 'pm-008', category: 'lead', problem: 'capture_failure' }
]
const _play = (change: Partial<PlayResult> = {}): PlayResult => ({
  sim: 'pacemaker',
  caseId: 'pm-001',
  mode: 'pick',
  points: 100,
  stars: 1,
  items: { 'finding.problem': true },
  ...change
})
const _at = (iso: string) => ({
  now: new Date(iso),
  dailyCaseId: 'pm-008',
  cases: _cases,
  gamification: pacemakerGamification as SimGamification<never>
})

/** 拡張性の確かめ用の、架空のシミュレータ(最小の実装) */
const _otherSim: SimGamification<never> = {
  sim: 'ventilator',
  label: '人工呼吸器マスター',
  scoringVersion: 1,
  starLabels: ['所見がすべて正解', '閾値・感度が正しい', '安全な出力・心停止なし'],
  hashtag: 'test',
  casePath: id => `/ventilator/${id}/`,
  score: () => ({
    items: [],
    basePoints: 0,
    difficulty: 1,
    multiplier: 1,
    points: 0,
    stars: 0,
    starsMet: [false, false, false]
  }),
  itemLabel: () => null,
  categories: [],
  cases: () => Promise.resolve([]),
  badges: [],
  updateCounters: counters => ({ ...counters })
}

describe('applyResult', () => {
  it('初めての回: XP・星・連続 1 日・はじめの一歩', () => {
    const outcome = applyResult(
      { user: emptyUser(), simProfile: emptySim(1) },
      _play(),
      _at('2026-12-11T01:00:00Z')
    )
    expect(outcome.xp.total).toBe(150)
    expect(outcome.user.xp).toBe(150)
    expect(outcome.simProfile.cases['pm-001']).toEqual({
      bestStars: 1,
      plays: 1,
      lastDay: '2026-12-11',
      dayCount: 1
    })
    expect(outcome.streak).toBe(1)
    expect([outcome.levelBefore, outcome.levelAfter]).toEqual([1, 2])
    expect(outcome.newBadges).toContain('common:first_play')
    expect(outcome.user.badges['common:first_play']).toBe('2026-12-11')
  })

  it('今日の症例は 1 日 1 回だけ ×1.5。問題点を見抜くとバッジ', () => {
    const first = applyResult(
      { user: emptyUser(), simProfile: emptySim(1) },
      _play({ caseId: 'pm-008', stars: 0 }),
      _at('2026-12-11T01:00:00Z')
    )
    expect(first.xp.daily).toBe(true)
    expect(first.newBadges).toContain('pacemaker:detect_capture_failure')
    const again = applyResult(
      { user: first.user, simProfile: first.simProfile },
      _play({ caseId: 'pm-008', stars: 0 }),
      _at('2026-12-11T02:00:00Z')
    )
    expect(again.xp.daily).toBe(false)
    expect(again.newBadges).not.toContain('common:first_play')
  })

  it('連続日数は昨日から続けば +1、空けば 1 に戻る', () => {
    let state = { user: emptyUser(), simProfile: emptySim(1) }
    for (const day of ['2026-12-10', '2026-12-11', '2026-12-11', '2026-12-12']) {
      const outcome = applyResult(state, _play(), _at(`${day}T03:00:00Z`))
      state = { user: outcome.user, simProfile: outcome.simProfile }
    }
    expect(state.user.streak).toEqual({ count: 3, lastDay: '2026-12-12' })
    const gap = applyResult(state, _play(), _at('2026-12-15T03:00:00Z'))
    expect(gap.streak).toBe(1)
  })

  it('XP・レベル・連続日数は、2 つのシミュレータをまたいで貯まる', () => {
    const pacemaker = applyResult(
      { user: emptyUser(), simProfile: emptySim(1) },
      _play(),
      _at('2026-12-10T03:00:00Z')
    )
    const other = applyResult(
      { user: pacemaker.user, simProfile: emptySim(1) },
      { ..._play(), sim: 'ventilator', caseId: 'v-001', points: 60, stars: 0 },
      { ..._at('2026-12-11T03:00:00Z'), cases: [], dailyCaseId: null, gamification: _otherSim }
    )
    expect(other.user.xp).toBe(pacemaker.user.xp + 60)
    expect(other.simProfile.xp).toBe(60)
    expect(other.streak).toBe(2)
    expect(other.newBadges).toEqual(['common:two_sims'])
  })

  it('読んだ値の欠けや壊れを補う', () => {
    expect(normalizeUser(undefined)).toEqual(emptyUser())
    const sim = normalizeSim({ xp: -5, cases: { 'pm-001': { bestStars: 9 } } }, 1)
    expect(sim.xp).toBe(0)
    expect(sim.cases['pm-001']).toEqual({ bestStars: 3, plays: 0, lastDay: '', dayCount: 0 })
  })
})
