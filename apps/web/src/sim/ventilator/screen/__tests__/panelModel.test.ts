import { beforeAll, describe, expect, it } from 'vitest'
import { settingsSpec, VentilatorEngine } from '../../engine'
import { loadVentilatorCore, scenarioJson } from '../../__tests__/coreFixture'
import type { Command, SettingsSpec, View } from '../../types'
import { formatField } from '../fields'
import { modeOptions, visibleFields } from '../panelFields'
import { PanelModel } from '../panelModel'

let spec: SettingsSpec

beforeAll(() => {
  loadVentilatorCore()
  spec = settingsSpec()
})

function _view(id: string): View {
  const engine = new VentilatorEngine(scenarioJson(id), '1')
  const view = engine.view()
  engine.free()
  return view
}

/** 送った操作を記録し、reject を返せる偽のコア */
function _fakeSend(error?: string) {
  const sent: Command[] = []
  const send = (command: Command) => {
    sent.push(command)
    return error ? Promise.reject(new Error(error)) : Promise.resolve()
  }
  return { sent, send }
}

describe('操作パネルの項目は settings_spec から作る', () => {
  it('モード → そのモードの項目の並び(コアの並びのまま)', () => {
    const { send } = _fakeSend()
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    const fields = model.items().map(item => item.spec.field)
    const vcv = spec.modes.find(mode => mode.mode === 'VCV')!.fields.map(field => field.field)
    expect(fields).toEqual(['mode', ...vcv])
  })

  it('範囲・刻みはコアの値。画面の単位で書く', () => {
    const vt = spec.modes[0]!.fields.find(field => field.field === 'peep_ccm')!
    expect(vt).toMatchObject({ kind: 'number', min: 0, max: 4000, step: 100 })
    expect(formatField(vt, 500, key => key)).toBe('5')
    const rise = spec.modes.find(m => m.mode === 'PCV')!.fields.find(f => f.field === 'rise_ms')!
    expect(formatField(rise, 150, key => key)).toBe('0.15')
  })

  it('アラームの下限の 0 は「切」', () => {
    const low = spec.alarm_limits.find(field => field.field === 'vt_low_ml')!
    expect(formatField(low, 0, key => key)).toBe('切')
  })

  it('モードを変えると項目が入れ替わる(確定する前から)', () => {
    const { send } = _fakeSend()
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    model.select('mode')
    model.setValue('PSV')
    const fields = model.items().map(item => item.spec.field)
    expect(fields).toContain('ps_ccm')
    expect(fields).not.toContain('vt_ml')
  })

  it('NPPV は型で出し分ける(CPAP では IPAP・回数・吸気時間を出さない)', () => {
    const cpap = visibleFields(spec, 'NPPV', 'CPAP').map(field => field.field)
    expect(cpap).not.toContain('ipap_ccm')
    expect(cpap).not.toContain('nppv_rate_bpm')
    expect(cpap).not.toContain('nppv_ti_ms')
    expect(cpap).toContain('epap_ccm')
    const st = visibleFields(spec, 'NPPV', 'ST').map(field => field.field)
    expect(st).toContain('ipap_ccm')
    expect(st).toContain('nppv_rate_bpm')
  })

  it('NPPV と挿管のモードの間は切り替えの候補に出さない', () => {
    expect(modeOptions(spec, 'VCV')).not.toContain('NPPV')
    expect(modeOptions(spec, 'NPPV')).toEqual(['NPPV'])
  })
})

