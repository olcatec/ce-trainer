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

describe('アラームの上下限を絵に重ねる', () => {
  const _LIMITS = {
    paw_high_ccm: 4000,
    paw_low_ccm: 800,
    mv_high_mlpm: 12000,
    mv_low_mlpm: 4000,
    vt_high_ml: 700,
    vt_low_ml: 300,
    rate_high_bpm: 30
  }
  const _ALARM_FIELDS = Object.keys(_LIMITS)

  it('札の項目に上下限が無ければ、上下限は赤い飾りだけ(札は置かない)', () => {
    const d = settingsDiagram({
      mode: 'VCV',
      values: { vt_ml: 450 },
      fields: _fields('VCV', 'ST'),
      limits: _LIMITS
    })
    expect(d.hasLimits).toBe(true)
    const limits = d.marks.filter(m => m.tone === 'limit')
    expect(limits.map(m => m.field).sort()).toEqual(
      ['paw_high_ccm', 'paw_low_ccm', 'rate_high_bpm', 'vt_high_ml', 'vt_low_ml'].sort()
    )
    for (const field of _ALARM_FIELDS) {
      expect(d.anchors.some(a => a.field === field)).toBe(false)
    }
    // 気道内圧の上限は実線・圧の軸に入る
    const high = limits.find(m => m.field === 'paw_high_ccm')
    expect(high?.kind === 'level' && high.solid && high.v === 40).toBe(true)
    expect(d.pressureMax).toBeGreaterThanOrEqual(40)
    // 呼吸回数の上限: 吸気の始まりから 60 / 30 = 2 秒
    const rate = limits.find(m => m.field === 'rate_high_bpm')
    expect(rate?.kind === 'span' && rate.t1 - rate.t0).toBeCloseTo(2)
  })

  it('1 回換気量の上下限は、吸気の面を 上下限 ÷ 1 回換気量 倍した輪郭', () => {
    const d = settingsDiagram({
      mode: 'VCV',
      values: { vt_ml: 500, flow_shape: 'square' },
      fields: _fields('VCV', 'ST'),
      limits: _LIMITS
    })
    const area = d.marks.find(m => m.field === 'vt_ml')
    const low = d.marks.find(m => m.field === 'vt_low_ml')
    const high = d.marks.find(m => m.field === 'vt_high_ml')
    const peak = (m: typeof area) =>
      m && (m.kind === 'area' || m.kind === 'outline') ? Math.max(...m.points.map(p => p.v)) : 0
    expect(peak(low) / peak(area)).toBeCloseTo(300 / 500)
    expect(peak(high) / peak(area)).toBeCloseTo(700 / 500)
  })

  it('下限の 0(切)は描かない', () => {
    const d = settingsDiagram({
      mode: 'VCV',
      values: {},
      fields: _fields('VCV', 'ST'),
      limits: { ..._LIMITS, paw_low_ccm: 0 }
    })
    expect(d.marks.some(m => m.field === 'paw_low_ccm')).toBe(false)
  })

  for (const [mode, nppvType] of _CASES) {
    it(`アラームの区画の絵 ${mode} ${mode === 'NPPV' ? nppvType : ''}: 上下限の札は 1 度だけ・分時換気量は横・設定の飾りは描かない`, () => {
      const settings = _fields(mode, nppvType)
      const values = { mode, nppv_type: nppvType }
      const d = settingsDiagram({ mode, values, fields: _ALARM_FIELDS, limits: _LIMITS })
      const placed = [...d.anchors.map(a => a.field), ...d.aside]
      expect(placed.sort()).toEqual([..._ALARM_FIELDS].sort())
      expect(d.aside.sort()).toEqual(['mv_high_mlpm', 'mv_low_mlpm'])
      expect(d.marks.some(m => m.tone !== 'limit' && settings.includes(m.field))).toBe(false)
      for (const rail of ['top', 'middle', 'bottom'] as const) {
        expect(d.anchors.filter(a => a.rail === rail).length, rail).toBeLessThanOrEqual(5)
      }
    })
  }
})
