import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasRotatedWithTwoFingers, restoreRotationHint } from '@/components/cath/rotationHint'
import { startTwoFingerGesture } from '@/components/cath/twoFingerGesture'

const _point = (clientX: number, clientY = 0) => ({ clientX, clientY })

describe('冠動脈の 2 本指操作と回転案内', () => {
  const _write = vi.fn()
  beforeEach(() => {
    const values = new Map<string, string>()
    _write.mockClear().mockImplementation((key: string, value: string) => values.set(key, value))
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => values.get(key), setItem: _write })
    hasRotatedWithTwoFingers.value = false
  })
  afterEach(() => vi.unstubAllGlobals())

  it('指を置いただけ、ピンチだけ、角度が変わらない動きでは記録しない', () => {
    const angles = { lao: 90, cranial: 0 }
    const set = vi.fn()
    const move = startTwoFingerGesture(angles, _point(0), _point(80), () => ({ get: () => 1, set }))
    move(_point(0), _point(80))
    move(_point(-20), _point(100))
    expect(set).toHaveBeenLastCalledWith(1.5)
    move(_point(20), _point(100))
    expect(angles).toEqual({ lao: 90, cranial: 0 })
    expect(hasRotatedWithTwoFingers.value).toBe(false)
    expect(_write).not.toHaveBeenCalled()
  })

  it('角度が変わったら一度だけ記録し、同じタブの次の画面で復元する', () => {
    const angles = { lao: 0, cranial: 0 }
    const move = startTwoFingerGesture(angles, _point(0), _point(80), () => null)
    move(_point(20, -40), _point(100, -40))
    expect(angles).toEqual({ lao: 7, cranial: 14 })
    expect(hasRotatedWithTwoFingers.value).toBe(true)
    move(_point(40), _point(120))
    expect(_write).toHaveBeenCalledTimes(1)
    hasRotatedWithTwoFingers.value = false
    restoreRotationHint()
    expect(hasRotatedWithTwoFingers.value).toBe(true)
  })

  it('ストレージを使えなくてもその場で案内を消し、回転できる', () => {
    vi.stubGlobal('sessionStorage', undefined)
    restoreRotationHint()
    const angles = { lao: 0, cranial: 0 }
    const move = startTwoFingerGesture(angles, _point(0), _point(80), () => null)
    move(_point(-20), _point(60))
    expect(angles.lao).toBe(-7)
    expect(hasRotatedWithTwoFingers.value).toBe(true)
  })
})
