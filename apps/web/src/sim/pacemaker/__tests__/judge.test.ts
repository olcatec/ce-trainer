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
  final_true_threshold_cv: 62,
  sensing_tests_run: 0,
  measured_sensing_uv: null,
  true_wave_uv: 8000,
  final_sensitivity_uv: 2000
}

const _metrics: Metrics = {
  a: null,
  v: _v,
  test_duration_ms: 8000,
  longest_vv_interval_ms: 2500,
  final_mode: 'VVI',
  reported_rhythm: null,
  true_rhythm: {
    sinus: 'normal',
    av_conduction: 'blocked',
    intrinsic_ventricular: 'present',
    problem: 'none'
  }
}

const _withV = (change: Partial<ChamberMetrics>): Metrics => ({
  ..._metrics,
  v: { ..._v, ...change }
})

describe('judge', () => {
  it('正しい閾値・短い心停止・2 倍の出力なら、すべて良い', () => {
    expect(judge(_metrics, _rubric)).toEqual({
      a: null,
      v: { threshold: 'correct', marginPercent: 200, margin: 'ok', sensing: null },
      pauseOk: true,
      rhythm: { items: null, correct: 0 }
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

  it('2.5 V・0.4 ms 以下まで下げていれば、上限を超えていても高すぎるとしない', () => {
    // 閾値 0.62 V(0.4 ms)に 2.5 V は 403 %
    const lowThreshold = { true_threshold_cv: 62, reported_threshold_cv: 62 }
    const at250 = judge(_withV({ ...lowThreshold, final_amplitude_cv: 250 }), _rubric).v
    expect(at250.marginPercent).toBe(403)
    expect(at250.margin).toBe('ok')
    expect(judge(_withV({ ...lowThreshold, final_amplitude_cv: 275 }), _rubric).v.margin).toBe(
      'high'
    )
    // パルス幅を広げていれば、2.5 V でも高すぎる(閾値 0.62 V(0.4 ms)は 1.0 ms で 0.46 V ほど)
    const wide = judge(
      _withV({
        ...lowThreshold,
        final_amplitude_cv: 250,
        final_pulse_width_us: 1000,
        final_true_threshold_cv: 46
      }),
      _rubric
    ).v
    expect(wide.margin).toBe('high')
    // 低すぎるのは電圧にかかわらず低すぎる
    expect(judge(_withV({ final_amplitude_cv: 100 }), _rubric).v.margin).toBe('low')
  })

  it('パルス幅を変えたら、そのパルス幅での閾値を基準にする', () => {
    const result = judge(
      _withV({ final_amplitude_cv: 300, final_pulse_width_us: 1000, final_true_threshold_cv: 92 }),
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
    expect(result.a).toEqual({
      threshold: 'correct',
      marginPercent: 350,
      margin: 'high',
      sensing: null
    })
    expect(result.v.threshold).toBe('correct')
  })

  it('波高テストをした部屋は、波高 ÷ 感度で感度の設定を判定する', () => {
    const tested = judge(_withV({ sensing_tests_run: 1, measured_sensing_uv: 8000 }), _rubric).v
      .sensing
    expect(tested).toEqual({ measuredUv: 8000, marginPercent: 400, ok: true })
    const tooHigh = judge(
      _withV({ sensing_tests_run: 1, measured_sensing_uv: null, final_sensitivity_uv: 5000 }),
      _rubric
    ).v.sensing
    expect(tooHigh).toEqual({ measuredUv: null, marginPercent: 160, ok: false })
  })

  it('所見は問いごとに正否を出す', () => {
    const reported = {
      sinus: 'bradycardia',
      av_conduction: 'blocked',
      intrinsic_ventricular: 'absent',
      problem: 'none'
    } as const
    const result = judge({ ..._metrics, reported_rhythm: reported }, _rubric).rhythm
    expect(result).toEqual({
      items: { sinus: false, av_conduction: true, intrinsic_ventricular: false, problem: true },
      correct: 2
    })
  })
})
