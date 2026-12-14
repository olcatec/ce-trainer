import { beforeAll, describe, expect, it } from 'vitest'
import { settingsSpec, VentilatorEngine } from '../../engine'
import { loadVentilatorCore, scenarioJson } from '../../__tests__/coreFixture'
import type { SettingsSpec, View } from '../../types'
import { alarmBars, barDomain, barRatio, isOff, niceCeil } from '../alarmBars'
import { PanelModel } from '../panelModel'

let spec: SettingsSpec

beforeAll(() => {
  loadVentilatorCore()
  spec = settingsSpec()
})

/** 症例を少し進めた画面の状態(1 呼吸以上の測定値が入る) */
function _view(id: string, ms = 20_000): View {
  const engine = new VentilatorEngine(scenarioJson(id), '1')
  engine.step(ms)
  const view = engine.view()
  engine.free()
  return view
}

function _model(view: View): PanelModel {
  const model = new PanelModel(spec, () => Promise.resolve())
  model.sync(view)
  model.setSection('alarms')
  return model
}

describe('アラームの上下限のバー', () => {
  it('上限と下限を種類ごとに組にする(並びはコアの並び・上限だけ・下限だけの種類もある)', () => {
    const view = _view('vt-001')
    const bars = alarmBars(_model(view).items('alarms'), view)
    expect(bars.map(bar => bar.key)).toEqual([
      'paw',
      'mv',
      'vt',
      'rate',
      'etco2',
      'spo2',
      'hr',
      'abp'
    ])
    const rate = bars.find(bar => bar.key === 'rate')!
    expect(rate.high?.spec.field).toBe('rate_high_bpm')
    expect(rate.low).toBeNull()
    const spo2 = bars.find(bar => bar.key === 'spo2')!
    expect(spo2.high).toBeNull()
    expect(spo2.low?.spec.field).toBe('spo2_low_permil')
    expect(bars.find(bar => bar.key === 'paw')!.unit).toBe('cmH2O')
  })

  it('今の値はコアがアラームの判定に使う値(ピーク圧・呼気の 1 回換気量・分時換気量・回数・EtCO2・SpO2)', () => {
    const view = _view('vt-001')
    const bars = alarmBars(_model(view).items('alarms'), view)
    const current = Object.fromEntries(bars.map(bar => [bar.key, bar.current]))
    expect(current['paw']).toBe(view.last_breath?.peak_ccm)
    expect(current['vt']).toBe(view.last_breath?.vte_ml)
    expect(current['mv']).toBe(view.trend?.minute_volume_mlpm)
    expect(current['rate']).toBe(view.trend?.rate_total_bpm)
    expect(current['etco2']).toBe(view.etco2_dmmhg)
    expect(current['spo2']).toBe(view.monitor?.spo2_permil)
  })

  it('今の値が確定した上限を超えたら outside が high・色はコアの優先度(気道内圧は高・1 回換気量は中)', () => {
    const view = _view('vt-001')
    const peak = view.last_breath!.peak_ccm
    const vte = view.last_breath!.vte_ml
    const lowered: View = {
      ...view,
      alarm_limits: { ...view.alarm_limits, paw_high_ccm: peak - 200, vt_high_ml: vte - 50 }
    }
    const bars = alarmBars(_model(lowered).items('alarms'), lowered)
    const paw = bars.find(bar => bar.key === 'paw')!
    expect(paw.outside).toBe('high')
    expect(paw.priority).toBe('high')
    const vt = bars.find(bar => bar.key === 'vt')!
    expect(vt.outside).toBe('high')
    expect(vt.priority).toBe('medium')
  })

  it('鳴っている側を sounding に出す(鳴っていなければ外れていても null)', () => {
    const view = _view('vt-001')
    const silent: View = { ...view, alarm_status: [] }
    const quiet = alarmBars(_model(silent).items('alarms'), silent)
    expect(quiet.every(bar => bar.sounding === null)).toBe(true)
    const ringing: View = {
      ...view,
      alarm_status: [{ alarm: 'mv_low', priority: 'high' }]
    }
    const bars = alarmBars(_model(ringing).items('alarms'), ringing)
    const mv = bars.find(bar => bar.key === 'mv')!
    expect(mv.sounding).toBe('low')
    expect(mv.priority).toBe('high')
    expect(bars.find(bar => bar.key === 'vt')!.sounding).toBeNull()
  })

  it('未確定の上限では外れの判定を変えない(コアは確定した値で鳴らす)', () => {
    const view = _view('vt-001')
    const model = _model(view)
    model.select('paw_high_ccm')
    model.setValue(1000)
    const paw = alarmBars(model.items('alarms'), view).find(bar => bar.key === 'paw')!
    expect(paw.high?.pending).toBe(true)
    expect(paw.outside).toBeNull()
  })

  it('下限の 0 は「切」で、下回っても外れにしない', () => {
    const view = _view('vt-001')
    const off: View = { ...view, alarm_limits: { ...view.alarm_limits, vt_low_ml: 0 } }
    const vt = alarmBars(_model(off).items('alarms'), off).find(bar => bar.key === 'vt')!
    expect(isOff(vt.low)).toBe(true)
    expect(vt.outside).toBeNull()
  })

  it('計算の問いで分時換気量を隠している間は、バーの今の値も隠す', () => {
    const view = _view('vt-001')
    const question = { kind: 'calc', quantity: 'minute_ventilation', status: { state: 'shown' } }
    const asking = { ...view, questions: [question] } as unknown as View
    const bars = alarmBars(_model(asking).items('alarms'), asking)
    expect(bars.find(bar => bar.key === 'mv')!.hidden).toBe(true)
    expect(bars.find(bar => bar.key === 'vt')!.hidden).toBe(false)
  })
})

describe('バーの表示の幅', () => {
  it('切りのよい数に上げる', () => {
    expect(niceCeil(3125)).toBe(4000)
    expect(niceCeil(712.5)).toBe(800)
    expect(niceCeil(10000)).toBe(10000)
    expect(niceCeil(43.75)).toBe(50)
  })

  it('左端は下限の範囲の下端・右端は上限などの 1.25 倍(上限の範囲の上端で止める)。上限が無ければ下限の範囲', () => {
    const view = _view('vt-001')
    const items = _model(view).items('alarms')
    const pick = (field: string) => items.find(item => item.spec.field === field) ?? null
    const paw = barDomain(pick('paw_high_ccm'), pick('paw_low_ccm'), 1500)
    expect(paw.min).toBe(0)
    expect(paw.max).toBeGreaterThan(Number(pick('paw_high_ccm')!.value))
    expect(paw.max).toBeLessThanOrEqual(8000)
    expect(barDomain(null, pick('spo2_low_permil'), 990)).toEqual({ min: 700, max: 1000 })
    // 範囲の外の値は端に寄せる
    expect(barRatio({ domain: { min: 700, max: 1000 } }, 600)).toBe(0)
    expect(barRatio({ domain: { min: 0, max: 100 } }, 50)).toBe(0.5)
  })
})
