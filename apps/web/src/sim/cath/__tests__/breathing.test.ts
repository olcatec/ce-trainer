import { describe, expect, it } from 'vitest'
import { fitDiaphragm } from '@/sim/cath/anatomy/diaphragm'
import { breathePoints, breathWeights, HEART_FLOOR_SHARE } from '@/sim/cath/anatomy/lungBreath'
import type { Cavity } from '@/sim/cath/anatomy/lungs'

/** 4 mm の柱が 60 × 60(x, y = 0〜236 mm)。肺は z = 0(横隔膜)から 200(肺尖)まで */
function _cavity(): Cavity {
  const nx = 60
  const ny = 60
  return {
    x0: 0,
    y0: 0,
    nx,
    ny,
    stepMm: 4,
    top: new Array<number>(nx * ny).fill(200),
    bottom: new Array<number>(nx * ny).fill(0),
    midlineX: 118
  }
}

/** 心臓の下面: 中ほど(x, y = 100〜140)に、高さ floor の平らな面の頂点と、その上の頂点 */
function _heart(floor: number): Float32Array {
  const v: number[] = []
  for (let x = 100; x <= 140; x += 4) {
    for (let y = 100; y <= 140; y += 4) v.push(x, y, floor, x, y, floor + 60)
  }
  return new Float32Array(v)
}

const _k = (c: Cavity, x: number, y: number) =>
  Math.round(y / c.stepMm) * c.nx + Math.round(x / c.stepMm)

describe('横隔膜を心臓の下面に合わせる', () => {
  it('横隔膜の深い穴を補い、広い傾斜と胸壁の外の空の柱を保つ', () => {
    const c = _cavity()
    // 左右に 1 mm / 柱の傾き。3 × 3 本だけ約 150 mm 低い。
    c.bottom = c.bottom.map((_, k) => (k % c.nx) - 60)
    for (let x = 36; x <= 44; x += 4)
      for (let y = 36; y <= 44; y += 4) c.bottom[_k(c, x, y)]! -= 150
    const empty = _k(c, 20, 80)
    c.top[empty] = c.bottom[empty] = 0
    const fit = fitDiaphragm(c, new Float32Array())
    expect(fit.bottom[_k(c, 40, 40)]).toBeCloseTo(-50, 0)
    expect(fit.bottom[_k(c, 80, 40)]).toBeCloseTo(-40, 2)
    expect(fit.bottom[empty]).toBe(0)
    expect(fit.bottom[_k(c, 24, 80)]).toBeCloseTo(-54, 0)
    expect(c.bottom[_k(c, 40, 40)]).toBe(-200)
  })

  it('心膜のそばでも胸腔の外には肺を作らない', () => {
    const c = _cavity()
    const gap = _k(c, 120, 120)
    c.top[gap] = c.bottom[gap] = 0
    const fit = fitDiaphragm(c, _heart(-10))
    expect(fit.bottom[gap]).toBe(0)
    expect(fit.nearHeart[gap]).toBe(0)
    expect(fit.bottom[_k(c, 124, 120)]).toBeLessThan(-8)
  })

  it('心臓が横隔膜から浮いていたら、心臓の下では横隔膜を床まで上げ、離れた所は変えない', () => {
    const c = _cavity()
    const fit = fitDiaphragm(c, _heart(20))
    expect(fit.bottom[_k(c, 120, 120)]).toBeCloseTo(20, 0)
    expect(fit.nearHeart[_k(c, 120, 120)]).toBeGreaterThan(0.95)
    expect(fit.bottom[_k(c, 20, 20)]).toBeCloseTo(0, 3)
    expect(fit.nearHeart[_k(c, 20, 20)]).toBe(0)
    // 床のまわりは、なめらかに戻る(段にならない)
    const edge = fit.bottom[_k(c, 160, 120)]!
    expect(edge).toBeGreaterThan(0)
    expect(edge).toBeLessThan(20)
  })

  it('心臓が横隔膜より下へ出ていたら、心臓の下で横隔膜を下げる', () => {
    const c = _cavity()
    const fit = fitDiaphragm(c, _heart(-10))
    expect(fit.bottom[_k(c, 120, 120)]).toBeCloseTo(-10, 0)
  })
})

describe('呼吸で肺を動かす', () => {
  it('肺尖は動かず、横隔膜の所は横隔膜と同じだけ、心臓の下では心臓の割合だけ下がる', () => {
    const c = _cavity()
    const fit = fitDiaphragm(c, _heart(0))
    const points = new Float32Array([20, 20, 200, 20, 20, 0, 20, 20, 100, 120, 120, 0])
    const weights = breathWeights(c, fit, points, 3)
    expect(weights[0]).toBeCloseTo(0, 5)
    expect(weights[1]).toBeCloseTo(1, 5)
    expect(weights[2]).toBeCloseTo(0.5, 5)
    expect(weights[3]).toBeCloseTo(HEART_FLOOR_SHARE, 1)
    const out = new Float32Array(points.length)
    breathePoints(points, weights, 3, 15, out)
    expect(out[5]).toBeCloseTo(-15, 5)
    expect(out[2]).toBeCloseTo(200, 5)
    // x と y は変えない
    expect(out[3]).toBe(20)
    expect(out[4]).toBe(20)
  })
})
