/**
 * PixiJS のキャンバス(VentScreen)を作り、配置・操作パネルの出し入れ・表示の幅に合わせる。
 * 操作パネルの状態(PanelModel)もここで作り、キャンバスと DOM の操作(VentDomControls)で分け合う。
 * 作るまでに届いたフレームはためておき、作った後にまとめて流す。
 * canvas(2D)のコンテキストも GPU で描く端末では失われることがある(contextlost)。
 * 2D はブラウザが既定の動きで戻すので preventDefault しない(すると戻らない)
 */
import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import type { Translate } from '@/i18n'
import type { FrameMessage } from '@/sim/ventilator/protocol'
import type { ScreenLayout } from '@/sim/ventilator/screen/layout'
import { PanelModel } from '@/sim/ventilator/screen/panelModel'
import type { SendCommand } from '@/sim/ventilator/screen/panelRunner'
import { VentScreen } from '@/sim/ventilator/screen/VentScreen'
import type { SettingsSpec, View } from '@/sim/ventilator/types'

export function useVentScreen(
  canvas: Ref<HTMLCanvasElement | null>,
  layout: Ref<ScreenLayout>,
  showPanel: Ref<boolean>,
  t: Translate,
  send: SendCommand
) {
  const lost = ref(false)
  /** 操作パネルの状態と、変わるたびに増える数(DOM の操作の描き直し) */
  const panel = shallowRef<PanelModel | null>(null)
  const panelVersion = ref(0)
  const view = shallowRef<View | null>(null)
  let _screen: VentScreen | null = null
  let _queued: FrameMessage[] = []
  let _channels = 7
  let _observer: ResizeObserver | null = null
  let _element: HTMLCanvasElement | null = null
  let _generation = 0
  let _offPanel: (() => void) | null = null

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
    first: View
  ): Promise<void> {
    stop()
    const element = canvas.value
    if (!element) throw new Error('canvas')
    const generation = ++_generation
    _channels = channels
    const model = new PanelModel(spec, send)
    model.sync(first)
    // PC は 1 つにまとめた区画(確定・取消が設定とアラームをまたぐ)
    model.setCombined(layout.value === 'wide')
    const screen = await VentScreen.create(element, layout.value, showPanel.value, t, model)
    if (generation !== _generation) {
      screen.destroy()
      return
    }
    _screen = screen
    panel.value = model
    _offPanel = model.onChange(() => (panelVersion.value = model.version))
    screen.setSampleInterval(intervalMs)
    _element = element
    element.addEventListener('contextlost', _onLost)
    element.addEventListener('contextrestored', _onRestored)
    setView(first)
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
    setView(frame.view)
  }

  function setView(next: View): void {
    view.value = next
    _screen?.setView(next)
  }

  function stop(): void {
    _generation++
    _observer?.disconnect()
    _observer = null
    _element?.removeEventListener('contextlost', _onLost)
    _element?.removeEventListener('contextrestored', _onRestored)
    _element = null
    _offPanel?.()
    _offPanel = null
    _screen?.destroy()
    _screen = null
    panel.value = null
    _queued = []
    lost.value = false
  }

  watch(layout, next => {
    panel.value?.setCombined(next === 'wide')
    _screen?.setLayout(next)
    _fit()
  })
  watch(showPanel, show => {
    _screen?.setPanel(show)
    _fit()
  })

  onBeforeUnmount(stop)

  return { lost, panel, panelVersion, view, start, pushFrame, setView, stop, fit: _fit }
}
