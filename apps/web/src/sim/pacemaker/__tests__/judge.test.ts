import { describe, expect, it } from 'vitest'
import { judge, type Rubric } from '../judge'
import type { ChamberMetrics, Metrics } from '../types'

const _rubric: Rubric = {
  version: 1,
  threshold_tolerance_cv: 0,
  max_pause_ms: 3000,
  safety_margin_percent: [200, 300]
}

const _v: ChamberMetrics = {
  tests_run: 1,
  reported_threshold_cv: 75,
  true_threshold_cv: 75,
  test_pulse_width_us: 400,
  loss_of_capture_paces: 2,
  final_amplitude_cv: 150,
  final_pulse_width_us: 400,
  final_true_threshold_cv: 62
}

const _metrics: Metrics = {
  a: null,
  v: _v,
  test_duration_ms: 8000,
  longest_vv_interval_ms: 2500,
  final_mode: 'VVI'
}

const _withV = (change: Partial<ChamberMetrics>): Metrics => ({
  ..._metrics,
  v: { ..._v, ...change }
})

describe('judge', () => {
  it('正しい閾値・短い心停止・2 倍の出力なら、すべて良い', () => {
    expect(judge(_metrics, _rubric)).toEqual({
      a: null,
      v: { threshold: 'correct', marginPercent: 200, margin: 'ok' },
      pauseOk: true
    })
  })

  it('閾値が違えば wrong、答えていなければ missing', () => {
    expect(judge(_withV({ reported_threshold_cv: 50 }), _rubric).v.threshold).toBe('wrong')
    expect(judge(_withV({ reported_threshold_cv: null }), _rubric).v.threshold).toBe('missing')
    expect(judge(_withV({ true_threshold_cv: null }), _rubric).v.threshold).toBe('missing')
  })

  it('心停止が上限を超えたら pauseOk が false', () => {
    expect(judge({ ..._metrics, longest_vv_interval_ms: 3001 }, _rubric).pauseOk).toBe(false)
  })

  it('出力が低すぎる・高すぎるを分ける', () => {
    expect(judge(_withV({ final_amplitude_cv: 100 }), _rubric).v.margin).toBe('low')
    expect(judge(_withV({ final_amplitude_cv: 350 }), _rubric).v.margin).toBe('high')
  })

  it('パルス幅を変えたら、そのパルス幅での閾値を基準にする', () => {
    const result = judge(
      _withV({ final_pulse_width_us: 1000, final_true_threshold_cv: 46 }),
      _rubric
    )
    expect(result.v.marginPercent).toBe(326)
    expect(result.v.margin).toBe('high')
  })

  it('心房リードがあれば、心房も別に判定する', () => {
    const a: ChamberMetrics = {
      ..._v,
      reported_threshold_cv: 100,
      true_threshold_cv: 100,
      final_amplitude_cv: 350
    }
    const result = judge({ ..._metrics, a }, _rubric)
    expect(result.a).toEqual({ threshold: 'correct', marginPercent: 350, margin: 'high' })
    expect(result.v.threshold).toBe('correct')
  })
})
