import { describe, expect, it } from 'vitest'
import { channelOf, monitorFrameOf } from '../monitorAdapter'
import type { View } from '../types'

describe('モニタの橋渡し', () => {
  it('コアの値を MonitorFrame の単位にする', () => {
    const view = {
      monitor: { spo2_permil: 968, map_mmhg: 80, sbp_mmhg: 113, dbp_mmhg: 63, hr_bpm: 92 },
      etco2_dmmhg: 254,
      trend: { rate_total_bpm: 16 }
    } as unknown as View
    expect(monitorFrameOf(view)).toEqual({
      alarms: [],
      hr: 92,
      spo2: 97,
      abp: { sys: 113, dia: 63, mean: 80 },
      etco2: 25,
      rr: 16
    })
  })

  it('値の無い項目は入れない', () => {
    const view = { monitor: null, etco2_dmmhg: null, trend: null } as unknown as View
    expect(monitorFrameOf(view)).toEqual({ alarms: [] })
  })

  it('1 チャンネルを取り出す', () => {
    const samples = new Float32Array([0, 1, 2, 10, 11, 12])
    expect(Array.from(channelOf(samples, 3, 1))).toEqual([1, 11])
  })
})
