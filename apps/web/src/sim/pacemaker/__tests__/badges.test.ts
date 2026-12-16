import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { allBadges } from '@/gamification/badgeCatalog'
import type { PlayResult } from '@/gamification/profileTypes'
import { COUNTERS, updatePacemakerCounters } from '../badges'
import { CATEGORY_BY_CASE } from '../caseCategories'

const _play = (change: Partial<PlayResult> = {}): PlayResult => ({
  sim: 'pacemaker',
  caseId: 'pm-001',
  mode: 'random',
  points: 100,
  stars: 3,
  items: {},
  ...change
})

describe('ペースメーカーのバッジ', () => {
  it('すべてのシナリオに分類がある', () => {
    const dir = new URL('../../../../../../scenarios/pacemaker/', import.meta.url)
    const ids = readdirSync(dir)
      .filter(name => name.endsWith('.yaml'))
      .map(name => name.replace('.yaml', ''))
    expect(ids.length).toBeGreaterThan(0)
    expect(ids.filter(id => !CATEGORY_BY_CASE[id])).toEqual([])
    expect(Object.keys(CATEGORY_BY_CASE).sort()).toEqual(ids.sort())
  })

  it('バッジの ID は重ならず、`common:` か、登録したシミュレータの名前で始まる', () => {
    const ids = allBadges().map(def => def.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => /^(common|pacemaker|cath|ventilator):[a-z0-9_]+$/.test(id))).toBe(true)
  })

  it('数: 閾値の正解・安全な閾値テスト・ランダムの連続 ★3・見抜いた問題点', () => {
    let counters = updatePacemakerCounters(
      {},
      _play({
        items: {
          'a.threshold': true,
          'v.threshold': true,
          'bonus.threshold_all': true,
          pause: true,
          'finding.problem': true
        }
      }),
      { id: 'pm-008', category: 'lead', problem: 'capture_failure' }
    )
    expect(counters[COUNTERS.thresholdExact]).toBe(2)
    expect(counters[COUNTERS.safeTests]).toBe(1)
    expect(counters[COUNTERS.randomStreak]).toBe(1)
    expect(counters[COUNTERS.detect('capture_failure')]).toBe(1)
    counters = updatePacemakerCounters(counters, _play({ mode: 'pick', stars: 0 }), undefined)
    expect(counters[COUNTERS.randomStreak]).toBe(1)
    counters = updatePacemakerCounters(counters, _play({ stars: 2 }), undefined)
    expect(counters[COUNTERS.randomStreak]).toBe(0)
  })
})
