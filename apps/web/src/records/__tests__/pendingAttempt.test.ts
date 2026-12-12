import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AttemptSummary } from '../attempts'
import {
  hasPendingAttempt,
  stashPendingAttempt,
  takePendingAttempt,
  takePendingEntry
} from '../pendingAttempt'

const _summary: AttemptSummary = {
  sim: 'pacemaker',
  scenarioId: 'pm-001',
  mode: 'pick',
  ok: 3,
  total: 4,
  rhythmCorrect: 4,
  rhythmTotal: 4,
  thresholdA: null,
  thresholdV: 'correct',
  pauseOk: true,
  durationS: 300
}

/** テストは Node で動くので、sessionStorage の代わりを置く */
function _storage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: key => map.get(key) ?? null,
    key: index => [...map.keys()][index] ?? null,
    removeItem: key => void map.delete(key),
    setItem: (key, value) => void map.set(key, value)
  }
}

describe('ログインまで預ける結果', () => {
  beforeEach(() => vi.stubGlobal('sessionStorage', _storage()))

  it('預けた結果を 1 回だけ取り出せる', () => {
    stashPendingAttempt(_summary, 1000)
    expect(takePendingAttempt(2000)).toEqual(_summary)
    expect(takePendingAttempt(3000)).toBeNull()
  })

  it('預かっているかは、取り出さずに確かめられる', () => {
    expect(hasPendingAttempt(2000)).toBe(false)
    stashPendingAttempt(_summary, 1000)
    expect(hasPendingAttempt(2000)).toBe(true)
    expect(hasPendingAttempt(2000)).toBe(true)
    expect(takePendingAttempt(2000)).toEqual(_summary)
    expect(hasPendingAttempt(2000)).toBe(false)
  })

  it('30 分より古い結果は、預かっていないとみなす', () => {
    stashPendingAttempt(_summary, 0)
    expect(hasPendingAttempt(30 * 60 * 1000)).toBe(true)
    expect(hasPendingAttempt(30 * 60 * 1000 + 1)).toBe(false)
  })

  it('30 分より古い結果は捨てる', () => {
    stashPendingAttempt(_summary, 0)
    expect(takePendingAttempt(30 * 60 * 1000 + 1)).toBeNull()
  })

  it('壊れた中身は捨てる', () => {
    sessionStorage.setItem('cet:pending-attempt', '{')
    expect(takePendingAttempt()).toBeNull()
  })
  it('預けた時刻も取り出せる(連続日数・今日の症例はこの日で数える)', () => {
    stashPendingAttempt(_summary, 1000)
    expect(takePendingEntry(2000)).toEqual({ summary: _summary, storedAt: 1000 })
    expect(takePendingEntry(2000)).toBeNull()
  })
})
