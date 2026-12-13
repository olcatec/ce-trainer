/**
 * PixiJS のキャンバス(VentScreen)を作り、配置・操作パネルの出し入れ・表示の幅に合わせる。
 * 作るまでに届いたフレームはためておき、作った後にまとめて流す。
 * canvas(2D)のコンテキストも GPU で描く端末では失われることがある(contextlost)。
 * 2D はブラウザが既定の動きで戻すので preventDefault しない(すると戻らない)
 */
import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { Translate } from '@/i18n'
import type { FrameMessage } from '@/sim/ventilator/protocol'
import type { ScreenLayout } from '@/sim/ventilator/screen/layout'
import { VentScreen } from '@/sim/ventilator/screen/VentScreen'
import type { SettingsSpec, View } from '@/sim/ventilator/types'

export function useVentScreen(
  canvas: Ref<HTMLCanvasElement | null>,
  layout: Ref<ScreenLayout>,
  showPanel: Ref<boolean>,
  t: Translate
) {
  const lost = ref(false)
  let _screen: VentScreen | null = null
  let _queued: FrameMessage[] = []
  let _channels = 7
  let _observer: ResizeObserver | null = null
  let _element: HTMLCanvasElement | null = null
  let _generation = 0

  const _onLost = () => (lost.value = true)
  const _onRestored = () => (lost.value = false)

  function _fit(): void {
    if (_screen && _element && _element.clientWidth > 0) _screen.fitTo(_element.clientWidth)
  }

  /** キャンバスに画面を作る(Worker の準備ができたとき)。作れなければ例外 */
  async function start(
    spec: SettingsSpec,
    channels: number,
    intervalMs: number,
    view: View
  ): Promise<void> {
    stop()
    const element = canvas.value
    if (!element) throw new Error('canvas')
    const generation = ++_generation
    _channels = channels
    const screen = await VentScreen.create(element, layout.value, showPanel.value, t, spec)
    if (generation !== _generation) {
      screen.destroy()
      return
    }
    _screen = screen
    screen.setSampleInterval(intervalMs)
    _element = element
    element.addEventListener('contextlost', _onLost)
    element.addEventListener('contextrestored', _onRestored)
    screen.setView(view)
    for (const frame of _queued) pushFrame(frame)
    _queued = []
    _observer = new ResizeObserver(_fit)
    _observer.observe(element)
    _fit()
  }

  function pushFrame(frame: FrameMessage): void {
    if (!_screen) {
      _queued.push(frame)
      return
    }
    _screen.pushSamples(frame.samples, _channels)
    _screen.setView(frame.view)
  }

  function setView(view: View): void {
    _screen?.setView(view)
  }

  function stop(): void {
    _generation++
    _observer?.disconnect()
    _observer = null
    _element?.removeEventListener('contextlost', _onLost)
    _element?.removeEventListener('contextrestored', _onRestored)
    _element = null
    _screen?.destroy()
    _screen = null
    _queued = []
    lost.value = false
  }

  watch(layout, next => {
    _screen?.setLayout(next)
    _fit()
  })
  watch(showPanel, show => {
    _screen?.setPanel(show)
    _fit()
  })

  onBeforeUnmount(stop)

  return { lost, start, pushFrame, setView, stop, fit: _fit }
}
