import { describe, expect, it } from 'vitest'
import { clock, cmH2O, litersPerMin } from '../format'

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

  it('経過時間は m:ss', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(65_400)).toBe('1:05')
    expect(clock(600_000)).toBe('10:00')
  })
})
