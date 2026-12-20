<script setup lang="ts">
/**
 * 人工呼吸器マスターのプレイの画面(docs/specs/ventilator-screen.md)。状態は loading → intro → playing → findings → result。
 * プレイ中は病室から各機器に近づく。WebGL は three.js の 1 つだけで PixiJS は canvas で描く。
 * レントゲンの画像は、ベッドサイドの 3D のレンダラーを借りて記録ごとに 1 回だけ描く(useChestXrays・RendererLender)
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { pickRandomEntry } from '@/components/pacemaker/randomCase'
import { useVentFullscreen } from '@/components/ventilator/useVentFullscreen'
import ErrorToast from '@/components/ui/ErrorToast.vue'
import {
  levelParams,
  loadRandomRange,
  saveRandomRange,
  withinRange,
  type Difficulty
} from '@/gamification/difficulty'
import { useT } from '@/i18n'
import { difficultyOf } from '@/scenarios/caseDifficulty'
import { track } from '@/scripts/analytics'
import { RendererLender } from '@/sim/shared/xray/rendererLender'
import { loadScenarioIndex, loadScenarioJson, type ScenarioEntry } from '@/scenarios/scenarioIndex'
import { type Humidification, humidificationOf } from '@/sim/ventilator/bedside/look'
import type { FindingsAnswer } from '@/sim/ventilator/findingsOptions'
import type { ChestView } from '@/sim/ventilator/questionTypes'
import { parseVentScenarioDoc, type VentScenarioDoc } from '@/sim/ventilator/scenarioDoc'
import { SessionClosedError, VentilatorSession } from '@/sim/ventilator/session'
import type { Command, Metrics, View } from '@/sim/ventilator/types'
import type { WaitKind } from '@/sim/ventilator/waits'
import { loadModelWave } from '@/sim/ventilator/modelWave'
import { changesWaveform, WaveCapture } from '@/sim/ventilator/waveCapture'
import type { ResultWaves } from '@/components/ventilator/result/resultWaves'
import VentDrillFinish from '@/components/ventilator/VentDrillFinish.vue'
import VentExamPanel from '@/components/ventilator/VentExamPanel.vue'
import VentFindingsForm from '@/components/ventilator/VentFindingsForm.vue'
import VentGameBar from '@/components/ventilator/VentGameBar.vue'
import VentIntro from '@/components/ventilator/VentIntro.vue'
import VentPatientCard from '@/components/ventilator/VentPatientCard.vue'
import VentQuestionPanel from '@/components/ventilator/VentQuestionPanel.vue'
import VentResult from '@/components/ventilator/VentResult.vue'
import VentCaseGuide from '@/components/ventilator/VentCaseGuide.vue'
import { HINT_AFTER_MS, hintTabs } from '@/sim/ventilator/caseHint'
import type { StageApi, VentTab } from '@/components/ventilator/stage'
import VentStage from '@/components/ventilator/VentStage.vue'
import { useChestXrays } from '@/components/ventilator/useChestXrays'
import { useMonitorSound } from '@/components/ventilator/useMonitorSound'

/** 一覧から選んだ症例。無ければランダムに出題する(どの症例かは結果でだけ分かる) */
const props = defineProps<{ entry?: ScenarioEntry }>()

type Phase = 'loading' | 'intro' | 'playing' | 'findings' | 'result' | 'failed'

