/**
 * 描画の試作の PixiJS のキャンバス(モニターと呼吸器の波形)。いつも描き続ける。
 * 「操作」のタブのときだけ、キャンバスを伸ばして操作パネルを描く。コンテキストの喪失と復帰を数える
 */
import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { RateMeter } from '@/sim/ventilator/spike/rateMeter'
import type { SpikeReport } from '@/sim/ventilator/spike/spikeReport'
import { VentSpikeScreen } from '@/sim/ventilator/spike/spikeScreen'

export function useSpikePixi(canvas: Ref<HTMLCanvasElement | null>, showPanel: Ref<boolean>) {
  const failed = ref('')
  const lostNow = ref(false)
  let _screen: VentSpikeScreen | null = null
  let _meter = new RateMeter(1000 / 60)
  let _lost = 0
  let _restored = 0
  let _observer: ResizeObserver | null = null
  let _disposed = false

  function _onLost(event: Event): void {
    // PixiJS も自分で戻そうとする。既定の動き(戻さない)を止めて、戻るのを待つ
    event.preventDefault()
    _lost++
    lostNow.value = true
  }

  function _onRestored(): void {
    _restored++
    lostNow.value = false
  }

  function _fit(): void {
    const element = canvas.value
    if (_screen && element && element.clientWidth > 0) _screen.fitTo(element.clientWidth)
  }

  /** 測り直す(数を 0 に戻す) */
  function reset(): void {
    _meter = new RateMeter(1000 / 60)
    _lost = 0
    _restored = 0
  }

  function report(now: number): SpikeReport['pixi'] & { current: number } {
    const info = _screen?.info() ?? { resolution: 0, width: 0, height: 0 }
    return {
      summary: _meter.summary(),
      current: _meter.current(now),
      lost: _lost,
      restored: _restored,
      ...info
    }
  }

  watch(showPanel, show => _screen?.setPanel(show))

  onMounted(async () => {
    const element = canvas.value
    if (!element) return
    element.addEventListener('webglcontextlost', _onLost)
    element.addEventListener('webglcontextrestored', _onRestored)
    try {
      const screen = await VentSpikeScreen.create(element, now => _meter.add(now))
      if (_disposed) {
        screen.destroy()
        return
      }
      _screen = screen
      screen.setPanel(showPanel.value)
      _observer = new ResizeObserver(_fit)
      _observer.observe(element)
      _fit()
    } catch (error) {
      failed.value = error instanceof Error ? error.message : String(error)
    }
  })

  onBeforeUnmount(() => {
    _disposed = true
    _observer?.disconnect()
    canvas.value?.removeEventListener('webglcontextlost', _onLost)
    canvas.value?.removeEventListener('webglcontextrestored', _onRestored)
    _screen?.destroy()
    _screen = null
  })

  return { failed, lostNow, reset, report }
}
