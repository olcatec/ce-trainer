import { describe, expect, it } from 'vitest'
import { SweepTrace, valueToY } from '../sweep'

describe('SweepTrace', () => {
  it('書いていない点は描かない', () => {
    const trace = new SweepTrace(10, 2)
    trace.push(1)
    trace.push(2)
    expect(trace.visible(0)).toBe(true)
    expect(trace.visible(1)).toBe(true)
    expect(trace.visible(5)).toBe(false)
  })

  it('端まで来たら左から上書きし、書く位置の先は消去の帯にする', () => {
    const trace = new SweepTrace(10, 2)
    for (let i = 0; i < 13; i++) trace.push(i)
    expect(trace.head).toBe(3)
    expect(Array.from(trace.values.slice(0, 3))).toEqual([10, 11, 12])
    expect(trace.visible(2)).toBe(true)
    expect(trace.visible(3)).toBe(false)
    expect(trace.visible(4)).toBe(false)
    expect(trace.visible(5)).toBe(true)
  })
})

describe('valueToY', () => {
  it('範囲の下端は帯の下・上端は帯の上・外は端に止める', () => {
    expect(valueToY(0, 0, 40, 100)).toBe(100)
    expect(valueToY(40, 0, 40, 100)).toBe(0)
    expect(valueToY(10, 0, 40, 100)).toBe(75)
    expect(valueToY(-10, 0, 40, 100)).toBe(100)
    expect(valueToY(99, 0, 40, 100)).toBe(0)
  })
})