const t = useT()
const toast = ref<{ show: (text: string) => void } | null>(null)
const stage = ref<StageApi | null>(null)
const phase = ref<Phase>('loading')
/** 範囲を変えて引き直している間(始めるを押せない。押すと範囲の外の症例を遊ぶことになる) */
const picking = ref(false)
const doc = shallowRef<VentScenarioDoc | null>(null)
const view = shallowRef<View | null>(null)
const metrics = shallowRef<Metrics | null>(null)
const chest = shallowRef<ChestView | null>(null)
const durationS = ref(0)
/** 所見・問いの答えを送っている・終えている間(ボタンを止める) */
const busy = ref(false)
const current = shallowRef<ScenarioEntry | null>(props.entry ?? null)
const speed = ref(1)
const skipping = ref(false)
const questionsOpen = ref(true)
const tab = ref<VentTab>('room')
/** 加湿の方法(加温加湿器か人工鼻か)。3D で描き分ける */
const humidification = ref<Humidification>('heated')
const random = props.entry === undefined
/** ランダムの出題の範囲(この難易度まで。端末に覚える) */
const range = ref<Difficulty>(3)
/** 症例(課題)の難易度(点の倍率。始める前から見せる) */
const difficulty = computed(() => difficultyOf('ventilator', current.value?.id ?? ''))
/** GA4 に送る難易度(ランダムなら範囲も) */
const _levelParams = () => levelParams(difficulty.value, random ? range.value : null)
const sound = useMonitorSound(t)
const immersive = useVentFullscreen(() => stage.value?.fit())
/** three.js のレンダラーの貸し借り(ベッドサイドの 3D が貸し、レントゲンが借りる) */
const lender = new RendererLender()
const xrays = useChestXrays(lender)
let _scenarioJson = ''
let _session: VentilatorSession | null = null
/** 結果の画面の波形の図(始めたとき・終えたとき・問いに答えたとき・模範の操作の後) */
let _capture: WaveCapture | null = null
/** 模範の操作の後の波形を頼んだ回(古い回の結果を捨てる) */
let _modelGeneration = 0
const waves = shallowRef<ResultWaves>(_emptyWaves())
function _emptyWaves(): ResultWaves {
  return { start: null, end: null, model: 'none', questions: {} }
}
/** 始めたときの写し: 窓がいっぱいになったか、波形を変える操作の前のどちらか早い方 */
function _takeStart(): void {
  if (waves.value.start || _startMissed || !_capture) return
  const snapshot = _capture.snapshot(view.value)
  if (snapshot) waves.value = { ...waves.value, start: snapshot }
}
/** 操作の前に撮れなかった(波形がまだ短い)ときは、操作の後の波形を「始めたとき」として撮らない */
let _startMissed = false
function _beforeCommand(command: Command): void {
  if (!changesWaveform(command.type)) return
  _takeStart()
  if (!waves.value.start) _startMissed = true
}
let _startedAt = 0

const elapsedMs = computed(() => view.value?.tick ?? 0)
const drill = computed(() => doc.value?.kind === 'drill')
/** 症例の案内の印: しばらく経ったら、問題のある画面に出す。開いた画面の印は消す */
const hintShown = computed(() => !drill.value && elapsedMs.value >= HINT_AFTER_MS)
const hintSeen = ref<VentTab[]>([])
const alertTabs = computed(() =>
  hintShown.value
    ? hintTabs(doc.value?.problemLocation ?? null).filter(item => !hintSeen.value.includes(item))
    : []
)
// 印が出た後に開いた画面の印は消す(印が出たときに開いていた画面には、その画面だと分かるように残す)
watch(tab, next => {
  if (hintShown.value && !hintSeen.value.includes(next)) hintSeen.value = [...hintSeen.value, next]
})
const unanswered = computed(
  () => view.value?.questions.filter(question => question.status.state !== 'answered').length ?? 0
)

// モニタのアラームの音は、モニタのアラームに合わせて鳴らす(スイッチが切なら鳴らない)
watch(view, next => {
  if (phase.value === 'playing') sound.update(next)
})

// 遊んでいる間だけ全画面にする(所見・結果・失敗のときは必ず抜ける)
watch(phase, next => {
  if (next !== 'playing') {
    immersive.leavePlay()
    sound.stop()
  }
  // 所見・結果は画面の上から読む(プレイの区画は v-show で隠すだけなので、スクロールが残る)
  if (next === 'findings' || next === 'result') void nextTick(() => window.scrollTo({ top: 0 }))
})

