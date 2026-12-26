import { describe, expect, it } from 'vitest'
import { readAgents } from '@/sim/cleaning/readAgents'
import { readTips } from '@/sim/cleaning/readTips'
import { chooseTip } from '@/sim/cleaning/tips'
import { STAINS, soilFor, treatment } from '@/sim/cleaning/soil'
import { VIEWS } from '@/sim/cleaning/exterior'
import { pattern } from '@/sim/cleaning/pattern'

const _devices = [
  'patient-monitor',
  'infusion-pump',
  'patient-monitor',
  'defibrillator',
  'infusion-pump'
] as const
const _rules = readAgents()
function _soil(n: number, panel: number) {
  const device = _devices[n - 1]!
  return soilFor(_rules, device, VIEWS[device].panels[panel]!, n === 3 ? 1 : n, panel)
}
describe('清掃剤と汚れ', () => {
  it('ひと拭きで落ちる配置と、ダイヤル・側面・正面に重ね拭きが必要な配置を再現できる', () => {
    for (const n of [1, 2, 3]) {
      const device = _devices[n - 1]!
      VIEWS[device].panels.forEach((_, i) => expect(treatment(_soil(n, i), -1).passes).toBe(1))
    }
    expect(_soil(1, 0)).toEqual(_soil(3, 0))
    expect(_soil(4, 1).stain).toBe('blood')
    expect(_soil(4, 2).stain).toBe('dry')
    expect(_soil(5, 0).stain).toBe('dry')
    expect(treatment(_soil(4, 1), -1)).toMatchObject({ agent: 2, passes: 2 })
    expect(treatment(_soil(4, 1), 0)).toMatchObject({ agent: 0, passes: 3, fallback: false })
    // 6台目は解放状況で機器が変わる。モニタと新機種を個別に比較する。
    const back = (id: 'patient-monitor' | 'pulse-oximeter') =>
      soilFor(_rules, id, VIEWS[id].panels[2]!, 6, 2)
    expect(treatment(back('patient-monitor'), -1).passes).toBe(3)
    expect(treatment(back('pulse-oximeter'), -1).passes).toBe(2)
  })
  it('部位ごとに指定を判定。使えない剤だけおまかせに戻し、使える部位では手動を優先する', () => {
    expect(treatment(_soil(1, 0), 1)).toMatchObject({ agent: 0, fallback: true })
    expect(treatment(_soil(1, 1), 1)).toMatchObject({ agent: 1, fallback: false })
    expect(treatment(_soil(1, 1), 0)).toMatchObject({ agent: 0, recommended: 1, passes: 2 })
    expect(treatment(_soil(2, 0), 0)).toMatchObject({ agent: 1, fallback: true })
  })
  it('乾いた汚れと模擬血液のTipsを優先し同じものを続けない', () => {
    const tips = readTips()
    for (const stain of ['dry', 'blood'] as const) {
      const tip = chooseTip(tips, 3, 'defibrillator', undefined, stain)
      const next = chooseTip(tips, 4, 'infusion-pump', tip, stain)
      expect(tip.stain).toBe(stain)
      expect(next.stain).toBe(stain)
      expect(tip.id).not.toBe(next.id)
    }
  })
  it('適合表の欠落、未知の剤、0の効力を拒否する', () => {
    for (const change of [
      { stains: { ..._rules.stains, print: undefined } },
      {
        allowed: {
          ..._rules.allowed,
          'infusion-pump': { ..._rules.allowed['infusion-pump'], case: 'D' }
        }
      },
      { stains: { ..._rules.stains, dry: { layers: 5, power: [2, 0, 3] } } }
    ])
      expect(() => readAgents(JSON.stringify({ ..._rules, ...change }))).toThrow()
  })
  it.each(STAINS)('%s の濃淡と層を同じシードで再現し、除外領域に配置しない', stain => {
    const cells = new Uint8Array(48 * 48).fill(1)
    cells.fill(0, 0, 400)
    const soil = { ..._soil(1, 0), stain, ..._rules.stains[stain] }
    const sample = (seed: number) => pattern(cells, 48, 48, soil, seed)
    const first = sample(11)
    expect(first).toEqual(sample(11))
    expect(first.detail).not.toEqual(sample(12).detail)
    expect(first.layers.includes(soil.layers)).toBe(true)
    expect(
      first.layers.every((l, i) => l === (!cells[i] ? 0 : first.detail[i] ? soil.layers : 1))
    ).toBe(true)
    expect(first.detail.slice(0, 400).some(Boolean)).toBe(false)
    expect(() => pattern(new Uint8Array(4), 2, 2, soil, 0)).toThrow()
  })
})
