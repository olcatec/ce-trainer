/**
 * 描画の試作の PixiJS のキャンバス(モニターと呼吸器の波形)。いつも描き続ける。
 * 「操作」のタブのときだけ、キャンバスを伸ばして操作パネルを描く。コンテキストの喪失と復帰を数える。
 * 切り分けのため、作り方(config)を変えると作り直す: auto は PixiJS の既定の順、webgl は WebGL に固定、
 * off は止める(アプリを destroy して、キャンバスは呼ぶ側が外す)。settled は、いまの config で作り終えた(止め終えた)か
 */
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { RateMeter } from '@/sim/ventilator/spike/rateMeter'
import type { PixiConfig, SpikeReport } from '@/sim/ventilator/spike/spikeReport'
import { VentSpikeScreen } from '@/sim/ventilator/spike/spikeScreen'
import { describeError } from '@/sim/ventilator/spike/webglProbe'

export function useSpikePixi(
  canvas: Ref<HTMLCanvasElement | null>,
  showPanel: Ref<boolean>,
  config: Ref<PixiConfig>
) {
  const failed = ref('')
  const lostNow = ref(false)
  /** 作り終えた(止め終えた)ときの config。いまの config と同じなら済んでいる */
  const _settledFor = ref<PixiConfig | null>(null)
  const settled = computed(() => _settledFor.value === config.value)
  let _screen: VentSpikeScreen | null = null
  let _element: HTMLCanvasElement | null = null
  let _meter = new RateMeter(1000 / 60)
  let _lost = 0
  let _restored = 0
  let _observer: ResizeObserver | null = null
  /** 作るたびに増やす(待っている間に作り直しになったら、古い方を捨てる) */
  let _generation = 0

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
      ...info,
      config: config.value,
      renderer: _screen?.rendererInfo() ?? '',
      failed: failed.value
    }
  }

  /** 片付ける(PixiJS の destroy はコンテキストも手放す) */
  function _destroy(): void {
    _generation++
    _observer?.disconnect()
    _observer = null
    _element?.removeEventListener('webglcontextlost', _onLost)
    _element?.removeEventListener('webglcontextrestored', _onRestored)
    _screen?.destroy()
    _screen = null
    _element = null
    lostNow.value = false
  }

  async function _create(element: HTMLCanvasElement, target: PixiConfig): Promise<void> {
    const generation = ++_generation
    _element = element
    failed.value = ''
    element.addEventListener('webglcontextlost', _onLost)
    element.addEventListener('webglcontextrestored', _onRestored)
    try {
      const screen = await VentSpikeScreen.create(
        element,
        now => _meter.add(now),
        target === 'webgl' ? 'webgl' : undefined
      )
      if (generation !== _generation) {
        screen.destroy()
        return
      }
      _screen = screen
      screen.setPanel(showPanel.value)
      _observer = new ResizeObserver(_fit)
      _observer.observe(element)
      _fit()
    } catch (error) {
      if (generation !== _generation) return
      failed.value = describeError(error)
    }
    _settledFor.value = target
  }

  watch(showPanel, show => _screen?.setPanel(show))

  watch(
    [canvas, config],
    ([element, target]) => {
      if (element === _element && _settledFor.value === target) return
      _destroy()
      _settledFor.value = null
      if (target === 'off') _settledFor.value = 'off'
      else if (element) void _create(element, target)
    },
    { immediate: true, flush: 'post' }
  )

  onBeforeUnmount(_destroy)

  return { failed, lostNow, settled, reset, report }
}