/** 操作を送る。受け付けられなければ理由を出して false を返す */
async function _send(command: Command): Promise<boolean> {
  if (!_session) return false
  _beforeCommand(command)
  try {
    await _session.send(command)
    return true
  } catch (error) {
    // セッションを捨てた(やり直し・失敗・画面を離れた)ときは、理由を出さずに捨てる
    if (error instanceof SessionClosedError) return false
    toast.value?.show(error instanceof Error ? error.message : String(error))
    return false
  }
}

/** 操作パネルから送る(受け付けられなければ理由で reject し、パネルが理由を出して設定を元に戻す) */
function sendFromPanel(command: Command): Promise<void> {
  if (!_session) return Promise.reject(new Error('no session'))
  _beforeCommand(command)
  return _session.send(command)
}

/** 時間のかかる操作を送り、結果が出る刻みまで早送りする */
async function sendAndWait(command: Command, kind: WaitKind): Promise<void> {
  if (!(await _send(command)) || !_session) return
  skipping.value = true
  try {
    await _session.fastForward(kind)
  } catch (error) {
    if (!(error instanceof SessionClosedError)) throw error
  } finally {
    skipping.value = false
  }
}

function setSpeed(next: number): void {
  speed.value = next
  _session?.setSpeed(next)
}

function _cleanup(): void {
  sound.stop()
  stage.value?.stop()
  _session?.dispose()
  _session = null
  skipping.value = false
}

function _fail(message: string): void {
  _cleanup()
  phase.value = 'failed'
  toast.value?.show(message)
}

async function start(): Promise<void> {
  metrics.value = null
  chest.value = null
  xrays.reset()
  _capture = null
  _startMissed = false
  _modelGeneration++
  waves.value = _emptyWaves()
  speed.value = 1
  questionsOpen.value = drill.value || innerWidth >= 1024
  hintSeen.value = []
  tab.value = drill.value ? 'control' : 'room'
  phase.value = 'playing'
  immersive.start()
  _startedAt = performance.now()
  track('sim_start', {
    sim: 'ventilator',
    scenario_id: _entryId(),
    mode: random ? 'random' : 'pick',
    ..._levelParams()
  })
  await nextTick()
  _session?.dispose()
  const seed = crypto.getRandomValues(new BigUint64Array(1))[0]?.toString() ?? '1'
  _session = new VentilatorSession(_scenarioJson, seed, {
    onReady: ready => {
      view.value = ready.view
      _capture = new WaveCapture(ready.channels, ready.sampleIntervalMs)
      stage.value
        ?.start(ready.spec, ready.channels, ready.sampleIntervalMs, ready.view)
        .catch((error: unknown) => _fail(String(error)))
    },
    onFrame: frame => {
      view.value = frame.view
      if (_capture) {
        _capture.push(frame.samples)
        if (_capture.full) _takeStart()
      }
      stage.value?.pushFrame(frame)
    },
    onView: next => {
      view.value = next
      stage.value?.setView(next)
    },
    onXrays: records => xrays.addRecords(records),
    onError: _fail
  })
}

/** 所見へ: シミュレーションを止めて、所見の入力へ(プレイに戻れる) */
function toFindings(): void {
  _session?.setSpeed(0)
  phase.value = 'findings'
}

function backToPlay(): void {
  phase.value = 'playing'
  immersive.resume()
  _session?.setSpeed(speed.value)
  void nextTick(() => stage.value?.fit())
}

/** 基礎の課題の問いを出す・答える(正誤はプレイ中に出さない) */
async function askQuestion(index: number): Promise<void> {
  busy.value = true
  await _send({ type: 'ask_question', index })
  busy.value = false
}

async function answerQuestion(index: number, choice: string | string[] | undefined): Promise<void> {
  busy.value = true
  // 答えたときの波形(結果の画面で、その問いの行に添える。答え直したら新しい方)
  const snapshot = _capture?.snapshot(view.value) ?? null
  if (snapshot) {
    _takeStart()
    waves.value = { ...waves.value, questions: { ...waves.value.questions, [index]: snapshot } }
  }
  await _send(
    choice === undefined
      ? { type: 'answer_question', index }
      : { type: 'answer_question', index, choice }
  )
  busy.value = false
}

