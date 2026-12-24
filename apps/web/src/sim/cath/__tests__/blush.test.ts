import { describe, expect, it } from 'vitest'
import { tissueCurve } from '../spike/blushLayer'
import { venousCurve } from '../spike/veinLayer'

const STEP = 20

describe('心筋の染まり(blush)の濃さ', () => {
  it('入口が一定なら、同じ濃さに落ち着く', () => {
    const tissue = tissueCurve(new Float32Array(1000).fill(1), STEP)
    expect(tissue[0]).toBeLessThan(0.1)
    expect(tissue[999]).toBeCloseTo(1, 2)
  })

  it('短い注入では、入口より遅れて淡く染まり、静脈より先にゆっくり消える', () => {
    // 0〜3 秒に注入
    const inlet = Float32Array.from({ length: 500 }, (_, i) => (i * STEP < 3000 ? 1 : 0))
    const tissue = tissueCurve(inlet, STEP)
    const venous = venousCurve(inlet, STEP)
    const peak = (curve: Float32Array) => curve.indexOf(Math.max(...curve)) * STEP
    expect(Math.max(...tissue)).toBeLessThan(1)
    expect(peak(tissue)).toBeGreaterThanOrEqual(3000 - STEP)
    // 注入が終わってから 2 秒後にも残っていて、8 秒後にはほとんど消えている
    expect(tissue[5000 / STEP]!).toBeGreaterThan(0.1)
    expect(tissue[9900 / STEP]!).toBeLessThan(0.05)
    // 心筋の中の量は、出ていった静脈の量より先に増える
    expect(peak(tissue)).toBeLessThanOrEqual(peak(venous))
  })
})
