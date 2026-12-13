import { describe, expect, it } from 'vitest'
import { clock, cmH2O, litersPerMin, NUMERIC_LABELS, ventNumerics } from '../format'
import type { View } from '../../types'

describe('呼吸器の画面の値の書き方', () => {
  it('圧は整数の cmH2O(四捨五入)', () => {
    expect(cmH2O(1849)).toBe('18')
    expect(cmH2O(1850)).toBe('19')
    expect(cmH2O(null)).toBe('--')
  })

  it('分時換気量は L/min の小数 1 桁', () => {
    expect(litersPerMin(7240)).toBe('7.2')
    expect(litersPerMin(undefined)).toBe('--')
  })

  it('測定値は見出しと同じ数だけ並ぶ', () => {
    const view = {
      last_breath: { peak_ccm: 2210, mean_ccm: 980, peep_ccm: 702, vte_ml: 401 },
      trend: { minute_volume_mlpm: 7218, rate_total_bpm: 18 },
      settings_flow_lpm: 40
    } as unknown as View
    expect(ventNumerics(view)).toEqual(['22', '10', '7', '401', '7.2', '18', '40'])
    expect(ventNumerics(view)).toHaveLength(NUMERIC_LABELS.length)
  })

  it('経過時間は m:ss', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(65_400)).toBe('1:05')
    expect(clock(600_000)).toBe('10:00')
  })
})
