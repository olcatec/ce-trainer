import { describe, expect, it } from 'vitest'
import type { View } from '../../types'
import { hiddenReadouts, ventReadouts } from '../readouts'

function _view(questions: Record<string, unknown>[], extra: Partial<View> = {}): View {
  return {
    last_breath: { peak_ccm: 2210, mean_ccm: 980, peep_ccm: 702, vte_ml: 401 },
    trend: { minute_volume_mlpm: 7218, rate_total_bpm: 18 },
    settings_flow_lpm: 40,
    alarm_limits: { paw_high_ccm: 3300, paw_low_ccm: 0, mv_high_mlpm: 12400, mv_low_mlpm: 6200 },
    measured: {
      pplat_ccm: 1849,
      cstat_ulpc: 47120,
      rinsp_cres: 1260,
      total_peep_ccm: 810,
      intrinsic_peep_ccm: 110,
      p01_ccm: null,
      insp_hold_unstable: true,
      exp_hold_unstable: false
    },
    questions,
    ...extra
  } as unknown as View
}

const _calc = (quantity: string, state: string) => ({
  kind: 'calc',
  quantity,
  status: { state }
})

describe('呼吸器の画面の測定値', () => {
  it('圧は整数の cmH2O・アラームの上下限を添える(下限の 0 は「-」)', () => {
    const { main } = ventReadouts(_view([]))
    const byKey = Object.fromEntries(main.map(r => [r.key, r]))
    expect(byKey['ppeak']).toMatchObject({ value: '22', limits: '33 / -' })
    expect(byKey['mve']).toMatchObject({ value: '7.2', limits: '12.4 / 6.2' })
    expect(byKey['flow']).toMatchObject({ value: '40', absent: false })
  })

  it('設定の吸気流量は量規定の矩形のときだけ出す', () => {
    const { main } = ventReadouts(_view([], { settings_flow_lpm: null }))
    expect(main.find(r => r.key === 'flow')?.absent).toBe(true)
  })

  it('ホールドの結果と「不安定」の印', () => {
    const { hold } = ventReadouts(_view([]))
    const byKey = Object.fromEntries(hold.map(r => [r.key, r]))
    expect(byKey['pplat']).toMatchObject({ value: '18', unstable: true })
    expect(byKey['cstat']).toMatchObject({ value: '47', unstable: true })
    expect(byKey['rinsp']).toMatchObject({ value: '13' })
    expect(byKey['peeptot']).toMatchObject({ value: '8', unstable: false })
    expect(byKey['p01']).toMatchObject({ value: '--', unstable: false })
  })
})

describe('計算の問いの間は、その量の計算値を隠す', () => {
  it('答えるまで(出す前・出している間)は隠す', () => {
    for (const state of ['not_asked', 'needs_measurement', 'asked']) {
      const { hold } = ventReadouts(_view([_calc('static_compliance', state)]))
      expect(hold.find(r => r.key === 'cstat')).toMatchObject({ value: '***', hidden: true })
      // 計算に使う値(プラトー圧・総 PEEP)は隠さない
      expect(hold.find(r => r.key === 'pplat')?.hidden).toBe(false)
    }
  })

  it('答えた後と、問いの無い症例では出す', () => {
    expect(hiddenReadouts(_view([_calc('static_compliance', 'answered')])).size).toBe(0)
    expect(hiddenReadouts(_view([])).size).toBe(0)
  })

  it('量ごとに隠す値が決まっている', () => {
    const hidden = hiddenReadouts(
      _view([
        _calc('airway_resistance', 'asked'),
        _calc('minute_ventilation', 'not_asked'),
        _calc('intrinsic_peep', 'asked'),
        { kind: 'action', status: { state: 'asked' } }
      ])
    )
    expect([...hidden].sort()).toEqual(['mve', 'peepi', 'rinsp'])
  })
})
