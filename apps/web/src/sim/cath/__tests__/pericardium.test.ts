import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AortaModel } from '../aortaCore'
import { DEFAULT_TREE, type Dominance } from '../coronaryCore'
import { loadCathCoreSync } from '../core'
import { vesselSpheres } from '../spike/coronaryLayer'
import { createHeartBasis } from '../spike/heartBasis'
import { createHeartShape } from '../spike/heartShape'
import { aortaRootSpheres, TEST_AORTA } from '../spike/testAorta'
import { treeFromCore } from '../spike/testTree'

let aorta: AortaModel

beforeAll(() => {
  const wasm = fileURLToPath(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  loadCathCoreSync(readFileSync(wasm))
  aorta = new AortaModel(TEST_AORTA)
})
afterAll(() => aorta.dispose())

function _anatomy(dominance: Dominance, seed: number, variation: number, tortuosity: number) {
  const coronary = aorta.coronaryTree({
    ...DEFAULT_TREE,
    dominance,
    seed,
    variation_pct: variation,
    tortuosity_pct: tortuosity
  })
  const tree = treeFromCore(coronary)
  const contain = [...vesselSpheres(tree), ...aortaRootSpheres(TEST_AORTA)]
  const shape = createHeartShape(coronary.heart.frame, coronary.heart.girthMm, contain)
  return { contain, shape }
}

describe('心膜の包み(心臓の影)', () => {
  it('心臓の座標は、患者の座標と行き来できる', () => {
    const basis = createHeartBasis(aorta.coronaryTree(DEFAULT_TREE).heart.frame)
    for (const [h, psi, d] of [
      [0.3, 20, 30],
      [1.2, 200, 25],
      [0.8, 300, 40]
    ] as const) {
      const back = basis.toLocal(basis.toWorld(h, psi, d))
      expect(back.h).toBeCloseTo(h, 6)
      expect(back.psi).toBeCloseTo(psi, 6)
      expect(back.distance).toBeCloseTo(d, 6)
    }
  })

  it('冠動脈と大動脈の基部は、どの優位の型・種でも心臓の影からはみ出さない', () => {
    for (const dominance of ['right', 'balanced', 'left'] as const) {
      for (const [seed, variation, tortuosity] of [
        [1, 0, 0],
        [5, 100, 100],
        [9, 60, 40]
      ] as const) {
        const { contain, shape } = _anatomy(dominance, seed, variation, tortuosity)
        const outside = contain.filter(s => !shape.contains(s.center, s.radius))
        expect(outside, `${dominance} seed ${seed}`).toHaveLength(0)
      }
    }
  })

  it('影は血管を包むだけで、大きすぎない(房室弁輪の高さで、軸から 3〜8 cm)', () => {
    const { shape } = _anatomy('right', 1, 0, 0)
    for (let psi = 0; psi < 360; psi += 30) {
      const r = shape.basis.toLocal(shape.point(1, psi)).distance
      expect(r).toBeGreaterThan(30)
      expect(r).toBeLessThan(80)
    }
    // 下面は横隔膜の上に平らに載る: 押しつぶした後の頂点は、平らにした高さより大きく下へは出ない
    const { geometry } = shape.buildGeometry()
    const positions = geometry.getAttribute('position').array
    let lowest = Infinity
    for (let i = 2; i < positions.length; i += 3) lowest = Math.min(lowest, positions[i]!)
    expect(lowest).toBeGreaterThan(shape.envelope.floorZ - 15)
  })

  it('心尖は丸く閉じ、前下行枝が心尖に届く(平らな円盤にならない)', () => {
    for (const dominance of ['right', 'balanced', 'left'] as const) {
      const coronary = aorta.coronaryTree({ ...DEFAULT_TREE, dominance })
      const tree = treeFromCore(coronary)
      const contain = [...vesselSpheres(tree), ...aortaRootSpheres(TEST_AORTA)]
      const shape = createHeartShape(coronary.heart.frame, coronary.heart.girthMm, contain)
      const { basis, envelope } = shape
      const widest = (mm: number) =>
        Math.max(
          ...Array.from(
            { length: 12 },
            (_, k) => basis.toLocal(shape.point(envelope.hMin + mm / basis.length, k * 30)).distance
          )
        )
      // 先端から 2 mm・8 mm・20 mm の所の太さ(軸から)が、なめらかに太る
      expect(widest(2), dominance).toBeLessThan(12)
      expect(widest(8), dominance).toBeLessThan(25)
      expect(widest(20), dominance).toBeGreaterThan(widest(8))
      // 前下行枝のいちばん心尖の側の点は、心臓の影の先端から 1 cm 以内
      const tip = basis.toWorld(envelope.hMin, 0, 0)
      const lad = tree.branches[coronary.names.indexOf('LAD')]!
      let nearest = Infinity
      for (let i = lad.first; i < lad.first + lad.count; i++) {
        const at = i * 5
        nearest = Math.min(nearest, Math.hypot(...[0, 1, 2].map(k => tree.base[at + k]! - tip[k]!)))
      }
      expect(nearest, dominance).toBeLessThan(10)
    }
  })
})