/** 症例の所見を答えて終える */
async function submitFindings(answer: FindingsAnswer): Promise<void> {
  busy.value = true
  const ok = await _send({ type: 'answer_findings', ...answer })
  busy.value = false
  if (ok) await finish()
}

async function finish(): Promise<void> {
  if (!_session || busy.value) return
  busy.value = true
  _takeStart()
  const end = _capture?.snapshot(view.value) ?? null
  let result: Awaited<ReturnType<VentilatorSession['finish']>>
  try {
    result = await _session.finish()
  } catch (error) {
    // 終える前にセッションを捨てた(失敗・画面を離れた)。失敗なら _fail が知らせている
    busy.value = false
    if (error instanceof SessionClosedError) return
    throw error
  }
  // 結果の画面の胸部の画像は、ベッドサイドの 3D がまだあるうちに描く(結果の画面ではレンダラーが無い)
  await xrays.drawFinal(result.chestView)
  xrays.settle()
  busy.value = false
  metrics.value = result.metrics
  chest.value = result.chestView
  waves.value = { ...waves.value, end, model: current.value?.model ? 'loading' : 'none' }
  _loadModel()
  durationS.value = Math.round((performance.now() - _startedAt) / 1000)
  track('sim_finish', {
    sim: 'ventilator',
    scenario_id: _entryId(),
    mode: random ? 'random' : 'pick',
    ..._levelParams(),
    duration_s: durationS.value
  })
  _cleanup()
  phase.value = 'result'
}

/** 模範の操作の後の波形を、別の Worker で作る(結果の画面を出した後。やり直したら捨てる) */
function _loadModel(): void {
  const entry = current.value
  if (!entry?.model) return
  const generation = ++_modelGeneration
  void loadModelWave(entry, _scenarioJson)
    .catch(() => null)
    .then(snapshot => {
      // やり直した・次の症例へ進んだ後に届いた結果は捨てる
      if (generation !== _modelGeneration || waves.value.model !== 'loading') return
      waves.value = { ...waves.value, model: snapshot ?? 'none' }
    })
}

function _entryId(): string {
  return current.value?.id ?? ''
}

/** 範囲を変えたら覚え、いまの症例が範囲の外なら、始めの画面のまま引き直す */
function changeRange(next: Difficulty): void {
  range.value = next
  saveRandomRange('ventilator', next)
  if (!withinRange(difficulty.value, next)) void _load(true)
}
let _loadGeneration = 0

/** 症例を読み込んで、始める前の画面にする。ランダムなら前と違う症例を選ぶ */
async function _load(quiet = false): Promise<void> {
  const generation = ++_loadGeneration
  picking.value = quiet
  if (!quiet) {
    phase.value = 'loading'
    doc.value = null
    metrics.value = null
  }
  try {
    const entry = random
      ? pickRandomEntry(await loadScenarioIndex('ventilator'), _entryId(), entry =>
          withinRange(difficultyOf('ventilator', entry.id), range.value)
        )
      : current.value
    if (!entry) throw new Error('no scenario')
    const json = await loadScenarioJson(entry)
    // 後から押した範囲の読み込み・始めた後に届いた読み込みは捨てる
    if (generation !== _loadGeneration || (quiet && phase.value !== 'intro')) return
    picking.value = false
    current.value = entry
    _scenarioJson = json
    doc.value = parseVentScenarioDoc(json)
    humidification.value = humidificationOf(json)
    phase.value = 'intro'
  } catch {
    if (generation !== _loadGeneration) return
    picking.value = false
    // 範囲を変えた引き直しの失敗は、始めの画面(前の症例)を残す
    if (!quiet) phase.value = 'failed'
  }
}

onMounted(() => {
  if (random) range.value = loadRandomRange('ventilator')
  void _load()
})
onBeforeUnmount(() => {
  _cleanup()
  xrays.reset()
})
</script>

