import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useVentFullscreen } from '@/components/ventilator/useVentFullscreen'

vi.mock('@/components/pacemaker/useImmersive', () => ({
  useImmersive: () => {
    const active = ref(false)
    return {
      active,
      shouldAutoEnter: () => false,
      enter: () => {
        active.value = true
      },
      exit: () => {
        active.value = false
      }
    }
  }
}))

afterEach(() => vi.unstubAllGlobals())

describe('人工呼吸器の全画面', () => {
  it.each([
    [390, 844, 0, true],
    [844, 390, 5, true],
    [844, 390, 0, false],
    [1024, 580, 5, false]
  ] as const)(
    'ポインターが細かい端末でも幅とタッチを考慮する %dx%d touch=%d',
    (width, height, touches, expected) => {
      vi.stubGlobal('innerWidth', width)
      vi.stubGlobal('innerHeight', height)
      vi.stubGlobal('navigator', { maxTouchPoints: touches })
      const view = useVentFullscreen(vi.fn())
      view.start()
      expect(view.active.value).toBe(expected)
      expect(view.playClass.value.includes('fixed')).toBe(expected)
    }
  )

  it('所見から戻ると直前の全画面設定を復元し、手動の解除も尊重する', async () => {
    const view = useVentFullscreen(vi.fn())
    await view.enter()
    view.leavePlay()
    expect(view.active.value).toBe(false)
    view.resume()
    expect(view.active.value).toBe(true)
    await view.exit()
    view.leavePlay()
    view.resume()
    expect(view.active.value).toBe(false)
  })
})
