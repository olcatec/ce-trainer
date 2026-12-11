import { describe, expect, it } from 'vitest'
import {
  clamp,
  formatClock,
  formatMillivolts,
  formatPulseWidth,
  formatSeconds,
  formatThreshold,
  formatVolts
} from '../format'

describe('format', () => {
  it('単位つきの文字列にする', () => {
    expect(formatVolts(75)).toBe('0.75 V')
    expect(formatVolts(350)).toBe('3.50 V')
    expect(formatPulseWidth(400)).toBe('0.40 ms')
    expect(formatThreshold(62, 400)).toBe('0.62 V / 0.40 ms')
    expect(formatMillivolts(2000)).toBe('2.0 mV')
    expect(formatMillivolts(150)).toBe('0.15 mV')
    expect(formatMillivolts(750)).toBe('0.75 mV')
    expect(formatMillivolts(500)).toBe('0.5 mV')
    expect(formatSeconds(2500)).toBe('2.5 秒')
  })

  it('刻みを分と秒にする', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(65_400)).toBe('1:05')
  })

  it('範囲の中へ収める', () => {
    expect(clamp(5, 10, 20)).toBe(10)
    expect(clamp(25, 10, 20)).toBe(20)
    expect(clamp(15, 10, 20)).toBe(15)
  })
})