<template>
  <div
    :data-vent-live="phase === 'playing' ? '' : undefined"
    :data-sim-phase="phase"
    :class="phase === 'playing' ? 'lg:h-full' : ''"
  >
    <div v-if="phase === 'loading'" class="h-1 w-full overflow-hidden rounded bg-teal-100">
      <div class="h-full w-1/3 animate-pulse bg-teal-600" />
    </div>
    <p
      v-else-if="phase === 'failed'"
      class="rounded-xl bg-red-50 px-4 py-3 text-red-800"
      data-testid="vent-failed"
    >
      {{ t('シミュレータを始められませんでした。') }}
      <a href="/ventilator/" class="ml-2 font-medium underline">{{
        t('人工呼吸器マスターのトップへ')
      }}</a>
    </p>

    <VentIntro
      v-if="doc && phase === 'intro'"
      :doc="doc"
      :difficulty="difficulty"
      :range="random ? range : undefined"
      :busy="picking"
      @start="start"
      @range="changeRange"
    />

    <div
      v-if="phase === 'playing' || phase === 'findings'"
      v-show="phase === 'playing'"
      :class="immersive.playClass.value"
      data-testid="vent-play"
    >
      <VentGameBar
        :difficulty="difficulty"
        :elapsed-ms="elapsedMs"
        :speed="speed"
        :fullscreen="immersive.active.value"
        :sound="sound.enabled.value"
        :skipping="skipping"
        :finish-label="drill ? '終える' : '所見へ'"
        @speed="setSpeed"
        @findings="toFindings"
        @fullscreen="immersive.enter()"
        @exit-fullscreen="immersive.exit()"
        @sound="sound.toggle()"
      >
        <VentPatientCard v-if="doc?.patient" :patient="doc.patient" />
        <template #guide>
          <VentCaseGuide
            v-if="!drill && view"
            v-model:open="questionsOpen"
            :hint="hintShown"
            @findings="toFindings"
          />
        </template>
      </VentGameBar>
      <VentQuestionPanel
        v-if="drill && view"
        v-model:open="questionsOpen"
        class="lg:absolute lg:top-18 lg:right-3 lg:z-20 lg:max-h-[calc(50%-5.5rem)] lg:w-[min(34vw,28rem)] lg:overflow-auto lg:overscroll-contain lg:shadow-xl"
        :questions="view.questions"
        :busy="busy"
        @ask="askQuestion"
        @answer="answerQuestion"
        @finish="toFindings"
      />
      <VentStage
        :sex="doc?.patient?.sex ?? 'male'"
        ref="stage"
        v-model:tab="tab"
        class="mt-1 lg:mt-0"
        :questions="questionsOpen ? 'open' : 'closed'"
        :alerts="alertTabs"
        :active="phase === 'playing'"
        :fullscreen="immersive.active.value"
        :send="sendFromPanel"
        :send-and-wait="sendAndWait"
        :skipping="skipping"
        :humidification="humidification"
        :lender="lender"
        :xray-images="xrays.images.value"
        :xray-failed="xrays.failed.value"
      >
        <template #exam>
          <VentExamPanel
            :view="view"
            :skipping="skipping"
            :xray-images="xrays.images.value"
            :xray-failed="xrays.failed.value"
            @draw-abg="sendAndWait({ type: 'draw_abg' }, 'abg')"
            @xray="sendAndWait({ type: 'xray' }, 'xray')"
          />
        </template>
      </VentStage>
    </div>

    <VentFindingsForm
      v-if="phase === 'findings' && !drill"
      :busy="busy"
      @submit="submitFindings"
      @skip="finish"
      @back="backToPlay"
    />
    <VentDrillFinish
      v-if="phase === 'findings' && drill"
      :busy="busy"
      :unanswered="unanswered"
      @back="backToPlay"
      @finish="finish"
    />

    <VentResult
      v-if="doc && metrics && phase === 'result'"
      class="mx-2"
      :doc="doc"
      :metrics="metrics"
      :chest="chest"
      :chest-image="xrays.finalImage.value"
      :random="random"
      :scenario-id="doc.id"
      :duration-s="durationS"
      :waves="waves"
      @retry="start"
      @next="_load()"
    />

    <ErrorToast ref="toast" />
  </div>
</template>
