/**
 * 心カテのプレイの、造影の場面を 15 fps で描き続ける(造影は繰り返し流したまま、角度とカテーテルを変えられる)。
 * 角度が変わったら明るさを測り直す(自動露出。動かしている間は 0.35 秒に 1 回まで)。
 * どの冠動脈を、どの方向で見たかを ViewLog に残す(採点に使う)
 */
import { onBeforeUnmount, onMounted, reactive, ref, watch, type Ref } from 'vue'
import type { CatheterSpec, VesselName } from '@/sim/cath/aortaCore'
import { roundAngles } from '@/sim/cath/quiz/angleControl'
import {
  caseAorta,
  caseRhythm,
  caseTree,
  type CathCaseDoc,
  type CathView
} from '@/sim/cath/quiz/caseDoc'
import { ViewLog } from '@/sim/cath/quiz/viewLog'
import { createSpikeScene, type SpikeScene } from '@/sim/cath/spike/spikeScene'
import { DEFAULT_CATHETER } from '@/sim/cath/spike/testAorta'
import type { CarmAngles } from '@/sim/cath/xray/carmCamera'

const FPS = 15
const CALIBRATE_EVERY_MS = 350

/** 大腿からの JL 4 と JR 4(5 Fr) */
export const PLAY_CATHETERS: Record<VesselName, CatheterSpec> = {
  lca: { ...DEFAULT_CATHETER },
  rca: { ...DEFAULT_CATHETER, kind: 'jr', vessel: 'rca' }
}

export type SceneState = 'loading' | 'ready' | 'unsupported' | 'failed'

/** start は、始めの角度と冠動脈(省くと症例の始め) */
export function useCathScene(
  canvas: Ref<HTMLCanvasElement | null>,
  doc: CathCaseDoc,
  active: Ref<boolean>,
  start: CathView = doc.start
) {
  const angles = reactive<CarmAngles>({ lao: start.lao, cranial: start.cranial })
  const vessel = ref<VesselName>(start.vessel)
  const state = ref<SceneState>('loading')
  const reason = ref('')
  const log = new ViewLog()
  let _scene: SpikeScene | null = null
  let _raf = 0
  let _frame = 0
  let _lastFrameAt = -Infinity
  let _calibratedAt = -Infinity
  let _calibratedView = ''

  function _draw(now: number): void {
    const scene = _scene!
    const view = roundAngles(angles)
    const key = `${vessel.value}:${view.lao},${view.cranial}`
    if (key !== _calibratedView && now - _calibratedAt >= CALIBRATE_EVERY_MS) {
      scene.calibrate(view)
      _calibratedAt = now
      _calibratedView = key
    }
    const loopFrames = Math.round(scene.loopSeconds * FPS)
    scene.renderAt((_frame % loopFrames) / FPS, view, _frame)
    log.record(vessel.value, view, now)
  }

  function _tick(now: number): void {
    _raf = requestAnimationFrame(_tick)
    if (!_scene || !active.value) return
    if (now - _lastFrameAt < 1000 / FPS - 1) return
    _lastFrameAt = now
    _frame++
    _draw(now)
  }

  /** カテーテルをかけ替える(造影は初めから) */
  function setVessel(next: VesselName): void {
    if (next === vessel.value) return
    vessel.value = next
    // まだ場面が無ければ、作るときにかける
    if (!_scene) return
    _scene.setCatheter(PLAY_CATHETERS[next])
    _frame = 0
    _calibratedView = ''
    _calibratedAt = -Infinity
  }

  let _started = false
  let _disposed = false
  /** 場面を作る(作り終わる前に画面が閉じたら、作ったものを捨てる) */
  async function _start(): Promise<void> {
    if (_started || !canvas.value) return
    _started = true
    try {
      const scene = await createSpikeScene(canvas.value)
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
      scene.setAnatomy(caseTree(doc), caseAorta(doc))
      scene.setRhythm(caseRhythm(doc))
      if (vessel.value !== 'lca') scene.setCatheter(PLAY_CATHETERS[vessel.value])
      _scene = scene
      state.value = 'ready'
      _raf = requestAnimationFrame(_tick)
    } catch (error) {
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
    cancelAnimationFrame(_raf)
    _scene?.xray.dispose()
    _scene = null
  })

  return { angles, vessel, state, reason, setVessel, summary: () => log.summary() }
}
