import { describe, expect, it } from 'vitest'
import { topAlarmOf } from '../alarmOrder'
import { formatClock, limitText, tileText } from '../format'
import { traceRange } from '../labels'
import { evaluateLimits } from '../limits'
import type { MonitorFrame } from '../types'

const FRAME: MonitorFrame = {
  hr: 132,
  spo2: 88,
  abp: { sys: 82, dia: 48, mean: 59 },
  etco2: 52,
  rr: 28,
  alarms: []
}

describe('上下限の判定', () => {
  it('外れた項目と、どちらに外れたかを返す', () => {
    const out = evaluateLimits(FRAME, {
      hr: { low: 50, high: 120 },
      spo2: { low: 90 },
      abp: { low: 90, high: 180 },
      etco2: { low: 25, high: 50 },
      rr: { low: 8, high: 30 }
    })
    expect(out).toEqual([
      { key: 'hr', value: 132, bound: 'high', limit: 120 },
      { key: 'spo2', value: 88, bound: 'low', limit: 90 },
      { key: 'abp', value: 82, bound: 'low', limit: 90 },
      { key: 'etco2', value: 52, bound: 'high', limit: 50 }
    ])
  })

  it('境の値ちょうどは外れていない・値が無い項目と上下限が無い場合は判定しない', () => {
    expect(evaluateLimits(FRAME, { hr: { high: 132 }, rr: { low: 28 } })).toEqual([])
    expect(evaluateLimits({ alarms: [] }, { hr: { low: 50 }, nibp: { low: 90 } })).toEqual([])
    expect(evaluateLimits(FRAME, undefined)).toEqual([])
  })

  it('非観血血圧は収縮期で判定する', () => {
    const frame: MonitorFrame = {
      nibp: { sys: 190, dia: 100, mean: 130, measuredAtMs: 0 },
      alarms: []
    }
    expect(evaluateLimits(frame, { nibp: { high: 160 } })[0]).toMatchObject({
      key: 'nibp',
      bound: 'high'
    })
  })
})

describe('数値の窓の文', () => {
  it('動脈圧は S/D とかっこ付きの平均・無い値は --', () => {
    expect(tileText(FRAME, 'abp')).toEqual({ main: '82/48', sub: '(59)' })
    expect(tileText(FRAME, 'hr')).toEqual({ main: '132', sub: '' })
    expect(tileText({ alarms: [] }, 'spo2').main).toBe('--')
    expect(tileText({ alarms: [] }, 'abp')).toEqual({ main: '--/--', sub: '(--)' })
  })

  it('体温は小数 1 桁・上下限は上限が先', () => {
    expect(tileText({ temp: 37.25, alarms: [] }, 'temp').main).toBe('37.3')
    expect(limitText({ low: 50, high: 120 }, 'hr')).toEqual(['120', '50'])
    expect(limitText({ low: 35.5 }, 'temp')).toEqual(['--', '35.5'])
  })

  it('時計は時:分:秒', () => {
    expect(formatClock(3_723_000)).toBe('01:02:03')
    expect(formatClock(3_723_000, false)).toBe('01:02')
  })
})

describe('段の目盛りとアラームの順', () => {
  it('動脈圧とカプノグラムの目盛りは値に合わせて切り替える', () => {
    expect(traceRange('abp', FRAME).max).toBe(100)
    expect(traceRange('abp', { ...FRAME, abp: { sys: 170, dia: 80, mean: 110 } }).max).toBe(200)
    expect(traceRange('co2', FRAME).max).toBe(75)
    expect(traceRange('co2', null).max).toBe(50)
  })

  it('いちばん高い優先度のアラームを選ぶ(同じなら先のもの)', () => {
    expect(
      topAlarmOf([
        { message: 'a', priority: 'advisory' },
        { message: 'b', priority: 'warning' },
        { message: 'c', priority: 'crisis' },
        { message: 'd', priority: 'crisis' }
      ])?.message
    ).toBe('c')
    expect(topAlarmOf([])).toBeNull()
  })
})
