/**
 * 描画の試作の three.js のレンダラー(1 つ)。30 fps までで、3D のタブ(機器・患者)が見えている間だけ描く。
 * 方式 A(keep): キャンバスとレンダラーを作ったまま、タブを離れたら描くのを止めるだけ。
 * 方式 B(discard): タブを離れたらレンダラーを捨てて(forceContextLoss)キャンバスも外す。戻ったら新しいキャンバスで作り直す
 * (コンテキストを手放したキャンバスからは、新しいコンテキストを取れないため)。
 * コンテキストを失ったら止めて数え、戻るのを待つ(心カテの useCathScene と同じ扱い)
 */
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { BedsideScene, type BedsideView } from '@/sim/ventilator/spike/bedsideScene'
import { RateMeter } from '@/sim/ventilator/spike/rateMeter'
import type { SpikeMode, SpikeReport } from '@/sim/ventilator/spike/spikeReport'

const FPS = 30

export type ThreeState = 'idle' | 'ready' | 'lost' | 'failed'

export function useSpikeThree(
  canvas: Ref<HTMLCanvasElement | null>,
  visible: Ref<boolean>,
  view: Ref<BedsideView>,
  mode: Ref<SpikeMode>
) {
  const state = ref<ThreeState>('idle')
  const reason = ref('')
  /** 変えると、新しいキャンバスを作らせる(方式 B で作り直すとき・方式を変えたとき) */
  const canvasKey = ref(0)
  /** キャンバスを置くか(A はいつも、B は見えている間だけ) */
  const placed = computed(() => mode.value === 'keep' || visible.value)
  let _scene: BedsideScene | null = null
  let _element: HTMLCanvasElement | null = null
  let _observer: ResizeObserver | null = null
  let _raf = 0
  let _lastAt = -Infinity
  let _meter = new RateMeter(1000 / FPS)
  let _lost = 0
  let _restored = 0
  let _created = 0
  let _gpu = ''

  function _tick(now: number): void {
    _raf = requestAnimationFrame(_tick)
    if (!_scene || !visible.value || state.value !== 'ready') return
    if (now - _lastAt < 1000 / FPS - 1) return
    _lastAt = now
    _scene.render(now / 1000)
    _meter.add(now)
  }

  function _onLost(event: Event): void {
    event.preventDefault()
    _lost++
    state.value = 'lost'
  }

  function _onRestored(): void {
    _restored++
    state.value = 'ready'
  }

  function _fit(): void {
    if (_scene && _element) _scene.resize(_element.clientWidth, _element.clientHeight)
  }

  /** 片付ける。自分から手放す喪失は数えないよう、先に聞くのをやめる */
  function _release(): void {
    cancelAnimationFrame(_raf)
    _raf = 0
    _observer?.disconnect()
    _observer = null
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
    } catch (error) {
      reason.value = error instanceof Error ? error.message : String(error)
      state.value = 'failed'
      return
    }
    _element = element
    element.addEventListener('webglcontextlost', _onLost)
    element.addEventListener('webglcontextrestored', _onRestored)
    _created++
    _gpu = _scene.gpu()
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
      if (_scene) _release()
      if (element) _create(element)
    },
    { immediate: true, flush: 'post' }
  )

  // 方式 B: タブを離れたら、キャンバスが外れる前に捨てる
  watch(visible, now => {
    _lastAt = -Infinity
    if (now || mode.value !== 'discard') return
    _release()
    canvasKey.value++
  })

  watch(mode, () => {
    _release()
    canvasKey.value++
  })

  watch(view, next => _scene?.setView(next))

  /** 測り直す(数を 0 に戻す) */
  function reset(): void {
    _meter = new RateMeter(1000 / FPS)
    _lost = 0
    _restored = 0
    _created = _scene ? 1 : 0
  }

  function report(now: number): SpikeReport['three'] & { current: number } {
    return {
      summary: _meter.summary(),
      current: _meter.current(now),
      lost: _lost,
      restored: _restored,
      created: _created,
      gpu: _gpu
    }
  }

  onBeforeUnmount(_release)

  return { state, reason, canvasKey, placed, reset, report }
}
