import { describe, expect, it } from 'vitest'
import type { ChestView } from '../../questionTypes'
import { AIR_FRACTION, airFraction, chestXraySpec, diaphragmShiftMm } from '../chestSpec'

type Zone = ChestView['zones'][number]

function _zone(side: Zone['side'], patch: Partial<Zone> = {}): Zone {
  return {
    side,
    aeration_permil: 1400,
    aerated_permil: 980,
    ventilated: true,
    hyperinflated: false,
    pneumothorax_ml: 0,
    ...patch
  }
}

function _chest(patch: Partial<ChestView> = {}): ChestView {
  return {
    tube: { depth_mm: 220, tip_to_carina_mm: 45, right_mainstem: false },
    zones: [_zone(null)],
    pleural_rise_ccm: [0, 0],
    opacity: 'none',
    shunt_permil: 30,
    nppv: false,
    ...patch
  }
}

describe('chestXraySpec(胸部の状態 → レントゲンの数値)', () => {
  it('空気の割合: 力を抜いたとき(1000)で AIR_FRACTION、含気が減るほど小さい', () => {
    expect(airFraction(1000)).toBeCloseTo(AIR_FRACTION, 6)
    expect(airFraction(500)).toBeLessThan(airFraction(1000))
    expect(airFraction(0)).toBe(0)
    expect(diaphragmShiftMm(2000)).toBeGreaterThan(0)
    expect(diaphragmShiftMm(700)).toBeLessThan(0)
  })

  it('正常: 1 区画の肺は左右とも同じ・陰影なし・縦隔は真ん中・チューブの先は分岐部の上', () => {
    const spec = chestXraySpec(_chest())
    expect(spec.right).toEqual(spec.left)
    expect(spec.pattern).toBe('none')
    expect(spec.right.opacity).toBe(0)
    expect(spec.mediastinumShiftMm).toBe(0)
    expect(spec.right.scale).toBe(1)
    expect(spec.tube).toEqual({ tipToCarinaMm: 45 })
  })

  it('ARDS: 両側のびまん性の陰影。シャントが多いほど強い', () => {
    const mild = chestXraySpec(
      _chest({
        opacity: 'diffuse_bilateral',
        shunt_permil: 120,
        zones: [_zone(null, { aerated_permil: 900 })]
      })
    )
    const severe = chestXraySpec(
      _chest({
        opacity: 'diffuse_bilateral',
        shunt_permil: 300,
        zones: [_zone(null, { aerated_permil: 840 })]
      })
    )
    expect(mild.pattern).toBe('diffuse')
    expect(severe.right.opacity).toBeGreaterThan(mild.right.opacity)
    expect(severe.left.opacity).toBe(severe.right.opacity)
    expect(severe.right.opacity).toBeLessThanOrEqual(0.95)
  })

  it('型が無くても、つぶれた所が多ければ下肺の無気肺として描く', () => {
    const spec = chestXraySpec(_chest({ zones: [_zone(null, { aerated_permil: 720 })] }))
    expect(spec.pattern).toBe('basal')
    expect(spec.right.opacity).toBeGreaterThan(0)
  })

  it('片肺挿管: 換気されない左は空気が減り、横隔膜が上がり、縦隔が左へ寄る。チューブの先は分岐部を越える', () => {
    const spec = chestXraySpec(
      _chest({
        tube: { depth_mm: 270, tip_to_carina_mm: -10, right_mainstem: true },
        zones: [
          _zone('right'),
          _zone('left', { aerated_permil: 563, aeration_permil: 700, ventilated: false })
        ]
      })
    )
    expect(spec.left.air).toBeLessThan(spec.right.air)
    expect(spec.left.diaphragmMm).toBeLessThan(spec.right.diaphragmMm)
    expect(spec.left.opacity).toBe(0)
    expect(spec.mediastinumShiftMm).toBeGreaterThan(0)
    expect(spec.tube?.tipToCarinaMm).toBe(-10)
  })

  it('左の緊張性気胸: 左の肺が縮み、縦隔は右へ寄り、左の横隔膜が下がる', () => {
    const normal = chestXraySpec(_chest({ zones: [_zone('right'), _zone('left')] }))
    const spec = chestXraySpec(
      _chest({
        zones: [_zone('right'), _zone('left', { pneumothorax_ml: 526 })],
        pleural_rise_ccm: [0, 779]
      })
    )
    expect(spec.left.scale).toBeLessThan(1)
    expect(spec.right.scale).toBe(1)
    expect(spec.mediastinumShiftMm).toBeLessThan(0)
    expect(spec.mediastinumShiftMm).toBeGreaterThanOrEqual(-30)
    expect(spec.left.diaphragmMm).toBeGreaterThan(normal.left.diaphragmMm)
  })

  it('NPPV はチューブなし', () => {
    const spec = chestXraySpec(_chest({ tube: null, nppv: true }))
    expect(spec.tube).toBeNull()
    expect(spec.nppv).toBe(true)
  })
})
