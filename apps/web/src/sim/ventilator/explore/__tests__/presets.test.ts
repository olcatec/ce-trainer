import { beforeAll, describe, expect, it } from 'vitest'
import { loadVentilatorCore, scenarioJson } from '@/sim/ventilator/__tests__/coreFixture'
import { INITIAL_SETTINGS, lungScenario } from '../breath'
import { observeBreath } from './runFixture'
import { isEdited, LUNG_PRESETS, selectLung, STANDARD } from '../presets'
import { waveAxes } from '../wavePlot'

beforeAll(loadVentilatorCore)

describe('肺の状態を選ぶ', () => {
  it('圧上限での吸気の打ち切りと手動調整で大きくなる波形を反映する', () => {
    const simulate = (resistance: number) =>
      observeBreath(
        lungScenario(
          { kind: 'test', compliance: 10, resistance },
          { ...INITIAL_SETTINGS, mode: 'VCV' }
        )
      )
    const limited = simulate(50)
    expect(limited.limited).toBe(true)
    expect(limited.inspirationMs).toBeLessThan(1000)
    expect(waveAxes(limited)[0]?.max).toBeGreaterThanOrEqual(limited.peakCcm / 100)
    const fast = simulate(5)
    const flow = waveAxes(fast)[1]!
    expect(flow.min).toBeLessThanOrEqual(-280)
    expect(flow.max).toBe(-flow.min)
  })

  it('標準の値を変更してもプリセットは変わらず、選び直すと値が戻る', () => {
    const selected = selectLung(STANDARD)
    if (selected.lung.kind !== 'test') throw new Error('test lung expected')
    selected.lung.resistance = 35
    expect(isEdited(selected)).toBe(true)
    const initial = selectLung(STANDARD)
    expect(isEdited(initial)).toBe(false)
    expect(initial.lung).toMatchObject({ compliance: 50, resistance: 10 })
    expect(new Set(LUNG_PRESETS.map(p => p.id)).size).toBe(LUNG_PRESETS.length)
  })

  for (const preset of LUNG_PRESETS) {
    const lung = preset.lung
    if (lung.kind === 'clinical') {
      it(preset.id + ' の肺・胸壁・気道が元の架空症例と一致する', () => {
        const original = JSON.parse(scenarioJson(lung.source))
        const data = JSON.parse(lungScenario(lung, INITIAL_SETTINGS))
        // レントゲンの陰影は換気モデルの比較に含めない。
        const mechanics = { ...original.lung }
        delete mechanics.opacity
        expect(data.lung).toEqual(mechanics)
        expect(data.airway).toEqual(original.airway)
        expect(data.chest_wall).toEqual(original.chest_wall)
        expect(data).not.toHaveProperty('effort')
        expect(data).not.toHaveProperty('incident')
        const edited = selectLung(preset)
        if (edited.lung.kind !== 'clinical') throw new Error('clinical lung expected')
        edited.lung.rin++
        expect(isEdited(edited)).toBe(true)
        expect(isEdited(selectLung(preset))).toBe(false)
      })
    }

    for (const mode of ['PCV', 'VCV'] as const) {
      it(preset.id + ' / ' + mode + ' で換気条件を保ち、履歴に完全な呼吸が残る', () => {
        const scenario = lungScenario(lung, { ...INITIAL_SETTINGS, mode })
        const settings = JSON.parse(scenario).machine.settings
        expect(settings).toEqual({
          mode,
          vt_ml: 400,
          peep_ccm: 500,
          rate_bpm: 12,
          pinsp_ccm: 1000,
          ti_ms: 1000
        })
        const result = observeBreath(scenario)
        expect((result.samples.length * result.intervalMs) / result.stride).toBe(5000)
        expect(result.samples.every(Number.isFinite)).toBe(true)
        expect(result.vteMl).toBeGreaterThan(0)
        expect(result.peakCcm).toBeGreaterThan(500)
        if (preset.id === 'standard') expect(result.vteMl).toBe(mode === 'PCV' ? 426 : 394)
        if (preset.id === 'stiff') {
          expect(result.vteMl).toBe(mode === 'PCV' ? 245 : 394)
          expect(Math.round(result.peakCcm / 100)).toBe(mode === 'PCV' ? 15 : 25)
        }
      })
    }
  }
})
