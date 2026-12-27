import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Difficulty } from '@/gamification/difficulty'
import { itemOutcomes } from '@/gamification/types'
import { CLEANING_OPEN } from '@/simulators'
import { registeredSims, simGamification } from '@/gamification/registry'
import { pacemakerGamification } from '../gamification'
import type { Rubric } from '../judge'
import type { ChamberMetrics, Metrics, Rhythm } from '../types'

const _rubric: Rubric = {
  version: 1,
  threshold_tolerance_cv: 0,
  max_pause_ms: 3000,
  safety_margin_percent: [200, 300]
}

const _chamber: ChamberMetrics = {
  tests_run: 1,
  reported_threshold_cv: 75,
  true_threshold_cv: 75,
  test_pulse_width_us: 400,
  loss_of_capture_paces: 2,
  final_amplitude_cv: 150,
  final_pulse_width_us: 400,
  final_true_threshold_cv: 62,
  sensing_tests_run: 1,
  measured_sensing_uv: 8000,
  true_wave_uv: 8000,
  final_sensitivity_uv: 2000
}

const _truth: Rhythm = {
  sinus: 'normal',
  av_conduction: 'blocked',
  intrinsic_ventricular: 'present',
  problem: 'none'
}

/** 2 つのリードで、すべて正しくできた回 */
const _perfect: Metrics = {
  a: _chamber,
  v: _chamber,
  test_duration_ms: 8000,
  longest_vv_interval_ms: 1200,
  final_mode: 'DDD',
  reported_rhythm: _truth,
  true_rhythm: _truth
}

const _score = (metrics: Metrics, rubric: Rubric = _rubric, difficulty: Difficulty = 1) =>
  pacemakerGamification.score({ metrics, rubric, difficulty })
const _item = (metrics: Metrics, key: string, rubric?: Rubric) =>
  _score(metrics, rubric).items.find(item => item.key === key)

describe('pacemakerGamification.score', () => {
  it('すべて正しければ ★3 で、上級の点は Firestore のルールの上限と同じ', () => {
    const result = _score(_perfect, _rubric, 3)
    expect(result.stars).toBe(3)
    expect(result.starsMet).toEqual([true, true, true])
    expect(result.basePoints).toBe(145)
    expect(result.points).toBe(290)
    const rules = readFileSync(
      new URL('../../../../../../firestore.rules', import.meta.url),
      'utf8'
    )
    expect(rules).toContain(`'pacemaker': ${result.points},`)
  })

  it('所見を 1 問間違えると ★1 を失い、その 10 点だけ減る', () => {
    const result = _score({ ..._perfect, reported_rhythm: { ..._truth, problem: 'pmt' } })
    expect(result.starsMet).toEqual([false, true, true])
    expect(result.points).toBe(_score(_perfect).points - 10)
    expect(_item({ ..._perfect, reported_rhythm: null }, 'finding.sinus')?.ok).toBe(false)
  })

  it('閾値が違えば ★2 を失う。採点しない症例は対象外で、丁寧さの点も対象外', () => {
    const wrong = { ..._perfect, v: { ..._chamber, reported_threshold_cv: 50 } }
    expect(_score(wrong).starsMet).toEqual([true, false, true])
    const skipped = { ..._rubric, score_threshold: false }
    expect(_item(wrong, 'v.threshold', skipped)?.ok).toBeNull()
    expect(_item(wrong, 'bonus.threshold_all', skipped)?.ok).toBeNull()
    expect(_score(wrong, skipped).starsMet[1]).toBe(true)
  })

  it('閾値を採点しない症例で何も測らなければ ★2 にしない', () => {
    const skipped = { ..._rubric, score_threshold: false }
    const untested = { ..._chamber, tests_run: 0, sensing_tests_run: 0 }
    expect(_score({ ..._perfect, a: untested, v: untested }, skipped).starsMet[1]).toBe(false)
    expect(_score({ ..._perfect, a: untested }, skipped).starsMet[1]).toBe(true)
  })

  it('波高テストをしていなければ、感度は対象外で丁寧さの 5 点が入らない', () => {
    const noSensing = { ..._perfect, a: { ..._chamber, sensing_tests_run: 0 } }
    expect(_item(noSensing, 'a.sensing')?.ok).toBeNull()
    expect(_item(noSensing, 'bonus.sensing_all')?.points).toBe(0)
    expect(_score(noSensing).stars).toBe(3)
  })

  it('長い心停止・高すぎる出力は ★3 を失う', () => {
    expect(_score({ ..._perfect, longest_vv_interval_ms: 4000 }).starsMet[2]).toBe(false)
    const high = { ..._perfect, v: { ..._chamber, final_amplitude_cv: 500 } }
    expect(_score(high).starsMet[2]).toBe(false)
  })

  it('心房リードが無ければ、部屋の前置きを付けない', () => {
    const single = _score({ ..._perfect, a: null })
    expect(single.items.some(item => item.key.startsWith('a.'))).toBe(false)
    expect(single.items.find(item => item.key === 'v.threshold')?.prefix).toBeUndefined()
  })

  it('記録には対象外を除いた ○/× だけを残す', () => {
    const noSensing = { ..._perfect, a: { ..._chamber, sensing_tests_run: 0 } }
    const outcomes = itemOutcomes(_score(noSensing).items)
    expect(outcomes['a.sensing']).toBeUndefined()
    expect(outcomes['bonus.sensing_all']).toBe(false)
    expect(Object.keys(outcomes).every(key => /^[a-z_.]+$/.test(key))).toBe(true)
  })

  it('登録表から引ける', () => {
    expect(registeredSims()).toEqual([
      'pacemaker',
      'cath',
      'ventilator',
      ...(CLEANING_OPEN ? ['cleaning'] : [])
    ])
    expect(simGamification('pacemaker')).toBe(pacemakerGamification)
  })
})
