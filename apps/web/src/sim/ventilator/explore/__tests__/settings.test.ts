import { beforeAll, describe, expect, it } from 'vitest'
import { loadVentilatorCore } from '@/sim/ventilator/__tests__/coreFixture'
import { settingsSpec } from '@/sim/ventilator/engine'
import { PanelModel } from '@/sim/ventilator/screen/panelModel'
import { INITIAL_SETTINGS, lungScenario, type ExploreSettings } from '../breath'
import { observeBreath, runFixture } from './runFixture'
import { LUNG_PRESETS, STANDARD } from '../presets'

beforeAll(loadVentilatorCore)

function _simulate(values: Partial<ExploreSettings> = {}) {
  return observeBreath(lungScenario(STANDARD.lung, { ...INITIAL_SETTINGS, ...values }))
}

describe('人工呼吸器マスターと同じ設定パネルで連続運転する', () => {
  it('病態の例に吸気努力を加えると、PSV の圧支持が波形と呼気量に反映される', () => {
    const base = LUNG_PRESETS.find(p => p.id === 'severe-ards')!.lung
    if (base.kind !== 'clinical') throw new Error('clinical lung expected')
    const simulate = (ps: number) =>
      observeBreath(
        lungScenario({ ...base, effort: true }, { ...INITIAL_SETTINGS, mode: 'PSV', ps_ccm: ps })
      )
    const low = simulate(500)
    const high = simulate(1200)
    expect(low.backup).toBe(false)
    expect(high.backup).toBe(false)
    expect(high.peakCcm).toBeGreaterThan(low.peakCcm)
    expect(high.vteMl).not.toBe(low.vteMl)
  })

  it('未確定・取消・確定・組み合わせエラーを区別し、肺の変更でも確定済みの設定を保つ', async () => {
    const { history, apply, advance, run } = runFixture(
      lungScenario(STANDARD.lung, INITIAL_SETTINGS)
    )
    const panel = new PanelModel(settingsSpec(), command => {
      if (command.type !== 'set_settings') throw new Error('unexpected command')
      apply(command)
      panel.sync({ settings: history.settings, alarm_limits: {} })
      return Promise.resolve()
    })
    panel.sync({ settings: history.settings, alarm_limits: {} })
    panel.select('pinsp_ccm')
    panel.setValue(1400)
    expect(history.view.last_breath?.vte_ml).toBe(426)
    panel.cancel()
    expect(panel.pendingCount()).toBe(0)
    panel.select('pinsp_ccm')
    panel.setValue(1400)
    await expect(panel.confirm()).resolves.toBe(true)
    expect(history.view.last_breath?.vte_ml).toBe(426)
    advance(11000)
    expect(history.view.last_breath?.vte_ml).toBe(597)
    const changed = observeBreath(lungScenario(LUNG_PRESETS[1]!.lung, history.settings))
    expect(changed.settings.pinsp_ccm).toBe(1400)
    expect(changed.vteMl).toBeLessThan(history.view.last_breath!.vte_ml)
    panel.select('rate_bpm')
    panel.setValue(60)
    await expect(panel.confirm()).resolves.toBe(false)
    expect(panel.error).toBeTruthy()
    run.free()
    expect(history.settings.rate_bpm).toBe(12)
    expect(history.view.last_breath?.vte_ml).toBe(597)
  })

  it('PEEP だけを変えると基準の肺容積が変わり、同じ圧差での換気量と区別できる', () => {
    const a = _simulate()
    const b = _simulate({ peep_ccm: 1000 })
    expect(a.vteMl).toBe(b.vteMl)
    expect(b.lungMl[0]! - a.lungMl[0]!).toBeCloseTo(250, -1)
    expect(b.peakCcm).toBeGreaterThan(a.peakCcm)
  })

  it('VCV では設定した量と実測値を分け、流量の形・吸気時間・ポーズで波形を変える', () => {
    const a = _simulate({ mode: 'VCV', vt_ml: 300 })
    const b = _simulate({
      mode: 'VCV',
      vt_ml: 500,
      flow_shape: 'decelerating',
      ti_ms: 1300,
      pause_ms: 200
    })
    expect(b.vteMl).toBeGreaterThan(a.vteMl)
    expect(b.inspirationMs).toBe(1500)
    expect(b.samples[20 * b.stride + 1]).not.toBe(a.samples[20 * a.stride + 1])
  })

  it.each([4, 12, 17, 24, 60])('毎分 %i 回で時刻、肺容積、波形の長さが一致する', rate => {
    const b = _simulate({ rate_bpm: rate, ti_ms: 500 })
    expect(b.durationMs).toBe(Math.round(60000 / rate))
    expect(Math.abs(b.durationMs - b.intervalMs * b.lungMl.length)).toBeLessThan(b.intervalMs)
    expect(b.samples.length / b.stride).toBe(b.lungMl.length)
    expect(b.actual.all).toBeTruthy()
    expect(b.minuteMlpm).toBeGreaterThan(0)
  })

  it.each(['PCV', 'VCV', 'PRVC', 'SIMV_VC', 'SIMV_PC', 'PSV', 'APRV'] as const)(
    '%s で有効な呼吸を取り出せる',
    mode => {
      const b = _simulate({ mode })
      expect(b.backup).toBe(mode === 'PSV')
      expect(b.samples.every(Number.isFinite)).toBe(true)
      expect(b.lungMl.length).toBeGreaterThan(0)
      expect(b.lungMl.every(Number.isFinite)).toBe(true)
      expect(b.settings.mode).toBe(mode)
    }
  )
})
