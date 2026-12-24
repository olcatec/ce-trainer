/** 波形・病室・検査で WebGL を 1 つだけ使う。視点が液晶に着いた後は Pixi で直接操作する。 */
import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { RendererUnavailableError, type RendererLender } from '@/sim/shared/xray/rendererLender'
import { BedsideScene } from '@/sim/ventilator/bedside/BedsideScene'
import { isScreen, type CameraView } from '@/sim/ventilator/bedside/views'
import type { Humidification } from '@/sim/ventilator/bedside/look'
import type { Site, View } from '@/sim/ventilator/types'

const _FPS = 30

export type Bedside3dState = 'idle' | 'ready' | 'lost' | 'failed'

export interface Bedside3dInputs {
  sex: 'male' | 'female'
  frame: Ref<HTMLElement | null>
  active: Ref<boolean>
  target: Ref<CameraView>
  source: Ref<HTMLCanvasElement | null>
  images: Ref<Record<number, string>>
  failed: Ref<boolean>
  view: Ref<View | null>
  humidification: Ref<Humidification>
  selected: Ref<Site | null>
  /** レンダラーを貸す相手(検査のレントゲン)。省くと貸さない */
  lender?: RendererLender
}

export function useBedside3d(canvas: Ref<HTMLCanvasElement | null>, inputs: Bedside3dInputs) {
  const state = ref<Bedside3dState>('idle')
  const settled = ref<CameraView | null>(null)
  const blur = ref(false)
  const landscape = ref(false)
  /** 指・マウスでカメラを動かした(「視点を戻す」を出す) */
  const moved = ref(false)
  let _departing = false
  let _dirty = true
  let _scene: BedsideScene | null = null
  let _element: HTMLCanvasElement | null = null
  let _observer: ResizeObserver | null = null
  let _raf = 0
  let _lastAt = -Infinity

  function _tick(now: number): void {
    _raf = requestAnimationFrame(_tick)
    if (!_scene || !inputs.active.value || state.value !== 'ready') return
    if (now - _lastAt < 1000 / _FPS - 1) return
    if (
      !_dirty &&
      settled.value === inputs.target.value &&
      (settled.value === 'control' || settled.value === 'monitor')
    )
      return
    _lastAt = now
    _dirty = false
    const progress = _scene.render(now / 1000, inputs.source.value)
    moved.value = _scene.freeMoved
    blur.value =
      (progress < 0.31 && _departing) ||
      (progress > 0.68 && progress < 1 && isScreen(inputs.target.value))
    // ぼけてから Pixi の切り出し範囲を替える。縦長の設定画面を離れるときも同じ。
    if (progress === 1) settled.value = inputs.target.value
    else if (progress >= 0.18) settled.value = null
  }

  function _onLost(event: Event): void {
    // 既定の動き(戻さない)を止めて、戻るのを待つ
    event.preventDefault()
    state.value = 'lost'
    if (_scene) inputs.lender?.revoke(_scene.renderer)
    blur.value = false
  }

  function _onRestored(): void {
    state.value = 'ready'
    _lastAt = -Infinity
    if (_scene) {
      _scene.restore()
      _dirty = true
      inputs.lender?.lend(_scene.renderer)
    }
  }

  function _fit(): void {
    _dirty = true
    if (!_scene || !_element) return
    const { clientWidth, clientHeight } = _element
    // compact の操作面より筐体の液晶のほうが横に広がる場合は wide を使う。
    landscape.value = clientWidth > clientHeight * 1.19
    const frame = inputs.frame.value
    _scene.resize(
      clientWidth,
      clientHeight,
      frame
        ? {
            x: frame.offsetLeft,
            y: frame.offsetTop,
            width: frame.offsetWidth,
            height: frame.offsetHeight
          }
        : undefined
    )
  }

  function _release(): void {
    cancelAnimationFrame(_raf)
    _raf = 0
    _observer?.disconnect()
    _observer = null
    // 自分から手放す喪失は知らせないよう、先に聞くのをやめる
    _element?.removeEventListener('webglcontextlost', _onLost)
    _element?.removeEventListener('webglcontextrestored', _onRestored)
    if (_scene) inputs.lender?.revoke(_scene.renderer)
    _scene?.dispose(true)
    _scene = null
    _element = null
    if (state.value !== 'failed') state.value = 'idle'
  }

  function _create(element: HTMLCanvasElement): void {
    try {
      _scene = new BedsideScene(element, inputs.sex)
    } catch (error) {
      state.value = 'failed'
      // 貸せないことを借り手(レントゲン)に知らせる(待ち続けないように)
      inputs.lender?.fail(
        new RendererUnavailableError(error instanceof Error ? error.message : String(error))
      )
      return
    }
    _element = element
    element.addEventListener('webglcontextlost', _onLost)
    element.addEventListener('webglcontextrestored', _onRestored)
    _sync()
    _scene.move(inputs.target.value, false)
    _scene.select(inputs.selected.value)
    _observer = new ResizeObserver(_fit)
    _observer.observe(element)
    if (inputs.frame.value) _observer.observe(inputs.frame.value)
    _fit()
    state.value = 'ready'
    _lastAt = -Infinity
    _raf = requestAnimationFrame(_tick)
    inputs.lender?.lend(_scene.renderer)
  }

  /** 届いた波形(人形の呼吸の動き) */
  function pushSamples(samples: Float32Array, channels: number): void {
    _scene?.pushSamples(samples, channels)
  }

  function pick(x: number, y: number) {
    return state.value === 'ready' ? _scene?.pick(x, y) : undefined
  }

  function _sync(): void {
    _scene?.setView(
      inputs.view.value,
      inputs.humidification.value,
      inputs.images.value,
      inputs.failed.value
    )
  }

  watch(
    canvas,
    element => {
      if (element === _element) return
      _release()
      if (element) _create(element)
    },
    { immediate: true, flush: 'post' }
  )

  watch(inputs.target, (next, previous) => {
    const animate =
      next !== 'overview' &&
      previous !== 'overview' &&
      settled.value !== next &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    _departing = animate && (blur.value || (!!settled.value && isScreen(settled.value)))
    blur.value = _departing
    if (!_departing) settled.value = null
    _scene?.move(next, animate)
    _lastAt = -Infinity
    _dirty = true
  })
  watch([inputs.view, inputs.humidification, inputs.images, inputs.failed], ([view], [prev]) => {
    if (view?.power !== prev?.power) _dirty = true
    _sync()
  })
  watch(inputs.selected, site => _scene?.select(site))

  // 見えるようになったら、大きさを測り直してすぐ描く
  watch(inputs.active, now => {
    if (!now) return
    _lastAt = -Infinity
    requestAnimationFrame(_fit)
  })

  onBeforeUnmount(_release)

  /** 今の視点の決まった位置へ戻す */
  function resetView(): void {
    _scene?.resetView()
    _lastAt = -Infinity
    _dirty = true
  }

  return { state, settled, blur, landscape, moved, pushSamples, pick, resetView }
}
