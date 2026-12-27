import { describe, expect, it } from 'vitest'
import { BufferAttribute, BufferGeometry } from 'three'
import type { HeartFrame } from '@/sim/cath/core'
import { createHeartShadow, createLungShadow } from '@/sim/cath/spike/heartShadow'

const _frame: HeartFrame = {
  apex: [10, 20, 30],
  base: [10, 20, 120],
  left: [1, 0, 0],
  roof: 1.6
}

function _geometry() {
  const geometry = new BufferGeometry()
  const base = new Float32Array([10, 20, 30, 40, 20, 75, 10, -5, 120])
  geometry.setAttribute('position', new BufferAttribute(base.slice(), 3))
  return { geometry, base }
}

describe('心陰影と肺野の投影', () => {
  it('心臓の模様は長軸に沿った拡張末期の座標に固定され、拍動後も同じ頂点に残る', () => {
    const { geometry, base } = _geometry()
    const shadow = createHeartShadow(geometry, base, _frame, 780, 0.82)
    const rest = geometry.getAttribute('restMm')
    geometry.getAttribute('position').setXYZ(1, 30, 16, 70)
    expect([rest.getX(1), rest.getY(1), rest.getZ(1)]).toEqual([30, 0, 45])
    expect(rest.getX(2)).toBeCloseTo(0)
    expect(rest.getY(2)).toBeCloseTo(25)
    expect(rest.getZ(2)).toBeCloseTo(90)
    expect(shadow.projection.children).toHaveLength(1)
    shadow.dispose()
    geometry.dispose()
  })

  it('吸気は肺の合成だけに渡し、息止めの漂いでは明るさを増やさない', () => {
    const { geometry, base } = _geometry()
    const shadow = createHeartShadow(geometry, base, _frame, 780, 0.82)
    const { uInspiration, uAir } = shadow.mesh.material.uniforms
    expect(uInspiration!.value).toBe(0)
    for (const [mm, amount] of [
      [7.5, 0.5],
      [15, 1],
      [18, 1],
      [-1.5, 0],
      [0, 0]
    ] as const) {
      shadow.breathe(mm)
      expect(uInspiration!.value).toBe(amount)
      expect(uAir!.value).toBe(0.82)
    }
    shadow.dispose()
    geometry.dispose()
  })

  it('肺の模様は呼吸前の胸郭の座標を保つ', () => {
    const { geometry, base } = _geometry()
    const lung = createLungShadow(geometry, 780)
    geometry.getAttribute('position').setXYZ(2, 9, -5, 115)
    expect(geometry.getAttribute('restMm').array).toEqual(base)
    lung.material.dispose()
    geometry.dispose()
  })
})