describe('選ぶ → 調整 → 確定', () => {
  it('確定するまで送らない。確定でまとめて 1 回送る', async () => {
    const { sent, send } = _fakeSend()
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    model.select('vt_ml')
    model.setValue(503)
    model.select('rate_bpm')
    model.bump(1)
    expect(sent).toEqual([])
    expect(model.pendingCount()).toBe(2)
    expect(model.items().find(item => item.spec.field === 'vt_ml')).toMatchObject({
      value: 500,
      pending: true
    })
    expect(await model.confirm()).toBe(true)
    expect(sent).toEqual([{ type: 'set_settings', vt_ml: 500, rate_bpm: 17 }])
    expect(model.pendingCount()).toBe(0)
  })

  it('範囲の外へは調整できない(端で止める)', () => {
    const { send } = _fakeSend()
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    model.select('fio2_pct')
    model.setValue(150)
    expect(model.selectedItem()?.value).toBe(100)
  })

  it('確定した値に戻したら未確定から外す', () => {
    const { send } = _fakeSend()
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    model.select('fio2_pct')
    model.bump(1)
    model.bump(-1)
    expect(model.pendingCount()).toBe(0)
    expect(model.command()).toBeNull()
  })

  it('コアがエラーで返したら理由を残し、設定は元のまま(調整を捨てる)', async () => {
    const { sent, send } = _fakeSend(
      '操作: 吸気時間 + 吸気ポーズ が、周期(60 ÷ 回数)の 80 % を越えます'
    )
    const model = new PanelModel(spec, send)
    const view = _view('vt-001')
    model.sync(view)
    model.select('ti_ms')
    model.setValue(4000)
    expect(await model.confirm()).toBe(false)
    expect(sent).toHaveLength(1)
    expect(model.error).toBe('吸気時間 + 吸気ポーズ が、周期(60 ÷ 回数)の 80 % を越えます')
    expect(model.pendingCount()).toBe(0)
    expect(model.items().find(item => item.spec.field === 'ti_ms')?.value).toBe(view.settings.ti_ms)
  })

  it('本物のコアに送ると、制約に当たる設定は弾かれ、設定は変わらない', async () => {
    const engine = new VentilatorEngine(scenarioJson('vt-001'), '1')
    const model = new PanelModel(spec, command => {
      try {
        engine.apply(command)
        return Promise.resolve()
      } catch (error) {
        return Promise.reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
    model.sync(engine.view())
    model.select('ti_ms')
    model.setValue(4000)
    expect(await model.confirm()).toBe(false)
    expect(model.error).toMatch(/80 %/)
    expect(engine.view().settings.ti_ms).toBe(1000)
    model.select('peep_ccm')
    model.setValue(800)
    expect(await model.confirm()).toBe(true)
    expect(engine.view().settings.peep_ccm).toBe(800)
    engine.free()
  })

  it('アラームの上下限は set_alarm_limits で送る', async () => {
    const { sent, send } = _fakeSend()
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    model.setSection('alarms')
    model.select('paw_high_ccm')
    model.setValue(4000)
    await model.confirm()
    expect(sent).toEqual([{ type: 'set_alarm_limits', paw_high_ccm: 4000 }])
  })

  it('ホールドは押している間だけ。押したのが弾かれたら離しても送らない', async () => {
    const ok = _fakeSend()
    const model = new PanelModel(spec, ok.send)
    await model.hold('insp_hold', true)
    await model.hold('insp_hold', false)
    expect(ok.sent).toEqual([
      { type: 'insp_hold', pressed: true },
      { type: 'insp_hold', pressed: false }
    ])
    const ng = _fakeSend('操作: NPPV ではホールドを使えません')
    const nppv = new PanelModel(spec, ng.send)
    await nppv.hold('exp_hold', true)
    await nppv.hold('exp_hold', false)
    expect(ng.sent).toHaveLength(1)
    expect(nppv.error).toBe('NPPV ではホールドを使えません')
  })

  it('区画は 設定・アラーム・操作。操作の区画には設定の項目が無く、確定で何も送らない', async () => {
    const { sent, send } = _fakeSend()
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    model.setSection('actions')
    expect(model.items()).toEqual([])
    expect(model.pendingCount()).toBe(0)
    expect(model.command()).toBeNull()
    expect(await model.confirm()).toBe(false)
    expect(sent).toEqual([])
  })

  it('スマホは区画ごとに確定する: ほかの区画の調整は残る', async () => {
    const { sent, send } = _fakeSend()
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    model.selectIn('settings', 'fio2_pct')
    model.setValue(60)
    model.selectIn('alarms', 'paw_high_ccm')
    expect(model.section).toBe('alarms')
    expect(model.pendingCount('settings')).toBe(1)
    model.setValue(4000)
    expect(model.pendingToConfirm()).toBe(1)
    expect(model.pendingTotal()).toBe(2)
    await model.confirm()
    expect(sent).toEqual([{ type: 'set_alarm_limits', paw_high_ccm: 4000 }])
    expect(model.pendingCount('settings')).toBe(1)
    expect(model.pendingTotal()).toBe(1)
    // 同じ項目をもう一度押すと選ぶのをやめる
    model.selectIn('settings', 'fio2_pct')
    model.selectIn('settings', 'fio2_pct')
    expect(model.selected).toBeNull()
  })

  it('PC の 1 つにまとめた区画: 「確定」で設定 → アラームの順に全部送り、件数は合計', async () => {
    const { sent, send } = _fakeSend()
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    model.setCombined(true)
    model.selectIn('settings', 'fio2_pct')
    model.setValue(60)
    model.selectIn('alarms', 'paw_high_ccm')
    model.setValue(4000)
    expect(model.pendingToConfirm()).toBe(2)
    expect(await model.confirm()).toBe(true)
    expect(sent).toEqual([
      { type: 'set_settings', fio2_pct: 60 },
      { type: 'set_alarm_limits', paw_high_ccm: 4000 }
    ])
    expect(model.pendingTotal()).toBe(0)
  })

  it('PC で設定が受け付けられなければ、そこで止めてアラームの調整は残す。取消は両方を捨てる', async () => {
    const { sent, send } = _fakeSend('操作: だめ')
    const model = new PanelModel(spec, send)
    model.sync(_view('vt-001'))
    model.setCombined(true)
    model.selectIn('settings', 'fio2_pct')
    model.setValue(60)
    model.selectIn('alarms', 'paw_high_ccm')
    model.setValue(4000)
    expect(await model.confirm()).toBe(false)
    expect(sent).toHaveLength(1)
    expect(model.error).toBe('だめ')
    expect(model.pendingCount('settings')).toBe(0)
    expect(model.pendingCount('alarms')).toBe(1)
    model.selectIn('settings', 'fio2_pct')
    model.setValue(70)
    model.cancel()
    expect(model.pendingTotal()).toBe(0)
  })

  it('確定を待つ間に区画を変えても、送った区画の調整を捨てる', async () => {
    let release: () => void = () => {}
    const sent: Command[] = []
    const model = new PanelModel(spec, command => {
      sent.push(command)
      return new Promise<void>(resolve => (release = resolve))
    })
    model.sync(_view('vt-001'))
    model.select('fio2_pct')
    model.setValue(60)
    model.setSection('alarms')
    model.select('paw_high_ccm')
    model.setValue(4000)
    model.setSection('settings')
    const done = model.confirm()
    model.setSection('alarms')
    release()
    await done
    expect(sent).toEqual([{ type: 'set_settings', fio2_pct: 60 }])
    expect(model.pendingCount('settings')).toBe(0)
    expect(model.pendingCount('alarms')).toBe(1)
  })
})
