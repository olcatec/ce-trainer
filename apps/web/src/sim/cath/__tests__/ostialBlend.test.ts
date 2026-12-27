import { readFileSync } from 'node:fs'
import { Mesh, Scene, Vector3 } from 'three'
import { parse } from 'yaml'
import { beforeAll, describe, expect, it } from 'vitest'
import { AortaModel, InjectionModel } from '@/sim/cath/aortaCore'
import { loadCathCoreSync } from '@/sim/cath/core'
import { posedAorta } from '@/sim/cath/heartPose'
import { caseAorta, caseTree, parseCathCase } from '@/sim/cath/quiz/caseDoc'
import { caseVariant } from '@/sim/cath/quiz/variants'
import { createOstialBlend, spillDensity } from '@/sim/cath/spike/ostialBlend'
import { defaultInjection } from '@/sim/cath/spike/testAorta'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

beforeAll(() => {
  loadCathCoreSync(
    readFileSync(new URL('../../../wasm/sim-cath/sim_cath_bg.wasm', import.meta.url))
  )
})

function _setup(k = 0) {
  const file = new URL('../../../../../../scenarios/cath/ca-007.yaml', import.meta.url)
  const doc = caseVariant(parseCathCase(JSON.stringify(parse(readFileSync(file, 'utf8')))), k)
  const aorta = new AortaModel(posedAorta(caseAorta(doc), doc.anatomy.heart))
  const injection = new InjectionModel(defaultInjection('lca'), 70)
  const scene = new Scene()
  try {
    const core = aorta.coronaryTree(caseTree(doc))
    const layer = createOstialBlend(scene, aorta, core)
    const mesh = scene.children.find((child): child is Mesh => child instanceof Mesh)!
    const roots = core.branches.filter((_, i) => core.branchOrigins[i] === -1)
    const slot = (side: number) =>
      roots.find(({ first }) => core.side[first] === side)!.first * POINT_STRIDE
    const points = core.points.slice()
    for (let i = 4; i < points.length; i += POINT_STRIDE) points[i] = 1
    return {
      scene,
      layer,
      points,
      left: slot(0),
      right: slot(1),
      state: injection.state(3600), // 手押しが強く、逆流する収縮期
      conc: mesh.geometry.getAttribute('iConc'),
      pos: mesh.geometry.getAttribute('iA')
    }
  } finally {
    injection.dispose()
    aorta.dispose()
  }
}

describe('冠動脈入口とカスプの造影', () => {
  it('逆流も溜まりもないときは広げず、逆流で強まり、溜まりが濃いときは重なりを抑える', () => {
    const spill = (pool: number, refluxUlS: number) => spillDensity({ pool, refluxUlS })
    expect(spill(0, 0)).toBe(0)
    expect(spill(0.1, 0)).toBeGreaterThan(0)
    expect(spill(0.1, 900)).toBeGreaterThan(spill(0.1, 0))
    expect(spill(0.6, 900)).toBeLessThan(spill(0.1, 900))
  })

  it('注入側の入口だけを薄め、カスプ側に向かって消す。位置・半径・枝は保つ', () => {
    const { layer, points, left, state, conc, pos, scene } = _setup()
    points[left + 1]! += 0.4
    const original = points.slice()
    layer.update(points, { lca: state })
    const changed = points.reduce<number[]>((indices, value, i) => {
      if (value !== original[i]) indices.push(i)
      return indices
    }, [])
    expect(changed).toEqual([left + 4, left + POINT_STRIDE + 4])
    expect(points[left + 4]).toBe(0)
    expect(points[left + POINT_STRIDE + 4]).toBeGreaterThan(0)
    expect(new Vector3().fromBufferAttribute(pos, 1)).toEqual(new Vector3().fromArray(points, left))
    expect(conc.getX(0)).toBe(0)
    expect(conc.getX(1)).toBeGreaterThan(conc.getX(2))
    expect(conc.getX(2)).toBeGreaterThan(0)
    expect(conc.getY(2)).toBe(0)
    expect(conc.getX(4)).toBeGreaterThan(conc.getX(5))
    expect(conc.getY(5)).toBe(0)
    expect(
      Array.from(conc.array)
        .slice(conc.array.length / 2)
        .every(x => x === 0)
    ).toBe(true)
    layer.dispose()
    expect(scene.children).toHaveLength(0)
  })

  it('両側同時造影は左右独立。入口の造影が消えたら溜まりがあっても付け足さない', () => {
    const { layer, points, left, right, state, conc } = _setup()
    points[right + 4] = 0.5
    layer.update(points, { lca: state, rca: { ...state, pool: 0, refluxUlS: 0 } })
    expect(conc.getX(7)).toBeCloseTo(conc.getX(1) / 2)
    expect(conc.getX(4)).toBeGreaterThan(0)
    expect(conc.getX(10)).toBe(0)
    points[left + 4] = 0
    layer.update(points, { lca: { ...state, inlet: 0, pool: 0.2, refluxUlS: 0 } })
    expect(Array.from(conc.array).every(x => x === 0)).toBe(true)
    layer.dispose()
  })

  it.each([7, 9])('ca-007 の短い左主幹部(パターン %i)は狭窄直前の濃さを残す', k => {
    const { layer, points, left, state } = _setup(k)
    const original = points.slice()
    layer.update(points, { lca: state })
    expect(points[left + 4]).toBe(0)
    expect(points.every((x, i) => i === left + 4 || x === original[i])).toBe(true)
    layer.dispose()
  })
})
