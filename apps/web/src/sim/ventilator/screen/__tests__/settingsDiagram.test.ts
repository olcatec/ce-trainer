import { beforeAll, describe, expect, it } from 'vitest'
import { settingsSpec } from '../../engine'
import { loadVentilatorCore } from '../../__tests__/coreFixture'
import type { SettingsSpec, VentMode } from '../../types'
import { visibleFields } from '../panelFields'
import { settingsDiagram, type DiagramMark } from '../settingsDiagram'

let spec: SettingsSpec

beforeAll(() => {
  loadVentilatorCore()
  spec = settingsSpec()
})

function _fields(mode: VentMode, nppvType: string): string[] {
  return ['mode', ...visibleFields(spec, mode, nppvType).map(f => f.field)]
}

const _CASES: Array<[VentMode, string]> = [
  ['VCV', 'ST'],
  ['PCV', 'ST'],
  ['PSV', 'ST'],
  ['SIMV_VC', 'ST'],
  ['SIMV_PC', 'ST'],
  ['APRV', 'ST'],
  ['NPPV', 'ST'],
  ['NPPV', 'S'],
  ['NPPV', 'CPAP']
]

describe('設定の絵', () => {
  for (const [mode, nppvType] of _CASES) {
    it(`${mode} ${mode === 'NPPV' ? nppvType : ''}: どの項目も絵の札か横の札に 1 度だけ出て、曲線は時間の順`, () => {
      const fields = _fields(mode, nppvType)
      const d = settingsDiagram({ mode, values: { mode, nppv_type: nppvType }, fields })
      const placed = [...d.anchors.map(a => a.field), ...d.aside]
      expect(placed.sort()).toEqual([...fields].sort())
      // スマホの 1 段に並ぶ札は 5 つまで
      for (const rail of ['top', 'middle', 'bottom'] as const) {
        expect(d.anchors.filter(a => a.rail === rail).length, rail).toBeLessThanOrEqual(5)
      }
      for (const curve of [d.pressure, d.flow]) {
        expect(curve.length).toBeGreaterThan(10)
        for (let i = 1; i < curve.length; i++) {
          expect(Number.isFinite(curve[i]!.v)).toBe(true)
          expect(curve[i]!.t).toBeGreaterThanOrEqual(curve[i - 1]!.t - 1e-9)
        }
        expect(curve[curve.length - 1]!.t).toBeLessThanOrEqual(d.duration + 1e-9)
      }
      for (const p of d.pressure) expect(p.v).toBeLessThanOrEqual(d.pressureMax)
      for (const f of d.flow) expect(Math.abs(f.v)).toBeLessThanOrEqual(d.flowMax)
    })
  }

  it('値を変えると形が変わる(吸気時間を延ばすと幅が延び、PEEP を上げると基線が上がる)', () => {
    const fields = _fields('PCV', 'ST')
    const span = (marks: DiagramMark[]) => {
      const m = marks.find(x => x.field === 'ti_ms')
      return m && m.kind === 'span' ? m.t1 - m.t0 : 0
    }
    const short = settingsDiagram({ mode: 'PCV', values: { ti_ms: 800 }, fields })
    const long = settingsDiagram({ mode: 'PCV', values: { ti_ms: 1500 }, fields })
    expect(span(long.marks)).toBeCloseTo(1.5)
    expect(span(short.marks)).toBeCloseTo(0.8)
    const low = settingsDiagram({ mode: 'PCV', values: { peep_ccm: 500 }, fields })
    const high = settingsDiagram({ mode: 'PCV', values: { peep_ccm: 1000 }, fields })
    expect(high.pressure[0]!.v - low.pressure[0]!.v).toBeCloseTo(5)
  })

  it('1 回換気量は流量の面、トリガーは吸気の始まりに置く', () => {
    const d = settingsDiagram({ mode: 'VCV', values: {}, fields: _fields('VCV', 'ST') })
    expect(d.marks.find(m => m.field === 'vt_ml')?.kind).toBe('area')
    const trigger = d.anchors.find(a => a.field === 'flow_trigger_mlpm')!
    const ti = d.marks.find(m => m.field === 'ti_ms')
    expect(ti?.kind === 'span' && Math.abs(trigger.t - ti.t0) < 0.1).toBe(true)
  })
})
