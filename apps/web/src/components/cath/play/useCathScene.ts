/**
 * 心カテの造影を 15 fps で繰り返す。見直しやバーチャル冠動脈では止めたまま角度を変えられる。
 * 角度が変わったら明るさを測り直す(自動露出。動かしている間は 0.35 秒に 1 回まで)。
 * どの冠動脈を、どの方向で見たかを ViewLog に残す(採点に使う)。
 * WebGL のコンテキストを失ったら止めて知らせ、戻ったら描き直す。
 * renderer は、ほかの 3D(C アーム・冠動脈の 3D)が借りて描くためのもの(コンテキストを増やさない)。
 * setDoc で冠動脈の木(走行・病変)を替えられる(「バーチャル冠動脈」)。
 * options.marks が真のあいだは、造影している側の区域の番号の位置(marks)を、角度・寝台位置・冠動脈・木が変わるたびに出す。
 * options.second を渡すと、同じ造影を別の角度でも 2D のキャンバスに描く(心カテクイック判定の 2 方向。2026-12-17)。
 * WebGL のコンテキストは増やさず、2 方向目は描画先に描いて画素を読み、2D のキャンバスに置く。
 * 残像と明るさの基準は角度ごとのチャンネルに分ける。冠動脈(カテーテル)は 2 方向で共通
 */
import {
  computed,
  onBeforeUnmount,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  shallowRef,
  watch,
  type Ref
} from 'vue'
import { TableTransition } from '@/sim/cath/spike/tablePan'
import type { WebGLRenderer } from 'three'
import type { CatheterSpec, VesselName } from '@/sim/cath/aortaCore'
import { useCathApproach } from '@/components/cath/play/useCathApproach'
import { cineSeconds, useCinePlayback } from '@/components/cath/play/useCinePlayback'
import { roundAngles } from '@/sim/cath/quiz/angleControl'
import {
  caseAorta,
  caseRhythm,
  caseTree,
  type CathCaseDoc,
  type CathView
} from '@/sim/cath/quiz/caseDoc'
import { mergeViewSummaries, ViewLog } from '@/sim/cath/quiz/viewLog'
import { createSpikeScene, type SpikeScene } from '@/sim/cath/spike/spikeScene'
import { DEFAULT_CATHETER } from '@/sim/cath/spike/testAorta'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import type { XrayChannel } from '@/sim/shared/xray/XrayRenderer'

const CALIBRATE_EVERY_MS = 350

/** 大腿からの JL 4 と JR 4(5 Fr) */
export const PLAY_CATHETERS: Record<VesselName, CatheterSpec> = {
  lca: { ...DEFAULT_CATHETER },
  rca: { ...DEFAULT_CATHETER, kind: 'jr', vessel: 'rca' }
}

export type SceneState = 'loading' | 'ready' | 'unsupported' | 'failed' | 'lost'

/** 造影の画面の上の区域の番号(画面の左上を 0、右下を 1) */
export interface XrayMark {
  label: string
  x: number
  y: number
}

/** 2 方向目(心カテクイック判定) */
export interface SecondView {
  /** 描く 2D のキャンバス */
  canvas: Ref<HTMLCanvasElement | null>
  /** 2 方向目の角度(reactive。呼ぶ側が動かす) */
  angles: CarmAngles
  /** 何コマに 1 回描くか(重い端末で間引く。既定 1) */
  every?: number
}

/** 2 方向目のノイズの乱数(1 方向目と粒をそろえない) */
const _SECOND_SEED = 7

