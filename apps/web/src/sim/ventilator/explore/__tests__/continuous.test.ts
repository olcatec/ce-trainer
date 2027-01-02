import { beforeAll, describe, expect, it } from 'vitest'
import { loadVentilatorCore } from '@/sim/ventilator/__tests__/coreFixture'
import { VentilatorEngine } from '@/sim/ventilator/engine'
import { INITIAL_SETTINGS, lungScenario } from '../breath'
import { LUNG_PRESETS, STANDARD } from '../presets'
import { runFixture } from './runFixture'

beforeAll(loadVentilatorCore)

const _scenario = lungScenario(STANDARD.lung, INITIAL_SETTINGS)

describe('リアルタイム運転', () => {
  it('変更した時刻を保ち、変更をまたぐ呼吸と変更後の 1 呼吸、分時換気量を区別する', () => {
    const { history, apply, advance, run } = runFixture(_scenario)
    try {
      const before = history.view.trend!.minute_volume_mlpm
      advance(750)
      const diagram = history.actual.all?.id
      const volume = history.lungMl.slice()
      apply({ type: 'set_settings', pinsp_ccm: 1400 })
      expect(history.changedAt).toBe(history.startTick + 750)
      expect(history.lungMl).toEqual(volume)
      expect(history.settings.pinsp_ccm).toBe(1400)
      advance(5000)
      expect(history.updating).toBe(true)
      expect(history.view.last_breath?.vte_ml).toBe(426)
      expect(history.window(12).changeAgeMs).toBe(5000)
      advance(5000)
      expect(history.updating).toBe(false)
      expect(history.view.last_breath?.vte_ml).toBe(597)
      expect(history.actual.all?.id).not.toBe(diagram)
      const during = history.view.trend!.minute_volume_mlpm
      expect(during).toBeGreaterThan(before)
      advance(30000)
      expect(history.view.trend!.minute_volume_mlpm).toBeGreaterThan(during)
      expect(history.tick).toBe(history.startTick + 40750)
      expect(history.window(12).lungMl.length).toBe(1200)
      expect(history.window(24).lungMl.length).toBe(2400)
      expect(history.samples.length).toBe(2400 * history.stride)
    } finally {
      run.free()
    }
  })

  it('停止中の操作で時刻と波形は変わらず、再開時に停止時間を足さない', () => {
    const { history, apply, advance, run } = runFixture(_scenario)
    try {
      advance(339)
      run.receive({ type: 'speed', speed: 0 })
      const previous = history.samples.slice()
      advance(120000, 1000)
      apply({ type: 'set_settings', rate_bpm: 20 })
      expect(history.tick).toBe(history.startTick + 339)
      expect(history.samples).toEqual(previous)
      run.receive({ type: 'speed', speed: 1 })
      advance(1032, 32)
      expect(history.tick).toBe(history.startTick + 1371)
      expect(history.settings.rate_bpm).toBe(20)
      expect(history.samples.at(-history.stride)).not.toBe(previous.at(-history.stride))
    } finally {
      run.free()
    }
  })

  it('自発呼吸と設定変更を含む 1 分間を、同じ時刻に操作したコアの全標本と照合する', () => {
    const lung = LUNG_PRESETS.find(p => p.id === 'severe-ards')!.lung
    if (lung.kind !== 'clinical') throw new Error('clinical lung expected')
    const scenario = lungScenario({ ...lung, effort: true }, { ...INITIAL_SETTINGS, mode: 'PSV' })
    const { history, apply, advance, run } = runFixture(scenario)
    const direct = new VentilatorEngine(scenario, '1')
    try {
      direct.step(history.startTick)
      direct.startLungTrace()
      advance(7113, 33)
      direct.step(7113)
      const command = { type: 'set_settings', ps_ccm: 1200 } as const
      apply(command)
      direct.apply(command)
      advance(52887, 31)
      const samples = direct.step(52887).samples
      const lungMl = direct.takeLungTraceMl()
      expect(history.tick).toBe(direct.tick())
      expect(history.view.last_breath).toEqual(direct.view().last_breath)
      expect(history.samples).toEqual(samples.slice(-history.samples.length))
      expect(history.lungMl).toEqual(lungMl.slice(-history.lungMl.length))
      expect(history.view.backup).toBe(false)
    } finally {
      direct.free()
      run.free()
    }
  })
})
