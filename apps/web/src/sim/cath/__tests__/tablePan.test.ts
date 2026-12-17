import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { SEGMENT_LABELS } from '@/sim/cath/coronaryCore'
import { planApexPan, tableOffset, TableTransition, type ApexPan } from '@/sim/cath/spike/tablePan'
import { INLET_STEP_MS, type TestTree } from '@/sim/cath/spike/testTree'
import { CINE_PARAMS } from '@/sim/cath/xray/cineParams'
import { aimCarmCamera, createCarmCamera } from '@/sim/shared/xray/carmCamera'

const _view = { lao: -30, cranial: 30 }
function _camera() {
  const camera = createCarmCamera(CINE_PARAMS)
  aimCarmCamera(camera, _view, CINE_PARAMS)
  return camera
}

function _plan(x: number, y: number): ApexPan {
  const point = new Vector3(x, y, 0.4).unproject(_camera())
  return { rest: point, apex: point, artery: point, positions: [], startSeconds: 1.5 }
}

describe('心尖部の見切れだけを寝台移動で補う', () => {
  it('ふちの内側、心尖以外の見切れ、呼吸による一時的な見切れでは動かない', () => {
    const camera = _camera()
    const inside = _plan(0.99, -0.98)
    const cut = _plan(1.2, -1.2)
    for (const plan of [
      null,
      inside,
      { ...inside, artery: cut.artery },
      { ...cut, rest: inside.rest },
      { ...cut, artery: inside.artery },
      { ...cut, apex: inside.apex }
    ])
      expect(tableOffset(camera, 1.04, plan, 3)).toBeNull()
  })

  it('角度と倍率を保ち、切れた軸だけを動かす。投影ごとに独立し、同じ時刻なら同じ位置', () => {
    const camera = _camera()
    const plan = _plan(0.3, -1.21)
    const at = (t: number) => tableOffset(camera, 1.04, plan, t)
    expect(at(1.5)).toBeNull()
    const offset = at(3)!
    expect(at(1.95)!.length()).toBeCloseTo(offset.length() / 2, 5)
    expect(at(7)).toEqual(offset)
    expect(at(10)).toBeNull()
    expect(at(13)).toEqual(offset)
    const moved = _camera()
    aimCarmCamera(moved, _view, CINE_PARAMS, offset.toArray())
    expect(moved.quaternion.angleTo(camera.quaternion)).toBeCloseTo(0)
    expect(moved.fov).toBe(camera.fov)
    const projected = plan.apex.clone().project(moved)
    expect(projected.x).toBeCloseTo(0.3)
    expect(projected.y).toBeCloseTo(-0.96)
    expect(tableOffset(moved, 1.04, plan, 3)).toBeNull()
    expect(at(3)).toEqual(offset)
  })

  it('移動後に呼吸でさらに心尖が下がっても、一定の寝台位置で画面内に収まる', () => {
    const camera = _camera()
    const plan = _plan(0.3, -1.01)
    const later = _plan(0.3, -1.15).apex
    plan.positions.push(later)
    const shift = tableOffset(camera, 1, plan, 3)!
    expect(tableOffset(camera, 1, plan, 5)).toEqual(shift)
    aimCarmCamera(camera, _view, CINE_PARAMS, shift.toArray())
    expect(later.project(camera).y).toBeCloseTo(-0.96)
  })

  it('絞りの外と隅の見切れを区別し、隅では両方向へ寄せる', () => {
    const camera = _camera()
    const plan = _plan(-0.85, 0.9)
    expect(tableOffset(camera, 1, plan, 4)).toBeNull()
    const shift = tableOffset(camera, 0.75, plan, 4)!
    aimCarmCamera(camera, _view, CINE_PARAMS, shift.toArray())
    const p = plan.apex.clone().project(camera)
    expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeLessThan(0.75)
  })
})

