import { beforeAll, describe, expect, it } from 'vitest'
import { VentilatorEngine } from '../engine'
import {
  formatRemaining,
  gasItems,
  labelVisible,
  pfRatio,
  rangeFlag,
  settingParts,
  signedMinutes,
  sortByTime,
  trendXs
} from '../exam'
import type { BloodGasRecord } from '../types'
import { loadVentilatorCore, scenarioJson } from './coreFixture'

beforeAll(loadVentilatorCore)

function _gas(overrides: Partial<BloodGasRecord> = {}): BloodGasRecord {
  return {
    at_min: -20,
    tick: null,
    source: 'history',
    ph_milli: 7400,
    paco2_dmmhg: 400,
    pao2_dmmhg: 900,
    hco3_dmmol: 240,
    be_dmmol: 0,
    sao2_permil: 975,
    fio2_pct: 21,
    pf_ratio: pfRatio(900, 21),
    settings: {
      mode: null,
      vt_ml: null,
      pinsp_ccm: null,
      ps_ccm: null,
      rate_bpm: null,
      peep_ccm: null
    },
    ...overrides
  }
}

describe('時刻の表し方', () => {
  it('症例の前は −(U+2212)、プレイ中は 0 からの +', () => {
    expect(signedMinutes({ at_min: -20, source: 'history' })).toBe('−20')
    expect(signedMinutes({ at_min: 3, source: 'play' })).toBe('+3')
    expect(signedMinutes({ at_min: 0, source: 'play' })).toBe('+0')
    expect(signedMinutes({ at_min: -10080, source: 'history' })).toBe('−10080')
  })

  it('残り時間は秒を切り上げて m:ss', () => {
    expect(formatRemaining(120_000)).toBe('2:00')
    expect(formatRemaining(104_001)).toBe('1:45')
    expect(formatRemaining(500)).toBe('0:01')
    expect(formatRemaining(-10)).toBe('0:00')
  })
})

describe('正常範囲の判定', () => {
  it('境目は正常、外れれば高・低', () => {
    expect(rangeFlag(7.35, { min: 7.35, max: 7.45 })).toBeNull()
    expect(rangeFlag(7.45, { min: 7.35, max: 7.45 })).toBeNull()
    expect(rangeFlag(7.34, { min: 7.35, max: 7.45 })).toBe('low')
    expect(rangeFlag(7.46, { min: 7.35, max: 7.45 })).toBe('high')
    expect(rangeFlag(1000, { min: 95 })).toBeNull()
  })

  it('正常な結果には印が無く、呼吸性アシドーシスでは pH 低・PaCO2 高・HCO3 高', () => {
    expect(gasItems(_gas()).every(item => item.flag === null)).toBe(true)
    const items = gasItems(
      _gas({ ph_milli: 7245, paco2_dmmhg: 816, hco3_dmmol: 342, be_dmmol: 60, sao2_permil: 907 })
    )
    const flag = (id: string) => items.find(item => item.id === id)?.flag
    expect(flag('ph')).toBe('low')
    expect(flag('paco2')).toBe('high')
    expect(flag('hco3')).toBe('high')
    expect(flag('be')).toBe('high')
    expect(flag('sao2')).toBe('low')
    expect(flag('pao2')).toBeNull()
  })

  it('表の順と桁(pH は 3 桁・BE の負はマイナス記号)', () => {
    const items = gasItems(_gas({ be_dmmol: -35 }))
    expect(items.map(item => item.id)).toEqual(['ph', 'paco2', 'pao2', 'hco3', 'be', 'sao2', 'pf'])
    expect(items[0]?.text).toBe('7.400')
    expect(items[4]?.text).toBe('−3.5')
    expect(items[4]?.flag).toBe('low')
  })
})

describe('P/F 比', () => {
  it('PaO2 ÷ 酸素濃度。300 未満を低とする', () => {
    expect(pfRatio(600, 40)).toBe(150)
    expect(pfRatio(900, 21)).toBe(429)
    expect(pfRatio(900, 0)).toBe(9000)
    const pf = (pao2: number, fio2: number) =>
      gasItems(_gas({ pao2_dmmhg: pao2, fio2_pct: fio2, pf_ratio: pfRatio(pao2, fio2) })).find(
        item => item.id === 'pf'
      )
    expect(pf(1200, 40)?.flag).toBeNull()
    expect(pf(1196, 40)?.flag).toBe('low')
  })

  it('コアの記録の pf_ratio と同じ値(前の結果もプレイ中の結果も)', () => {
    const engine = new VentilatorEngine(scenarioJson('vt-005'), '3')
    engine.step(5_000)
    engine.apply({ type: 'draw_abg' })
    expect(engine.view().abg_done_tick).toBe(5_000 + 120_000)
    engine.step(121_000)
    const gases = engine.view().blood_gases
    expect(gases.length).toBe(4)
    for (const gas of gases) expect(gas.pf_ratio).toBe(pfRatio(gas.pao2_dmmhg, gas.fio2_pct))
    const last = gases.at(-1)
    expect(last?.source).toBe('play')
    expect(last && signedMinutes(last)).toBe('+0')
    expect(last?.settings.mode).toBe('VCV')
    expect(settingParts(last!.settings).map(part => part.id)).toEqual(['vt', 'rate', 'peep'])
    expect(engine.view().abg_done_tick).toBeNull()
    engine.free()
  })
})

describe('トレンドの点の並び', () => {
  it('時刻の順に並べ替える(同じ分は刻みの順)', () => {
    const sorted = sortByTime([
      _gas({ at_min: 2, tick: 150_000, source: 'play' }),
      _gas({ at_min: -240 }),
      _gas({ at_min: 2, tick: 130_000, source: 'play' }),
      _gas({ at_min: -15 })
    ])
    expect(sorted.map(gas => [gas.at_min, gas.tick])).toEqual([
      [-240, null],
      [-15, null],
      [2, 130_000],
      [2, 150_000]
    ])
  })

  it('横の位置は 0〜1 で増え続け、隣との間は等間隔の半分以上', () => {
    const minutes = [-1440, -240, -15, 0, 3]
    const xs = trendXs(minutes)
    expect(xs[0]).toBe(0)
    expect(xs.at(-1)).toBe(1)
    const minGap = 0.5 / (minutes.length - 1)
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i]! - xs[i - 1]!).toBeGreaterThanOrEqual(minGap - 1e-9)
    }
    expect(trendXs([5])).toEqual([0.5])
    expect(trendXs([0, 0])).toEqual([0, 1])
  })

  it('重なる文字は間引き、最新は必ず出す', () => {
    expect(labelVisible([0, 0.05, 0.5, 0.52, 1], 0.1)).toEqual([false, true, false, true, true])
    expect(labelVisible([0, 0.97, 1], 0.1)).toEqual([true, false, true])
  })
})
