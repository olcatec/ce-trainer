import { describe, expect, it } from 'vitest'
import { loopScale, LoopTrace } from '../loopTrace'

describe('ループの点', () => {
  it('呼吸の始まりで、今の呼吸を直前の呼吸に回す', () => {
    const trace = new LoopTrace()
    for (let i = 0; i < 10; i++) trace.push({ p: i, f: 10, v: i * 10 }, i === 0)
    expect(trace.current).toHaveLength(10)
    expect(trace.previous).toHaveLength(0)
    trace.push({ p: 5, f: 20, v: 0 }, true)
    expect(trace.previous).toHaveLength(10)
    expect(trace.current).toHaveLength(1)
    expect(trace.breaths).toBe(1)
  })

  it('1 呼吸にためる点は上限まで(無呼吸などで長いとき)', () => {
    const trace = new LoopTrace(100)
    for (let i = 0; i < 500; i++) trace.push({ p: 5, f: 0, v: 0 }, false)
    expect(trace.current).toHaveLength(100)
  })

  it('目盛りは点が収まる切りのよい数(最小の幅は持たせる)', () => {
    expect(loopScale([])).toEqual({ pMax: 20, vMin: 0, vMax: 300, fMax: 40 })
    const s = loopScale([
      { p: 27, f: -55, v: 480 },
      { p: 5, f: 60, v: -30 }
    ])
    expect(s).toEqual({ pMax: 30, vMin: -100, vMax: 500, fMax: 80 })
  })
})
