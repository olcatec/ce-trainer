import { beforeAll, describe, expect, it } from 'vitest'
import { loadVentilatorCore } from '@/sim/ventilator/__tests__/coreFixture'
import { VentilatorEngine } from '@/sim/ventilator/engine'
import { INITIAL_SETTINGS, lungScenario } from '../breath'
import { LUNG_PRESETS, STANDARD } from '../presets'
import { observeBreath, runFixture } from './runFixture'

beforeAll(loadVentilatorCore)

describe('自由学習の気道内圧上限', () => {
  it.each([
    { name: 'PCV の吸気圧 22', change: { pinsp_ccm: 2200 }, limited: false },
    { name: 'VCV の設定量 800', change: { mode: 'VCV', vt_ml: 800 }, limited: false },
    { name: '圧上限で打ち切る PCV', change: { pinsp_ccm: 5000 }, limited: true },
    { name: 'PEEP の最大値', change: { peep_ccm: 4000 }, limited: true }
  ])('$name で運転中の変更と肺を選び直した後の結果が一致する', ({ change, limited }) => {
    const { history, apply, advance, run } = runFixture(
      lungScenario(STANDARD.lung, INITIAL_SETTINGS)
    )
    try {
      apply({ type: 'set_settings', ...change })
      advance(35000)
      const restarted = observeBreath(lungScenario(STANDARD.lung, history.settings))
      expect(restarted.vteMl).toBe(history.view.last_breath?.vte_ml)
      expect(restarted.peakCcm).toBe(history.view.last_breath?.peak_ccm)
      expect(history.limited).toBe(limited)
      expect(restarted.limited).toBe(limited)
      if (change.pinsp_ccm === 2200) expect(restarted.vteMl).toBe(938)
    } finally {
      run.free()
    }
  })

  it.each(LUNG_PRESETS)('$id の準備運転後も共通の上限を使う', ({ lung }) => {
    const engine = new VentilatorEngine(lungScenario(lung, INITIAL_SETTINGS), '1')
    try {
      expect(engine.view().alarm_limits.paw_high_ccm).toBe(5000)
    } finally {
      engine.free()
    }
  })
})
