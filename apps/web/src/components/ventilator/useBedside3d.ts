/**
 * ベッドサイドの 3D(three.js のレンダラー 1 つ。ページの WebGL はこれだけ)。
 * 30 fps までで、見えている間(active)だけ描く。見えないときは描くのを止めるだけで、コンテキストは捨てない
 * (docs/specs/ventilator-screen.md「描画の仕組み」)。コンテキストを失ったら止めて知らせ、戻ったら描き直す
 * (心カテの useCathScene と同じ扱い)。捨てるときは forceContextLoss でコンテキストも手放す。
 * 場面は sim/ventilator/bedside/BedsideScene(PC は 2 つの視点をシザーで上下に、スマホは 1 つの視点)。
 * レンダラーは lender で検査のレントゲンに貸す(作ったら貸し、失ったら・捨てるときは貸すのをやめ、戻ったらまた貸す。
 * 新しいコンテキストは作らない。sim/shared/xray/rendererLender.ts)。キャンバスは v-show で隠れていても残るので、
 * スマホで 3D のタブを開いていなくてもレンダラーはある(描くのを止めているだけ)
 */
import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { RendererUnavailableError, type RendererLender } from '@/sim/shared/xray/rendererLender'
import { BedsideScene, type BedsideLayout } from '@/sim/ventilator/bedside/BedsideScene'
import type { Humidification } from '@/sim/ventilator/bedside/look'
import type { Site, View } from '@/sim/ventilator/types'

const _FPS = 30

export type Bedside3dState = 'idle' | 'ready' | 'lost' | 'failed'

export interface Bedside3dInputs {
  active: Ref<boolean>
  layout: Ref<BedsideLayout>
  view: Ref<View | null>
  humidification: Ref<Humidification>
  selected: Ref<Site | null>
  /** レンダラーを貸す相手(検査のレントゲン)。省くと貸さない */
  lender?: RendererLender
}

export function useBedside3d(canvas: Ref<HTMLCanvasElement | null>, inputs: Bedside3dInputs) {
  const state = ref<Bedside3dState>('idle')
  let _scene: BedsideScene | null = null
  let _element: HTMLCanvasElement | null = null
  let _observer: ResizeObserver | null = null
  let _raf = 0
  let _lastAt = -Infinity

  function _tick(now: number): void {
    _raf = requestAnimationFrame(_tick)
    if (!_scene || !inputs.active.value || state.value !== 'ready') return
    if (now - _lastAt < 1000 / _FPS - 1) return
    _lastAt = now
    _scene.render(now / 1000)
  }

  function _onLost(event: Event): void {
    // 既定の動き(戻さない)を止めて、戻るのを待つ
    event.preventDefault()
    state.value = 'lost'
    if (_scene) inputs.lender?.revoke(_scene.renderer)
  }

  function _onRestored(): void {
    state.value = 'ready'
    _lastAt = -Infinity
    if (_scene) inputs.lender?.lend(_scene.renderer)
  }

  function _fit(): void {
    if (_scene && _element) _scene.resize(_element.clientWidth, _element.clientHeight)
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
      _scene = new BedsideScene(element)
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
    _scene.setLayout(inputs.layout.value)
    _scene.setView(inputs.view.value, inputs.humidification.value)
    _scene.select(inputs.selected.value)
    _observer = new ResizeObserver(_fit)
    _observer.observe(element)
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

  /** キャンバスの上の点(css px)に近い点検の場所 */
  function pick(x: number, y: number): Site | null {
    return _scene?.pick(x, y) ?? null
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

  watch(inputs.layout, next => {
    _scene?.setLayout(next)
    _lastAt = -Infinity
    requestAnimationFrame(_fit)
  })
  watch([inputs.view, inputs.humidification], ([view, humidification]) =>
    _scene?.setView(view, humidification)
  )
  watch(inputs.selected, site => _scene?.select(site))

  // 見えるようになったら、大きさを測り直してすぐ描く
  watch(inputs.active, now => {
    if (!now) return
    _lastAt = -Infinity
    requestAnimationFrame(_fit)
  })

  onBeforeUnmount(_release)

  return { state, pushSamples, pick }
}
