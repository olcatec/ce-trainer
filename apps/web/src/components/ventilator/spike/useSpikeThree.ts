/**
 * 描画の試作の three.js のレンダラー(1 つ)。30 fps までで、3D のタブ(機器・患者)が見えている間だけ描く。
 * 方式 A(keep): キャンバスとレンダラーを作ったまま、タブを離れたら描くのを止めるだけ。
 * 方式 B(discard): タブを離れたらレンダラーを捨てて(forceContextLoss)キャンバスも外す。戻ったら新しいキャンバスで作り直す
 * (コンテキストを手放したキャンバスからは、新しいコンテキストを取れないため)。
 * 方式 C・D・E: A と同じく作ったまま止める。allowed が true になる(PixiJS を止める・作り直すのが済む)まで作らない。
 * コンテキストを失ったら止めて数え、戻るのを待つ(心カテの useCathScene と同じ扱い)。
 *
 * 診断: 作る前に別のキャンバスで webgl2・webgl を確かめる(方式 E は WebGL を three.js の 1 つにするため、
 * 作れなかったときだけ確かめる)。作れなければ、属性を変えて(ATTEMPTS の順に)
 * 新しいキャンバスで作り直す。それぞれの結果と webglcontextcreationerror の statusMessage を残す
 */
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import {
  BedsideScene,
  type BedsideOptions,
  type BedsideView
} from '@/sim/ventilator/spike/bedsideScene'
import { withGlSource } from '@/sim/ventilator/spike/glContextCounter'
import { RateMeter } from '@/sim/ventilator/spike/rateMeter'
import {
  probesBeforeThree,
  type SpikeMode,
  type SpikeReport,
  type ThreeAttempt
} from '@/sim/ventilator/spike/spikeReport'
import {
  contextStatus,
  describeError,
  probeWebgl,
  type WebglProbe
} from '@/sim/ventilator/spike/webglProbe'

const FPS = 30
/** 残す試しの数(方式 B で作り直しに失敗し続けても増えすぎないように) */
const MAX_ATTEMPTS_KEPT = 8

/** 作れなかったときに試す作り方(上から順に) */
const ATTEMPTS: Array<{ label: string; options: Omit<BedsideOptions, 'shadows'> }> = [
  { label: 'antialias:true', options: { antialias: true } },
  { label: 'antialias:false', options: { antialias: false } },
  {
    label: "antialias:false powerPreference:'low-power' failIfMajorPerformanceCaveat:false",
    options: { antialias: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: false }
  }
]

export type ThreeState = 'idle' | 'ready' | 'lost' | 'failed'

export function useSpikeThree(
  canvas: Ref<HTMLCanvasElement | null>,
  visible: Ref<boolean>,
  view: Ref<BedsideView>,
  mode: Ref<SpikeMode>,
  shadows: Ref<boolean>,
  allowed: Ref<boolean>
) {
  const state = ref<ThreeState>('idle')
  const reason = ref('')
  /** 変えると、新しいキャンバスを作らせる(方式 B で作り直すとき・方式を変えたとき・作り方を変えて試すとき) */
  const canvasKey = ref(0)
  /** キャンバスを置くか(B は見えている間だけ、ほかはいつも) */
  const placed = computed(() => mode.value !== 'discard' || visible.value)
  const attempts = ref<ThreeAttempt[]>([])
  const probe = ref<WebglProbe | null>(null)
  let _scene: BedsideScene | null = null
  let _element: HTMLCanvasElement | null = null
  /** 最後に作ろうとしたキャンバス(失敗したキャンバスで何度も試さないため) */
  let _tried: HTMLCanvasElement | null = null
  /** いま使う作り方(ATTEMPTS の番号)。成功したら作り直しでも同じものを使う */
  let _attempt = 0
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
    _tried = null
    if (state.value !== 'failed') state.value = 'idle'
  }

  /** 作り方の試しを最初からにする(方式・影を変えたとき) */
  function _restart(): void {
    _release()
    _attempt = 0
    attempts.value = []
    probe.value = null
    reason.value = ''
    state.value = 'idle'
    canvasKey.value++
  }

  function _record(attempt: ThreeAttempt): void {
    attempts.value = [...attempts.value, attempt].slice(-MAX_ATTEMPTS_KEPT)
  }

  function _create(element: HTMLCanvasElement): void {
    _tried = element
    if (!probe.value && probesBeforeThree(mode.value)) probe.value = probeWebgl()
    const { label, options } = ATTEMPTS[_attempt]!
    let status: string | null = null
    const onCreationError = (event: Event): void => {
      status = contextStatus(event)
    }
    element.addEventListener('webglcontextcreationerror', onCreationError)
    try {
      _scene = withGlSource(
        'three',
        () => new BedsideScene(element, { ...options, shadows: shadows.value })
      )
    } catch (error) {
      element.removeEventListener('webglcontextcreationerror', onCreationError)
      const message = describeError(error)
      if (!probe.value) probe.value = probeWebgl()
      _record({ label, ok: false, error: message, status })
      reason.value = message
      if (_attempt < ATTEMPTS.length - 1) {
        // 一度コンテキストを取ろうとしたキャンバスは属性を変えられないので、新しいキャンバスで次の作り方を試す
        _attempt++
        canvasKey.value++
        return
      }
      state.value = 'failed'
      return
    }
    element.removeEventListener('webglcontextcreationerror', onCreationError)
    _record({ label, ok: true, error: '', status })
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
    [canvas, allowed],
    ([element, ok]) => {
      if (element === _element || element === _tried) return
      if (_scene) _release()
      if (element && ok) _create(element)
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

  watch([mode, shadows], _restart)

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
      gpu: _gpu,
      shadows: shadows.value,
      reason: reason.value,
      attempts: attempts.value,
      probe: probe.value
    }
  }

  onBeforeUnmount(_release)

  return { state, reason, canvasKey, placed, reset, report }
}
