import { describe, expect, it } from 'vitest'
import { sinusTongue, sinusUniforms } from '../spike/refluxCloud'

// 1 拍 800 ms。50 ms で駆出が始まり 350 ms で終わる。洞の量は 0.1 から駆出で 0.035 まで吸い出され、拡張期に 0.1 へ戻る
const _BEAT = 800
function stateAt(ms: number) {
  const t = ms % _BEAT
  const ejection = t < 50 ? 0 : Math.min(1, (t - 50) / 300)
  const pool =
    t < 50 ? 0.1 : t < 350 ? 0.1 - 0.065 * ejection : 0.035 + (0.065 * (t - 350)) / (_BEAT - 350)
  return {
    pool,
    poolBeforeEjection: 0.1,
    ejection,
    sinceEjectionMs: t < 350 ? 0 : t - 350
  }
}

describe('カスプの雲', () => {
  it('駆出の間は上へ伸び、駆出の後は消えていく', () => {
    expect(sinusTongue({ ejection: 0, sinceEjectionMs: 0 })).toEqual({ lift: 0, left: 0 })
    expect(sinusTongue({ ejection: 0.5, sinceEjectionMs: 0 }).left).toBe(1)
    expect(sinusTongue({ ejection: 1, sinceEjectionMs: 1000 }).left).toBe(0)
  })

  it('拍の切れ目と、吸い出された分が消え終わるところで跳ばない', () => {
    let before = sinusUniforms(stateAt(0), 0.6)
    const worst = { tear: 0, fill: 0, resident: 0, tongue: 0 }
    for (let ms = 1; ms <= 2 * _BEAT; ms++) {
      const now = sinusUniforms(stateAt(ms), 0.6)
      for (const key of ['tear', 'fill', 'resident', 'tongue'] as const)
        worst[key] = Math.max(worst[key], Math.abs(now[key] - before[key]))
      before = now
    }
    // 1 ms あたりの変化。段差があると、どれも 0.1 を超える
    expect(worst.tear).toBeLessThan(0.02)
    expect(worst.fill).toBeLessThan(0.01)
    expect(worst.resident).toBeLessThan(0.02)
    expect(worst.tongue).toBeLessThan(0.02)
  })

  it('拡張期はちぎれず、吸い出された分は残らない', () => {
    const diastole = sinusUniforms(stateAt(700), 0.6)
    expect(diastole.tear).toBe(0)
    expect(diastole.tongue).toBe(0)
  })
})
