import { describe, expect, it } from 'vitest'
import { channelOf, monitorAlarmsOf, monitorFrameOf, monitorLimitsOf } from '../monitorAdapter'
import { ventAlarmsOf } from '../screen/ventAlarms'
import type { View } from '../types'

const _t = (key: string) => key

function _view(overrides: Partial<View> = {}): View {
  return {
    monitor: { spo2_permil: 968, map_mmhg: 80, sbp_mmhg: 113, dbp_mmhg: 63, hr_bpm: 92 },
    etco2_dmmhg: 254,
    trend: { rate_total_bpm: 16 },
    alarm_status: [],
    alarm_limits: {},
    ...overrides
  } as unknown as View
}

describe('モニタの橋渡し', () => {
  it('コアの値を MonitorFrame の単位にする', () => {
    expect(monitorFrameOf(_view(), _t)).toEqual({
      alarms: [],
      hr: 92,
      spo2: 97,
      abp: { sys: 113, dia: 63, mean: 80 },
      etco2: 25,
      rr: 16
    })
  })

  it('値の無い項目は入れない', () => {
    const view = _view({ monitor: null, etco2_dmmhg: null, trend: null })
    expect(monitorFrameOf(view, _t)).toEqual({ alarms: [] })
  })

  it('呼吸器が止まったら、呼吸数は止まった値ではなく 0', () => {
    expect(monitorFrameOf(_view({ power: 'off' }), _t).rr).toBe(0)
    expect(monitorFrameOf(_view({ power: 'battery' }), _t).rr).toBe(16)
  })

  it('1 チャンネルを取り出す', () => {
    const samples = new Float32Array([0, 1, 2, 10, 11, 12])
    expect(Array.from(channelOf(samples, 3, 1))).toEqual([1, 11])
  })
})

describe('モニタのアラームの振り分け', () => {
  const statuses = [
    { alarm: 'paw_high', priority: 'high' },
    { alarm: 'spo2_low', priority: 'high' },
    { alarm: 'vt_low', priority: 'medium' },
    { alarm: 'etco2_high', priority: 'medium' },
    { alarm: 'apnea', priority: 'high' }
  ] as View['alarm_status']

  it('SpO2・EtCO2 はモニタへ、呼吸器のアラームはモニタに出さない', () => {
    const alarms = monitorAlarmsOf(_view({ alarm_status: statuses }), _t)
    expect(alarms).toEqual([
      { message: 'SpO2 下限', priority: 'crisis', key: 'spo2' },
      { message: 'EtCO2 上限', priority: 'warning', key: 'etco2' }
    ])
  })

  it('呼吸器の画面には呼吸器のアラームだけを、優先度の高い順に出す', () => {
    const vent = ventAlarmsOf({ alarm_status: statuses })
    expect(vent.map(status => status.alarm)).toEqual(['paw_high', 'apnea', 'vt_low'])
  })

  it('HR・動脈圧のアラームもコアの alarm_status から出す(2026-12-15 にコアへ移した)', () => {
    const view = _view({
      alarm_status: [
        { alarm: 'hr_high', priority: 'medium' },
        { alarm: 'abp_low', priority: 'medium' }
      ] as View['alarm_status']
    })
    expect(monitorAlarmsOf(view, _t)).toEqual([
      { message: 'HR 上限', priority: 'warning', key: 'hr' },
      { message: 'ART 下限', priority: 'warning', key: 'abp' }
    ])
    // コアが鳴らしていなければ、値が外れていても出さない(判定はコア)
    const quiet = _view({
      monitor: { spo2_permil: 970, map_mmhg: 40, sbp_mmhg: 60, dbp_mmhg: 30, hr_bpm: 160 }
    })
    expect(monitorAlarmsOf(quiet, _t)).toEqual([])
  })

  it('モニタの上下限はコアの値、下限の 0(切)は出さない', () => {
    const limits = monitorLimitsOf({
      alarm_limits: {
        spo2_low_permil: 900,
        etco2_high_dmmhg: 550,
        etco2_low_dmmhg: 0,
        hr_high_bpm: 120,
        hr_low_bpm: 50,
        abp_high_mmhg: 160,
        abp_low_mmhg: 90
      }
    })
    expect(limits).toEqual({
      hr: { low: 50, high: 120 },
      abp: { low: 90, high: 160 },
      spo2: { low: 90 },
      etco2: { high: 55 }
    })
  })
})
