import { describe, expect, it } from 'vitest'
import { BufferAttribute, BufferGeometry } from 'three'
import cavityData from '@/sim/shared/xray/assets/cavity.json'
import {
  chestLayers,
  opacityField,
  opacityLayers,
  splitBySide,
  tubePath,
  type Airway,
  type Cavity
} from '../chestGeometry'
import { chestXraySpec } from '../chestSpec'

const cavity = cavityData as unknown as Cavity
/** 素材の気管の代わり(正中をまっすぐ下る。分岐部は z 39) */
const airway: Airway = {
  centerline: [149, 131, 113, 95, 77, 59, 45].map(z => [cavity.midlineX, 0, z]),
  carina: [cavity.midlineX, 0, 39]
}
const _x = (k: number) => cavity.x0 + (k % cavity.nx) * cavity.stepMm

const _normal = chestXraySpec({
  tube: { depth_mm: 220, tip_to_carina_mm: 45, right_mainstem: false },
  zones: [
    {
      side: null,
      aeration_permil: 1400,
      aerated_permil: 980,
      ventilated: true,
      hyperinflated: false,
      pneumothorax_ml: 0
    }
  ],
  pleural_rise_ccm: [0, 0],
  opacity: 'none',
  shunt_permil: 30,
  nppv: false
})

describe('chestGeometry(胸部のレントゲンの形)', () => {
  const layers = chestLayers(cavity, airway, _normal)

  it('右の肺は正中より右(-X)、左の肺は左(+X)の柱にだけある', () => {
    for (const side of ['right', 'left'] as const) {
      const lung = layers[side].lung
      let count = 0
      for (let k = 0; k < lung.filled.length; k++) {
        if (!lung.filled[k]) continue
        count++
        if (side === 'right') expect(_x(k)).toBeLessThan(cavity.midlineX)
        else expect(_x(k)).toBeGreaterThanOrEqual(cavity.midlineX)
      }
      expect(count).toBeGreaterThan(500)
    }
  })

  it('縦隔の層は肺の区間の中にだけある', () => {
    for (const side of ['right', 'left'] as const) {
      const { lung, mediastinum } = layers[side]
      for (const layer of mediastinum) {
        for (let k = 0; k < layer.filled.length; k++) {
          if (!layer.filled[k]) continue
          expect(lung.filled[k]).toBe(1)
          expect(layer.bottom[k]!).toBeGreaterThanOrEqual(lung.bottom[k]! - 1e-6)
          expect(layer.top[k]!).toBeLessThanOrEqual(lung.top[k]! + 1e-6)
        }
      }
    }
  })

  it('陰影の層は肺の中にだけあり、強いほど枚数(重なり)が多い', () => {
    const side = layers.right
    const field = opacityField('diffuse', cavity, airway, 'right', 0)
    const count = (strength: number) =>
      opacityLayers(cavity, side, field, strength).reduce(
        (sum, layer) => sum + layer.filled.reduce((s, v) => s + v, 0),
        0
      )
    for (const layer of opacityLayers(cavity, side, field, 0.8)) {
      for (let k = 0; k < layer.filled.length; k++) {
        if (!layer.filled[k]) continue
        expect(side.lung.filled[k]).toBe(1)
        expect(layer.bottom[k]!).toBeGreaterThanOrEqual(side.lung.bottom[k]! - 1e-6)
        expect(layer.top[k]!).toBeLessThanOrEqual(side.lung.top[k]! + 1e-6)
      }
    }
    expect(count(0.8)).toBeGreaterThan(count(0.4))
    expect(opacityLayers(cavity, side, field, 0)).toHaveLength(0)
  })

  it('血管のメッシュを三角形の重心の側で分ける', () => {
    const geometry = new BufferGeometry()
    const m = cavity.midlineX
    geometry.setAttribute(
      'position',
      new BufferAttribute(
        new Float32Array([
          m - 50,
          0,
          0,
          m - 40,
          0,
          0,
          m - 45,
          0,
          10,
          m + 40,
          0,
          0,
          m + 50,
          0,
          0,
          m + 45,
          0,
          10
        ]),
        3
      )
    )
    const parts = splitBySide(geometry, m)
    expect(parts.right.getAttribute('position').count).toBe(3)
    expect(parts.left.getAttribute('position').count).toBe(3)
    expect(parts.right.getAttribute('position').getX(0)).toBeLessThan(m)
  })

  it('チューブの先: 分岐部の上 tipToCarina。越えたら右の主気管支(-X・下)へ', () => {
    const high = tubePath(airway, 45, 300)
    expect(high.at(-1)![2]).toBeCloseTo(39 + 45, 6)
    expect(high[0]![2]).toBe(300)
    const deep = tubePath(airway, -10, 300)
    const tip = deep.at(-1)!
    expect(tip[2]).toBeLessThan(39)
    expect(tip[0]).toBeLessThan(cavity.midlineX)
  })
})