/** start は、始めの角度と冠動脈(省くと症例の始め) */
export function useCathScene(
  canvas: Ref<HTMLCanvasElement | null>,
  doc: CathCaseDoc,
  active: Ref<boolean>,
  start: CathView = doc.start,
  options: { marks?: Ref<boolean>; second?: SecondView } = {}
) {
  const angles = reactive<CarmAngles>({ lao: start.lao, cranial: start.cranial })
  const approach = useCathApproach()
  const vessel = ref<VesselName>(start.vessel)
  const state = ref<SceneState>('loading')
  const reason = ref('')
  const renderer = shallowRef<WebGLRenderer | null>(null)
  const marks = shallowRef<XrayMark[]>([])
  const log = new ViewLog()
  const _table = new TableTransition()
  const _secondTable = new TableTransition()
  let _doc = doc
  /** 木を替えた回数(区域の番号を出し直す) */
  let _docVersion = 0
  let _marksKey = ''
  let _dual = false
  let _scene: SpikeScene | null = null
  const playback = useCinePlayback(
    computed(() => active.value && state.value === 'ready'),
    _draw
  )
  let _calibratedAt = -Infinity
  let _calibratedView = ''
  // 2 方向目
  const second = options.second ?? null
  const log2 = new ViewLog()
  let _channel2: XrayChannel | null = null
  let _calibratedAt2 = -Infinity
  let _calibratedView2 = ''

  /** 2 方向目の明るさを測り直す(1 方向目の描画の前に。測るときに場面を造影前に戻すので) */
  function _calibrateSecond(scene: SpikeScene, now: number): void {
    if (!second || !_channel2) return
    const view = roundAngles(second.angles)
    const key = `${vessel.value}:${view.lao},${view.cranial}`
    if (key === _calibratedView2 || now - _calibratedAt2 < CALIBRATE_EVERY_MS) return
    const main = scene.xray.defaultChannel
    scene.xray.useChannel(_channel2)
    scene.calibrate(view)
    scene.xray.useChannel(main)
    _calibratedAt2 = now
    _calibratedView2 = key
  }

  /**
   * 2 方向目を描くコマか。描くなら、先に 2 方向目を造影のキャンバスに描いて 2D のキャンバスへ写し(GPU の中の写し。
   * 画素を読み出すと遅い)、その後に 1 方向目を描き直す(同じコマのうちなので、画面には 1 方向目だけが出る)
   */
  function _secondContext(now: number, frame: number): CanvasRenderingContext2D | null {
    if (!second || !_channel2) return null
    log2.record(vessel.value, roundAngles(second.angles), now)
    if (frame % Math.max(1, second.every ?? 1) !== 0) return null
    return second.canvas.value?.getContext('2d') ?? null
  }

  /** 場面ができたら、2 方向目のチャンネルを用意し、2D のキャンバスを造影と同じ大きさにする */
  function _prepareSecond(scene: SpikeScene): void {
    if (!second) return
    _channel2 = scene.xray.createChannel()
    const element = second.canvas.value
    const source = scene.xray.renderer.domElement
    if (element) {
      element.width = source.width
      element.height = source.height
    }
  }

  function _draw(frame: number, now: number): void {
    const scene = _scene!
    const stopped = playback.paused.value
    // コマを往復しても、前に見た角度の残像や寝台の補間を持ち越さない。
    if (stopped) {
      scene.xray.resetTemporal()
      _table.reset()
    }
    const view = roundAngles(angles)
    const key = `${vessel.value}:${view.lao},${view.cranial}`
    if (key !== _calibratedView && (stopped || now - _calibratedAt >= CALIBRATE_EVERY_MS)) {
      scene.calibrate(view)
      _calibratedAt = now
      _calibratedView = key
    }
    _calibrateSecond(scene, now)
    const seconds = cineSeconds(frame, scene.loopSeconds)
    const context2 = _secondContext(now, frame)
    if (context2 && _channel2) {
      const { xray } = scene
      const main = xray.defaultChannel
      xray.useChannel(_channel2)
      try {
        scene.renderAt(seconds, roundAngles(second!.angles), frame, _SECOND_SEED, _secondTable)
        const source = xray.renderer.domElement
        context2.drawImage(source, 0, 0, context2.canvas.width, context2.canvas.height)
      } finally {
        xray.useChannel(main)
      }
      scene.renderView(view, frame, null, 1, _table)
    } else {
      scene.renderAt(seconds, view, frame, 1, _table)
    }
    if (!stopped) log.record(vessel.value, view, now)
    if (options.marks?.value) {
      const marksKey = `${key}:${_docVersion}:${scene.xray.camera.position.toArray().join(',')}`
      if (marksKey !== _marksKey) {
        _marksKey = marksKey
        marks.value = scene.segmentMarks()
      }
    } else if (_marksKey) {
      _marksKey = ''
      marks.value = []
    }
  }

  /** カテーテルをかけ替える */
  function setVessel(next: VesselName): void {
    if (next === vessel.value) return
    vessel.value = next
    _changeCatheter()
  }

  function _catheter(): CatheterSpec {
    return { ...PLAY_CATHETERS[vessel.value], approach: approach.value }
  }

  watch(approach, _changeCatheter)
  watch([() => angles.lao, () => angles.cranial, () => options.marks?.value], playback.invalidate)

  function _resetExposure(): void {
    _calibratedView = ''
    _calibratedAt = -Infinity
    _calibratedView2 = ''
    _calibratedAt2 = -Infinity
  }

  function _changeCatheter(): void {
    // まだ場面が無ければ、作るときにかける
    if (!_scene) return
    _scene.setCatheter(_catheter())
    _scene.xray.resetTemporal()
    playback.restartInjection()
    _resetExposure()
  }

  /** 冠動脈の木(走行・病変)を替える(造影は続けたまま。明るさは測り直す) */
  function setDoc(next: CathCaseDoc): void {
    _doc = next
    _docVersion++
    if (!_scene) return
    _scene.setAnatomy(caseTree(next), caseAorta(next))
    _resetExposure()
    playback.invalidate()
  }

  /** 反対側の冠動脈にも同時に造影するか(CTO の側副血行路を見る) */
  function setDual(on: boolean): void {
    _dual = on
    _scene?.setDual(on)
    playback.invalidate()
  }

  let _started = false
  let _disposed = false
  let _canvas: HTMLCanvasElement | null = null

  function _onLost(event: Event): void {
    // 既定の動き(戻さない)を止めて、戻るのを待つ
    event.preventDefault()
    if (_disposed) return
    state.value = 'lost'
    // 借りて描く部品(C アーム)は捨てさせる(戻ったら作り直させる。環境光の描画先は戻らない)
    renderer.value = null
  }

  function _onRestored(): void {
    if (_disposed || !_scene) return
    _scene.xray.resetTemporal()
    _resetExposure()
    state.value = 'ready'
    renderer.value = _scene.xray.renderer
  }

  /** 場面を作る(作り終わる前に画面が閉じたら、作ったものを捨てる) */
  async function _start(): Promise<void> {
    if (_started || !canvas.value) return
    _started = true
    let made: SpikeScene | null = null
    try {
      const scene = (made = await createSpikeScene(canvas.value))
      if (_disposed) {
        scene.xray.dispose()
        return
      }
      if (!scene.xray.capabilities.ok) {
        reason.value = scene.xray.capabilities.reason ?? ''
        state.value = 'unsupported'
        scene.xray.dispose()
        return
      }
      scene.setAnatomy(caseTree(_doc), caseAorta(_doc))
      scene.setRhythm(caseRhythm(_doc))
      if (vessel.value !== 'lca' || approach.value !== 'femoral') scene.setCatheter(_catheter())
      if (_dual) scene.setDual(true)
      _prepareSecond(scene)
      _scene = scene
      _canvas = canvas.value
      _canvas.addEventListener('webglcontextlost', _onLost)
      _canvas.addEventListener('webglcontextrestored', _onRestored)
      renderer.value = scene.xray.renderer
      state.value = 'ready'
    } catch (error) {
      // 作った後で失敗したら、コンテキストを残さない(C アームが自分のものを作るので 2 つになる)
      if (made && made !== _scene) made.xray.dispose()
      if (_disposed) return
      reason.value = error instanceof Error ? error.message : String(error)
      state.value = 'failed'
    }
  }

  // 初めて描くときに作る(結果の画面では、透視に切り替えたときに初めて作る)
  onMounted(() => {
    if (active.value) void _start()
    else {
      const stop = watch(active, now => {
        if (!now) return
        stop()
        void _start()
      })
    }
  })

  onBeforeUnmount(() => {
    _disposed = true
    _canvas?.removeEventListener('webglcontextlost', _onLost)
    _canvas?.removeEventListener('webglcontextrestored', _onRestored)
  })
  // 借りて描く部品(子)が片付いてから捨てる
  onUnmounted(() => {
    renderer.value = null
    _scene?.xray.dispose()
    _scene = null
  })

  return {
    angles,
    paused: playback.paused,
    stepFrame: playback.stepFrame,
    approach,
    vessel,
    state,
    reason,
    renderer,
    marks,
    setVessel,
    setDoc,
    setDual,
    summary: () => (second ? mergeViewSummaries(log.summary(), log2.summary()) : log.summary())
  }
}
