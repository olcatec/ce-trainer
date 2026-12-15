/**
 * PixiJS のキャンバス(VentScreen)を作り、配置・操作パネルの出し入れ・表示の幅に合わせる。
 * 操作パネルの状態(PanelModel)もここで作り、キャンバスと DOM の操作(VentDomControls)で分け合う。
 * HR・ART・SpO2・EtCO2 の上下限はモニタの窓の状態(MonitorAlarmModel)で扱い、操作パネルには出さない(2026-12-15 オーナー指示)。
 * 操作パネルの「設定」「アラーム」を開いている間(open)は、波形を低くしてパネルを広くする配置にする
 * (キャンバスの高さも替わるので、縦横比 aspect を VentStage.vue に返す)。
 * 作るまでに届いたフレームはためておき、作った後にまとめて流す。
 * canvas(2D)のコンテキストも GPU で描く端末では失われることがある(contextlost)。
 * 2D はブラウザが既定の動きで戻すので preventDefault しない(すると戻らない)
 */
import { computed, onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue'
import type { Translate } from '@/i18n'
import type { FrameMessage } from '@/sim/ventilator/protocol'
import { canvasHeight, ventLayout, type ScreenLayout } from '@/sim/ventilator/screen/layout'
import { MonitorAlarmModel, splitAlarmSpec } from '@/sim/ventilator/screen/monitorAlarms'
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
  /** モニタの上下限の窓の状態と、変わるたびに増える数 */
  const monitorPanel = shallowRef<MonitorAlarmModel | null>(null)
  const monitorVersion = ref(0)
  const view = shallowRef<View | null>(null)
  let _screen: VentScreen | null = null
  let _queued: FrameMessage[] = []
  let _channels = 7
  let _observer: ResizeObserver | null = null
  let _element: HTMLCanvasElement | null = null
  let _generation = 0
  let _offPanel: (() => void) | null = null
  let _offMonitor: (() => void) | null = null

  /** 「設定」「アラーム」の区画を開いている(パネルを作る前は既定の「設定」) */
  const open = computed(() => {
    void panelVersion.value
    return (panel.value?.open ?? true) && showPanel.value
  })
  /** キャンバスの縦横比(CSS の aspect-ratio。layout.ts の幅と高さ) */
  const aspect = computed(
    () =>
      `${ventLayout(layout.value).width} / ${canvasHeight(layout.value, showPanel.value, open.value)}`
  )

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
    const model = new PanelModel(splitAlarmSpec(spec).ventilator, send)
    model.sync(first)
    const monitorModel = new MonitorAlarmModel(spec, send)
    monitorModel.sync(first)
    const screen = await VentScreen.create(
      element,
      layout.value,
      showPanel.value,
      model.open && showPanel.value,
      t,
      model,
      monitorModel
    )
    if (generation !== _generation) {
      screen.destroy()
      return
    }
    _screen = screen
    panel.value = model
    _offPanel = model.onChange(() => (panelVersion.value = model.version))
    monitorPanel.value = monitorModel
    _offMonitor = monitorModel.onChange(() => (monitorVersion.value = monitorModel.version))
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
    _screen.pushSamples(frame.samples, _channels, frame.events, frame.tick)
    setView(frame.view)
  }

  function setView(next: View): void {
    view.value = next
    _screen?.setView(next)
    monitorPanel.value?.sync(next)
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
    _offMonitor?.()
    _offMonitor = null
    monitorPanel.value = null
    _screen?.destroy()
    _screen = null
    panel.value = null
    _queued = []
    lost.value = false
  }

  watch(layout, next => {
    _screen?.setLayout(next)
    _fit()
  })
  // 区画を開いた・閉じた(キャンバスの中の押した知らせが済んでから作り直す。watch は後で走る)
  watch(open, next => {
    _screen?.setOpen(next)
    _fit()
  })
  watch(showPanel, show => {
    _screen?.setPanel(show)
    _fit()
  })

  onBeforeUnmount(stop)

  return {
    lost,
    panel,
    panelVersion,
    monitorPanel,
    monitorVersion,
    view,
    aspect,
    start,
    pushFrame,
    setView,
    stop,
    fit: _fit
  }
}
