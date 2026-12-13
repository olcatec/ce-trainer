/**
 * ベッドサイドの 3D(three.js のレンダラー 1 つ。ページの WebGL はこれだけ)。
 * 30 fps までで、見えている間(active)だけ描く。見えないときは描くのを止めるだけで、コンテキストは捨てない
 * (docs/specs/ventilator-screen.md「描画の仕組み」)。コンテキストを失ったら止めて知らせ、戻ったら描き直す
 * (心カテの useCathScene と同じ扱い)。捨てるときは forceContextLoss でコンテキストも手放す。
 * 場面は骨組みの仮(試作の bedsideScene。手順 5 で患者の人形と呼吸器に置き換える)
 */
import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { BedsideScene, type BedsideView } from '@/sim/ventilator/spike/bedsideScene'

const _FPS = 30

export type Bedside3dState = 'idle' | 'ready' | 'lost' | 'failed'

export function useBedside3d(
  canvas: Ref<HTMLCanvasElement | null>,
  active: Ref<boolean>,
  view: Ref<BedsideView>
) {
  const state = ref<Bedside3dState>('idle')
  let _scene: BedsideScene | null = null
  let _element: HTMLCanvasElement | null = null
  let _observer: ResizeObserver | null = null
  let _raf = 0
  let _lastAt = -Infinity

  function _tick(now: number): void {
    _raf = requestAnimationFrame(_tick)
    if (!_scene || !active.value || state.value !== 'ready') return
    if (now - _lastAt < 1000 / _FPS - 1) return
    _lastAt = now
    _scene.render(now / 1000)
  }

  function _onLost(event: Event): void {
    // 既定の動き(戻さない)を止めて、戻るのを待つ
    event.preventDefault()
    state.value = 'lost'
  }

  function _onRestored(): void {
    state.value = 'ready'
    _lastAt = -Infinity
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
    _scene?.dispose(true)
    _scene = null
    _element = null
    if (state.value !== 'failed') state.value = 'idle'
  }

  function _create(element: HTMLCanvasElement): void {
    try {
      _scene = new BedsideScene(element)
    } catch {
      state.value = 'failed'
      return
    }
    _element = element
    element.addEventListener('webglcontextlost', _onLost)
    element.addEventListener('webglcontextrestored', _onRestored)
    _scene.setView(view.value)
    _observer = new ResizeObserver(_fit)
    _observer.observe(element)
    _fit()
    state.value = 'ready'
    _lastAt = -Infinity
    _raf = requestAnimationFrame(_tick)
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

  watch(view, next => {
    _scene?.setView(next)
    _lastAt = -Infinity
  })

  // 見えるようになったら、大きさを測り直してすぐ描く
  watch(active, now => {
    if (!now) return
    _lastAt = -Infinity
    requestAnimationFrame(_fit)
  })

  onBeforeUnmount(_release)

  return { state }
}
