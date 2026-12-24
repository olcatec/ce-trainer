import {
  BufferGeometry,
  Float32BufferAttribute,
  Scene,
  type Mesh,
  type ShaderMaterial
} from 'three'
import { describe, expect, it } from 'vitest'
import { ribMotion } from '@/sim/cath/anatomy/ribMotion'
import { CINE_PARAMS } from '@/sim/cath/xray/cineParams'
import { addBone } from '@/sim/shared/xray/boneLayer'
import { DEFAULT_PARAMS } from '@/sim/shared/xray/params'

function _surface(points: number[]) {
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3))
}

function _bone() {
  // 正中の前上方と前下方、両側面、背骨付近。X は左、Y は背側、Z は頭側が正。
  const points = [0, -70, 0, 0, -90, -110, 140, 0, -100, -140, 0, -100, 15, 89, -10]
  return { outer: _surface(points), inner: _surface(points.map(v => v + 0.5)) }
}

describe('心カテの胸郭', () => {
  it('吸気で前胸部は前上方、側部は左右に動き、胸椎側と肩甲骨は静止する', () => {
    const ribs = _bone()
    const shoulder = _bone()
    const move = ribMotion(ribs, shoulder, 0)
    const p = ribs.outer.getAttribute('position')
    const q = shoulder.outer.getAttribute('position')
    move(15)
    expect(p.getY(0)).toBeLessThan(-70)
    expect(p.getZ(0)).toBeGreaterThan(0)
    expect(p.getZ(1) + 110).toBeGreaterThan(p.getZ(0))
    expect(q.getZ(0)).toBe(p.getZ(0))
    expect(q.getY(1)).toBe(p.getY(1))
    expect(p.getX(2)).toBeGreaterThan(140)
    expect(p.getX(2)).toBe(-p.getX(3))
    expect(q.getX(2)).toBe(140)
    expect(q.getZ(2)).toBe(-100)
    expect(Array.from(p.array.slice(-3))).toEqual([15, 89, -10])
    const inner = ribs.inner.getAttribute('position')
    for (let i = 0; i < p.array.length; i++)
      expect(inner.array[i]! - p.array[i]!).toBeCloseTo(0.5, 4)
  })

  it('呼吸を繰り返してもずれず、息止めの漂いでは動かない', () => {
    const ribs = _bone()
    const move = ribMotion(ribs, _bone(), 0)
    const p = ribs.outer.getAttribute('position')
    const base = p.array.slice()
    move(7)
    const halfway = p.array.slice()
    move(15)
    move(3)
    move(7)
    expect(p.array).toEqual(halfway)
    move(0)
    expect(p.array).toEqual(base)
    move(-1.5)
    expect(p.array).toEqual(base)
  })

  it('皮質と海綿骨の両方に重みを掛け、共通の既定値では元の描画を維持する', () => {
    const scene = new Scene()
    const bone = _bone()
    addBone(scene, bone, 780, 0.22)
    addBone(scene, bone, 780, 0.26, 0.54)
    const weights = scene.children.map(m => {
      const { material } = m as Mesh<BufferGeometry, ShaderMaterial>
      return (material.uniforms.uChannel!.value as number[])[1]!
    })
    expect(weights[0]).toBe(1)
    expect(weights[0]! + weights[1]!).toBeCloseTo(0.22)
    expect(weights[2]).toBe(0.54)
    expect(weights[2]! + weights[3]!).toBeCloseTo(0.26 * 0.54)
    expect(DEFAULT_PARAMS.boneSmoothing).toBe(0)
    expect(DEFAULT_PARAMS.boneCompression).toBe(0)
    expect(CINE_PARAMS.boneSmoothing).toBeGreaterThan(0)
    expect(CINE_PARAMS.boneCompression).toBeGreaterThan(0)
  })
})
