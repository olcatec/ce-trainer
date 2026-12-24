import { describe, expect, it } from 'vitest'
import { polyline, sharedScales } from '../result/resultWaves'
import { targetBounds, targetGauge } from '../result/targetGauge'
import type { WaveSnapshot } from '@/sim/ventilator/waveCapture'

const snap = (paw: number[], flow: number[], vol: number[]): WaveSnapshot => ({
  intervalMs: 10,
  paw,
  flow,
  vol,
  atMs: 0,
  mode: 'VCV',
  peakCcm: null,
  peepCcm: null,
  vteMl: null,
  rateBpm: null
})

describe('結果の波形の図', () => {
  it('並べる図のすべてが収まる共通の目盛りにする', () => {
    const scales = sharedScales([
      snap([5, 25], [-40, 50], [0, 400]),
      snap([5, 42], [-90, 30], [0, 650])
    ])
    expect(scales.paw.high).toBe(50)
    expect(scales.flow.high).toBe(120)
    expect(scales.vol.high).toBe(800)
  })

  it('横 1 画素に最小と最大だけ残し、尖りを落とさない', () => {
    const values = Array.from({ length: 1000 }, (_, i) => (i === 503 ? 40 : 10))
    const scale = { low: 0, high: 40, ticks: [] }
    const points = polyline(values, 10, 10_000, scale, 100, 40).split(' ')
    expect(points.length).toBeLessThan(220)
    expect(points.some(point => point.endsWith(',0.0'))).toBe(true)
  })
})

describe('目標の帯の棒', () => {
  const labels = { low: '低い', ok: '目標', high: '高い' }

  it('範囲の目標は 低い・目標・高い の 3 つの帯で、値は帯の中の位置', () => {
    const gauge = targetGauge([60, 80], 70, labels)
    expect(gauge.segments.map(segment => segment.label)).toEqual(['低い', '目標', '高い'])
    const [low, ok] = gauge.segments
    expect(gauge.value!).toBeGreaterThan(low!.to)
    expect(gauge.value!).toBeLessThan(ok!.to)
  })

  it('値が目標の外でも棒に収まる', () => {
    const gauge = targetGauge([60, 80], 140, labels)
    expect(gauge.value!).toBeLessThan(gauge.max)
    expect(gauge.value!).toBeGreaterThan(gauge.segments[1]!.to)
  })

  it('下限だけ・上限だけの目標は帯が 2 つ。SpO2 の 100 % の上限は下限だけにする', () => {
    expect(targetGauge([920, null], 950, labels).segments.map(s => s.label)).toEqual([
      '低い',
      '目標'
    ])
    expect(targetGauge([null, 3000], 2500, labels).segments.map(s => s.label)).toEqual([
      '目標',
      '高い'
    ])
    expect(targetBounds('spo2_permil', [920, 1000], 'range')).toEqual([920, null])
    expect(targetBounds('driving_ccm', 1500, 'max')).toEqual([null, 1500])
    expect(targetBounds('x', null, 'range')).toBeNull()
  })
})
