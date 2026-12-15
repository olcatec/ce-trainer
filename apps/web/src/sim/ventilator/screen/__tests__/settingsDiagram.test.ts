import { beforeAll, describe, expect, it } from 'vitest'
import { settingsSpec } from '../../engine'
import { loadVentilatorCore } from '../../__tests__/coreFixture'
import type { SettingsSpec, VentMode } from '../../types'
import { visibleFields } from '../panelFields'
import {
  diagramParts,
  isAsideField,
  partFields,
  settingsDiagram,
  type DiagramMark
} from '../settingsDiagram'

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
  ['PRVC', 'ST'],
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
      // 上・間・下の段は左の列の右に 3 つまで、左の列(圧の高さ)は 3 つまで
      // (SIMV・NPPV の S/T は設定の区画で 2 つに分けるので、分けた絵のテストで見る)
      const rails =
        diagramParts(mode, nppvType).length === 1
          ? (['top', 'middle', 'bottom', 'left'] as const)
          : []
      for (const rail of rails) {
        expect(d.anchors.filter(a => a.rail === rail).length, rail).toBeLessThanOrEqual(3)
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

describe('強制換気と自発呼吸に分けた絵', () => {
  it('分けるのは SIMV と NPPV の S/T だけ', () => {
    expect(diagramParts('SIMV_VC', 'ST')).toEqual(['mandatory', 'spontaneous'])
    expect(diagramParts('SIMV_PC', 'ST')).toEqual(['mandatory', 'spontaneous'])
    expect(diagramParts('NPPV', 'ST')).toEqual(['mandatory', 'spontaneous'])
    for (const [mode, type] of [
      ['VCV', 'ST'],
      ['PCV', 'ST'],
      ['PRVC', 'ST'],
      ['PSV', 'ST'],
      ['APRV', 'ST'],
      ['NPPV', 'S'],
      ['NPPV', 'CPAP']
    ] as const) {
      expect(diagramParts(mode, type), `${mode} ${type}`).toEqual(['all'])
    }
  })

  for (const [mode, nppvType] of [
    ['SIMV_VC', 'ST'],
    ['SIMV_PC', 'ST'],
    ['NPPV', 'ST']
  ] as const) {
    it(`${mode}: どの項目も 2 つの区画のどちらかに 1 度だけ・1 区画の 1 段は札 3 つまで`, () => {
      const fields = _fields(mode, nppvType)
      const values = { mode, nppv_type: nppvType }
      const placed: string[] = []
      diagramParts(mode, nppvType).forEach((part, i) => {
        const own = partFields(mode, part, fields).filter(f => i === 0 || !isAsideField(f))
        const d = settingsDiagram({ mode, values, fields: own, part })
        placed.push(...d.anchors.map(a => a.field), ...d.aside)
        // 分けた絵の 1 区画は、左の列の右に 1 段 2 つまで
        for (const rail of ['top', 'middle', 'bottom'] as const) {
          expect(
            d.anchors.filter(a => a.rail === rail).length,
            `${part} ${rail}`
          ).toBeLessThanOrEqual(2)
        }
      })
      expect(placed.sort()).toEqual([...fields].sort())
    })
  }

  it('SIMV-VC: 強制換気の区画は量規定の形(1 回換気量の面)、自発呼吸の区画は PS の形', () => {
    const fields = _fields('SIMV_VC', 'ST')
    const values = { mode: 'SIMV_VC', ps_ccm: 800, peep_ccm: 500 }
    const m = settingsDiagram({
      mode: 'SIMV_VC',
      values,
      fields: partFields('SIMV_VC', 'mandatory', fields),
      part: 'mandatory'
    })
    const s = settingsDiagram({
      mode: 'SIMV_VC',
      values,
      fields: partFields('SIMV_VC', 'spontaneous', fields),
      part: 'spontaneous'
    })
    expect(m.marks.some(x => x.field === 'vt_ml' && x.kind === 'area')).toBe(true)
    expect(s.marks.some(x => x.field === 'ps_ccm')).toBe(true)
    expect(Math.max(...s.pressure.map(p => p.v))).toBeCloseTo(13)
  })
})

describe('波形の左の列', () => {
  it('NPPV: IPAP と EPAP は左の列に、高い方(IPAP)が上', () => {
    const d = settingsDiagram({
      mode: 'NPPV',
      values: { nppv_type: 'S', ipap_ccm: 1400, epap_ccm: 600 },
      fields: _fields('NPPV', 'S')
    })
    const ipap = d.anchors.find(a => a.field === 'ipap_ccm')!
    const epap = d.anchors.find(a => a.field === 'epap_ccm')!
    expect(ipap.rail).toBe('left')
    expect(epap.rail).toBe('left')
    expect(ipap.v).toBeGreaterThan(epap.v)
    // 高さの破線は左端から
    const level = d.marks.find(m => m.field === 'ipap_ccm')
    expect(level?.kind === 'level' && level.t0).toBe(0)
  })
})

describe('PRVC と ATC の絵', () => {
  it('PRVC: 圧規定の形で、目標の 1 回換気量を流量の面に置く', () => {
    const d = settingsDiagram({
      mode: 'PRVC',
      values: { vt_ml: 450 },
      fields: _fields('PRVC', 'ST')
    })
    expect(d.marks.some(m => m.field === 'vt_ml' && m.kind === 'area')).toBe(true)
    expect(d.anchors.find(a => a.field === 'vt_ml')?.rail).toBe('bottom')
    expect(d.marks.some(m => m.field === 'pinsp_ccm')).toBe(false)
  })

  it('ATC は PSV だけの項目で、絵の横に並べる', () => {
    const psv = settingsDiagram({ mode: 'PSV', values: {}, fields: _fields('PSV', 'ST') })
    expect(psv.aside).toContain('atc_pct')
    expect(_fields('SIMV_VC', 'ST')).not.toContain('atc_pct')
  })
})
