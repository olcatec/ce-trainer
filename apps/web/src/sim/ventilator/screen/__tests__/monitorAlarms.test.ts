import { beforeAll, describe, expect, it } from 'vitest'
import { settingsSpec, VentilatorEngine } from '../../engine'
import { loadVentilatorCore, scenarioJson } from '../../__tests__/coreFixture'
import type { Command, SettingsSpec, View } from '../../types'
import { alarmBars } from '../alarmBars'
import { alarmGroupOf, MonitorAlarmModel, splitAlarmSpec } from '../monitorAlarms'
import { PanelModel } from '../panelModel'

let spec: SettingsSpec
let view: View

beforeAll(() => {
  loadVentilatorCore()
  spec = settingsSpec()
  const engine = new VentilatorEngine(scenarioJson('vt-001'), '1')
  engine.step(20_000)
  view = engine.view()
  engine.free()
})

describe('モニタの上下限の窓(SpO2・EtCO2 は呼吸器の操作パネルに出さない)', () => {
  it('コアの上下限を、呼吸器の分とモニタの分に分ける(漏れも重なりもない)', () => {
    const { ventilator, monitor } = splitAlarmSpec(spec)
    const groups = (s: SettingsSpec) => [...new Set(s.alarm_limits.map(f => alarmGroupOf(f.field)))]
    expect(groups(ventilator)).toEqual(['paw', 'mv', 'vt', 'rate'])
    expect(groups(monitor).sort()).toEqual(['abp', 'etco2', 'hr', 'spo2'])
    expect(ventilator.alarm_limits.length + monitor.alarm_limits.length).toBe(
      spec.alarm_limits.length
    )
    // 呼吸器の操作パネルのバーは 4 本
    const panel = new PanelModel(ventilator, () => Promise.resolve())
    panel.sync(view)
    panel.setSection('alarms')
    expect(alarmBars(panel.items(), view).map(bar => bar.key)).toEqual(['paw', 'mv', 'vt', 'rate'])
  })

  it('開いた種類の項目だけを出し、閉じる・ほかの種類に替えると調整を捨てる', () => {
    const model = new MonitorAlarmModel(spec, () => Promise.resolve())
    model.sync(view)
    expect(model.open).toBe(false)
    expect(model.items()).toEqual([])
    model.openGroup('etco2')
    expect(model.items().map(item => item.spec.field)).toEqual([
      'etco2_high_dmmhg',
      'etco2_low_dmmhg'
    ])
    model.select('etco2_high_dmmhg')
    model.bump(1)
    expect(model.pendingCount()).toBe(1)
    model.openGroup('spo2')
    expect(model.pendingCount()).toBe(0)
    expect(model.items().map(item => item.spec.field)).toEqual(['spo2_low_permil'])
    model.close()
    expect(model.open).toBe(false)
    expect(model.items()).toEqual([])
  })

  it('確定は set_alarm_limits でその種類の項目だけを送る', async () => {
    const sent: Command[] = []
    const model = new MonitorAlarmModel(spec, command => {
      sent.push(command)
      return Promise.resolve()
    })
    model.sync(view)
    model.openGroup('spo2')
    model.select('spo2_low_permil')
    model.setValue(920)
    expect(await model.confirm()).toBe(true)
    expect(sent).toEqual([{ type: 'set_alarm_limits', spo2_low_permil: 920 }])
    // 確定しても窓は開いたまま
    expect(model.group).toBe('spo2')
  })
})