describe('心尖付近の枝に造影剤が届く条件', () => {
  const source = {
    flowTime: Float32Array.from({ length: 1000 }, (_, i) => i * INLET_STEP_MS),
    inlet: Float32Array.from({ length: 1000 }, (_, i) => (i >= 80 && i < 420 ? 1 : 0))
  }
  function _model() {
    const tree: TestTree = {
      points: 1,
      base: new Float32Array([1, 0, 0, 1, 850]),
      branches: [{ first: 0, count: 1 }],
      density: new Float32Array([1]),
      cross: new Float32Array([1e9, 0]),
      side: new Uint8Array([0]),
      segments: new Uint8Array([SEGMENT_LABELS.indexOf('8')]),
      features: {
        points: new Float32Array(),
        density: new Float32Array(),
        anchor: new Int32Array(),
        list: []
      }
    }
    return {
      tree,
      frame: { apex: [0, 0, 0], base: [0, 0, 80], left: [1, 0, 0], roof: 1.6 } as const,
      shiftAt: () => [0, 0, -1]
    }
  }

  it('届いてから動かす。別の側だけの注入、無注入、閉塞は動かさず、側副から届けば対象', () => {
    const model = _model()
    const pan = planApexPan(model, { lca: source })!
    expect(pan.startSeconds).toBeGreaterThan(1.4)
    expect(pan.startSeconds).toBeLessThan(1.8)
    expect(pan.apex.z).toBe(-1)
    expect(planApexPan(model, { rca: source })).toBeNull()
    expect(planApexPan(model, { lca: { ...source, inlet: new Float32Array(1000) } })).toBeNull()
    model.tree.base[4] = 1e9
    expect(planApexPan(model, { lca: source })).toBeNull()
    model.tree.cross.set([1700, 0.5])
    expect(planApexPan(model, { lca: source, rca: source })!.startSeconds).toBeGreaterThan(
      pan.startSeconds
    )
  })

  it('心尖まで届かない前下行枝、別の区域、番号のない小枝には反応しない', () => {
    const model = _model()
    model.tree.base[0] = 20
    expect(planApexPan(model, { lca: source })).toBeNull()
    model.tree.base[0] = 1
    for (const code of [0, SEGMENT_LABELS.indexOf('7')]) {
      model.tree.segments[0] = code
      expect(planApexPan(model, { lca: source })).toBeNull()
    }
  })
})

describe('寝台移動中と移動後の角度変更', () => {
  const camera = _camera()
  const view = { lao: -30, cranial: 0 }
  const rotated = _camera()
  aimCarmCamera(rotated, view, CINE_PARAMS)
  // アイソセンターの深さで、頭側 30° では下端の外、正面に戻すと内側に入る点。
  const p = new Vector3(0, -59, -CINE_PARAMS.sourceToIso).applyMatrix4(camera.matrixWorld)
  const plan = { rest: p, apex: p, artery: p, positions: [], startSeconds: 1.5 }
  const pan = (cam: typeof camera, t: number, transition?: TableTransition) =>
    tableOffset(cam, 1, plan, t, transition)?.length() ?? 0

  it('心尖が入る角度に戻すと、補正が滑らかに消える。2 方向目や露出の再測定は影響しない', () => {
    const first = new TableTransition()
    const second = new TableTransition()
    const full = pan(camera, 4)
    expect(full).toBeGreaterThan(0)
    expect(pan(rotated, 4)).toBe(0)
    expect(pan(camera, 4, first)).toBe(full)
    expect(pan(rotated, 4, second)).toBe(0)
    expect(pan(rotated, 4.1, first)).toBeCloseTo(full)
    expect(pan(camera, 0)).toBe(0)
    expect(pan(rotated, 4.35, first)).toBeCloseTo(full / 2)
    expect(pan(rotated, 4.35, second)).toBe(0)
    expect(pan(rotated, 4.7, first)).toBe(0)
    expect(pan(camera, 4.8, first)).toBe(0)
    expect(pan(camera, 5.4, first)).toBeCloseTo(full)
  })

  it('移動途中で切り返しても蓄積せず、次のループ・別の造影には持ち越さない', () => {
    const state = new TableTransition()
    const full = pan(camera, 4)
    for (let i = 0; i < 30; i++) {
      const t = 1.55 + i / 15
      const value = pan(i % 2 ? rotated : camera, t, state)
      expect(value).toBeLessThanOrEqual(pan(camera, t) + 1e-6)
      if (i > 0) expect(value).toBeGreaterThan(0)
    }
    expect(pan(camera, 3.6, state)).toBeLessThan(full)
    expect(pan(camera, 4.2, state)).toBeCloseTo(full)
    expect(tableOffset(rotated, 1, { ...plan }, 4.25, state)).toBeNull()
    expect(pan(camera, 10, state)).toBe(0)
    expect(pan(camera, 12, state)).toBeCloseTo(pan(camera, 12))
  })
})
