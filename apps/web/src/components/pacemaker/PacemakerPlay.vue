<script setup lang="ts">
import PacemakerDomControls from '@/components/pacemaker/PacemakerDomControls.vue'
import FindingsForm from '@/components/pacemaker/FindingsForm.vue'
import DifficultyBadge from '@/components/gamification/DifficultyBadge.vue'
import RandomRangePicker from '@/components/gamification/RandomRangePicker.vue'
import FullscreenBar from '@/components/pacemaker/FullscreenBar.vue'
import PacemakerResult from '@/components/pacemaker/PacemakerResult.vue'
import PatientDialog from '@/components/pacemaker/PatientDialog.vue'
import ScreenScaleDialog from '@/components/pacemaker/ScreenScaleDialog.vue'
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
import { loadScenarioIndex, loadScenarioJson, type ScenarioEntry } from '@/scenarios/scenarioIndex'
import type { FrameMessage } from '@/sim/pacemaker/protocol'
import { parseScenarioDoc, type ScenarioDoc } from '@/sim/pacemaker/scenarioDoc'
import type { ScreenActions } from '@/sim/pacemaker/screen/actions'
import { PacemakerScreen } from '@/sim/pacemaker/screen/PacemakerScreen'
import { BASE_PAPER_SPEED } from '@/sim/pacemaker/screen/speeds'
import { EMERGENCY } from '@/sim/pacemaker/screen/theme'
import { recordTrace } from '@/sim/pacemaker/episodes'
import { PacemakerSession } from '@/sim/pacemaker/session'
import type { Command, Metrics, Rhythm, View } from '@/sim/pacemaker/types'
import { mdiFlagCheckered, mdiFullscreen } from '@mdi/js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import ErrorToast from '@/components/ui/ErrorToast.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { pickRandomEntry } from './randomCase'
import { statusText } from './status'
import { useImmersive } from './useImmersive'
import { useScreenScale } from './useScreenScale'

/** 一覧から選んだ症例。無ければランダムに出題する(どの症例かは結果でだけ分かる) */
const props = defineProps<{ entry?: ScenarioEntry }>()

const t = useT()
const toast = ref<{ show: (text: string) => void } | null>(null)

/** findings: チェックを終えて所見を選ぶ(シミュレーションは止めたまま残す。チェックに戻れる) */
type Phase = 'loading' | 'intro' | 'playing' | 'findings' | 'result' | 'failed'
const phase = ref<Phase>('loading')
/** 範囲を変えて引き直している間(始めるを押せない。押すと範囲の外の症例を遊ぶことになる) */
const picking = ref(false)
const doc = shallowRef<ScenarioDoc | null>(null)
const view = shallowRef<View | null>(null)
const metrics = shallowRef<Metrics | null>(null)
const paused = ref(false)
const patientOpen = ref(false)
/**
 * 波形はバーチャルペースメーカプログラマと同じく、いつも実寸で描き、ペーパースピードを選べる
 * (2026-12-20 オーナー決定。縮尺は useScreenScale.ts で共通)
 */
const paperSpeed = ref<number>(BASE_PAPER_SPEED)
const scale = useScreenScale(value => _screen?.setScreenScale(value))
const scaleOpen = scale.open
/** いまの速さ(所見のページからチェックに戻ったときに戻す) */
let _speed = 1
let _startedAt = 0
/** 最後に終えた回の、始めてから終えるまでの秒数 */
const durationS = ref(0)
const canvas = ref<HTMLCanvasElement | null>(null)
const current = shallowRef<ScenarioEntry | null>(props.entry ?? null)
const random = props.entry === undefined
/** ランダムの出題の範囲(この難易度まで。端末に覚える) */
const range = ref<Difficulty>(3)
/** 症例の難易度(点の倍率。始める前から見せる) */
const difficulty = computed(() => difficultyOf('pacemaker', _entryId()))
const immersive = useImmersive(_fit)
const canvasStyle = immersive.canvasStyle
const status = computed(() => statusText(view.value, t))
const enterButton = ref<HTMLButtonElement | null>(null)
const exitButton = ref<{ focus: () => void } | null>(null)

// 遊んでいる間だけ全画面にする(終了・失敗・読み込み直しのときは必ず抜ける)
watch(phase, next => {
  if (next !== 'playing') void immersive.exit()
})
// 全画面の出入りで消えるボタンから、フォーカスを入れ替わったボタンへ移す
watch(immersive.active, active => {
  void nextTick(() => (active ? exitButton.value : enterButton.value)?.focus())
})

let _scenarioJson = ''
let _session: PacemakerSession | null = null
/** 同じコアをこの症例で回して記録する(エピソードの保存波形・解説の決め手の波形) */
const _record = (request: Parameters<PacemakerSession['record']>[1]) =>
  _session?.record(_scenarioJson, request) ?? Promise.reject(new Error('session'))
let _screen: PacemakerScreen | null = null
let _queued: FrameMessage[] = []
let _testStart: Promise<boolean> | null = null

/** 操作を送る。受け付けられなければ理由を出して false を返す */
async function _send(command: Command): Promise<boolean> {
  if (!_session) return false
  try {
    await _session.send(command)
    return true
  } catch (error) {
    toast.value?.show(error instanceof Error ? error.message : String(error))
    return false
  }
}

// 症例の練習は「チェックを終える」がいつもある(satisfies で finish を省けない形のまま持つ)
const actions = {
  program: change => void _send({ type: 'program', ...change }),
  startTest: params => {
    _testStart = _send({ type: 'start_threshold_test', ...params })
  },
  stopTest: () => {
    const started = _testStart
    _testStart = null
    void started?.then(ok => (ok ? _send({ type: 'stop_threshold_test' }) : false))
  },
  report: (chamber, amplitudeCv) =>
    void _send({ type: 'report_threshold', chamber, amplitude_cv: amplitudeCv }),
  startSensing: params => void _send({ type: 'start_sensing_test', ...params }),
  stopSensing: () => void _send({ type: 'stop_sensing_test' }),
  reportRhythm: rhythm => void _send({ type: 'report_rhythm', ...rhythm }),
  setActivity: level => void _send({ type: 'set_activity', level }),
  emergency: () => void _emergency(),
  setSpeed: speed => {
    paused.value = speed === 0
    _speed = speed
    _session?.setSpeed(speed)
  },
  setPaperSpeed: value => {
    paperSpeed.value = value
    _screen?.setPaperSpeed(value)
  },
  openScreenScale: () => (scaleOpen.value = true),
  openPatient: () => (patientOpen.value = true),
  recordEpisode: index => recordTrace(_record, doc.value?.history?.episodes[index], index),
  finish: () => _toFindings()
} satisfies ScreenActions

/** テスト中なら止めてから、緊急 VVI の設定を送る */
async function _emergency(): Promise<void> {
  const started = _testStart
  _testStart = null
  if (started && (await started)) await _send({ type: 'stop_threshold_test' })
  if (view.value?.sensing) await _send({ type: 'stop_sensing_test' })
  await _send({ type: 'program', ...EMERGENCY })
}

/** keepWorker: 終えた後の結果のページで、解説の決め手の波形を作るために Worker を残す(次に始めるときに捨てる) */
function _cleanup(keepWorker = false): void {
  _screen?.destroy()
  _screen = null
  if (!keepWorker) _session?.dispose()
  if (!keepWorker) _session = null
  _queued = []
  _testStart = null
}

function _fail(message: string): void {
  _cleanup()
  phase.value = 'failed'
  toast.value?.show(message)
}

async function _onReady(initial: View, channels: number): Promise<void> {
  view.value = initial
  if (!canvas.value) return
  _screen = await PacemakerScreen.create(
    canvas.value,
    initial,
    channels,
    t,
    actions,
    doc.value?.history ?? null
  )
  _screen.setScreenScale(scale.mmPerCssPx.value)
  _screen.setPaperSpeed(paperSpeed.value)
  for (const frame of _queued) _screen.pushFrame(frame)
  _queued = []
  _fit()
}

async function start(): Promise<void> {
  // スマホなど縦長の画面では、横向きの全画面にする(操作の中で呼ぶ必要があるので、最初に)
  if (immersive.shouldAutoEnter()) void immersive.enter()
  metrics.value = null
  patientOpen.value = false
  _speed = 1
  paused.value = false
  phase.value = 'playing'
  _startedAt = performance.now()
  track('sim_start', {
    sim: 'pacemaker',
    scenario_id: _entryId(),
    mode: random ? 'random' : 'pick',
    ..._levelParams()
  })
  await nextTick()
  _session?.dispose()
  const seed = crypto.getRandomValues(new BigUint64Array(1))[0]?.toString() ?? '1'
  _session = new PacemakerSession(_scenarioJson, seed, {
    onReady: (initial, channels) => {
      _onReady(initial, channels).catch((error: unknown) => _fail(String(error)))
    },
    onFrame: frame => {
      view.value = frame.view
      if (_screen) _screen.pushFrame(frame)
      else _queued.push(frame)
    },
    onView: next => {
      view.value = next
      _screen?.setView(next)
    },
    onError: _fail
  })
}

/** チェックを終える: シミュレーションを止めて、所見を選ぶページへ */
function _toFindings(): void {
  if (!_session) return
  patientOpen.value = false
  _session.setSpeed(0)
  phase.value = 'findings'
}

/** 所見のページからチェックに戻る */
function backToCheck(): void {
  phase.value = 'playing'
  _session?.setSpeed(_speed)
  _fit()
}

/** 所見を記録して(しなければそのまま)結果へ */
async function finishWithFindings(rhythm: Rhythm | null): Promise<void> {
  if (rhythm) await _send({ type: 'report_rhythm', ...rhythm })
  await _finish()
}

async function _finish(): Promise<void> {
  if (!_session) return
  const result = await _session.finish()
  metrics.value = result.metrics
  track('sim_finish', {
    sim: 'pacemaker',
    scenario_id: _entryId(),
    mode: random ? 'random' : 'pick',
    ..._levelParams(),
    duration_s: (durationS.value = Math.round((performance.now() - _startedAt) / 1000))
  })
  _cleanup(true)
  phase.value = 'result'
}

function _entryId(): string {
  return current.value?.id ?? ''
}

/** GA4 に送る難易度(ランダムなら範囲も) */
const _levelParams = () => levelParams(difficulty.value, random ? range.value : null)

/** 範囲を変えたら覚え、いまの症例が範囲の外なら、始めの画面のまま引き直す */
function changeRange(next: Difficulty): void {
  range.value = next
  saveRandomRange('pacemaker', next)
  if (!withinRange(difficulty.value, next)) void _load(true)
}
let _loadGeneration = 0

/** 表示の幅に合わせて描く細かさを変える(全画面の出入り・窓の大きさが変わったとき) */
function _fit(): void {
  // 全画面の出入りは、クラスが変わって配置が決まった後に測る
  void nextTick(() =>
    requestAnimationFrame(() => {
      scale.refresh()
      if (canvas.value) _screen?.fitTo(canvas.value.clientWidth, immersive.rotated.value)
    })
  )
}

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
      ? pickRandomEntry(await loadScenarioIndex('pacemaker'), _entryId(), entry =>
          withinRange(difficultyOf('pacemaker', entry.id), range.value)
        )
      : current.value
    if (!entry) throw new Error('no scenario')
    const json = await loadScenarioJson(entry)
    // 後から押した範囲の読み込み・始めた後に届いた読み込みは捨てる
    if (generation !== _loadGeneration || (quiet && phase.value !== 'intro')) return
    picking.value = false
    current.value = entry
    _scenarioJson = json
    doc.value = parseScenarioDoc(json)
    phase.value = 'intro'
  } catch {
    if (generation !== _loadGeneration) return
    picking.value = false
    // 範囲を変えた引き直しの失敗は、始めの画面(前の症例)を残す
    if (!quiet) phase.value = 'failed'
  }
}

onMounted(() => {
  if (random) range.value = loadRandomRange('pacemaker')
  void _load()
})

onBeforeUnmount(_cleanup)
</script>

<template>
  <div :data-sim-phase="phase">
    <div v-if="phase === 'loading'" class="h-1 w-full overflow-hidden rounded bg-teal-100">
      <div class="h-full w-1/3 animate-pulse bg-teal-600" />
    </div>
    <p
      v-else-if="phase === 'failed'"
      class="rounded-xl bg-red-50 px-4 py-3 text-red-800"
      data-testid="pm-failed"
    >
      {{ t('シミュレータを始められませんでした。') }}
    </p>

    <section
      v-if="doc && phase === 'intro'"
      class="mx-2 mt-2 max-w-2xl rounded-2xl border border-slate-200 p-6"
    >
      <RandomRangePicker
        v-if="random"
        class="mb-4 border-b border-slate-100 pb-4"
        :range="range"
        :difficulty="difficulty"
        @change="changeRange"
      />
      <p v-else class="mb-3"><DifficultyBadge :difficulty="difficulty" /></p>
      <p class="text-sm leading-relaxed">
        {{
          t(
            'ペースメーカを植え込んだ患者のチェックです。心電図と心内心電図から調律を見分け、必要なテストをして、適切な設定にしてください。'
          )
        }}
      </p>
      <h2 class="mt-4 text-sm font-bold">{{ t('目標') }}</h2>
      <ul class="mt-2 list-disc space-y-1 pl-6 text-sm">
        <li>{{ t('調律と機器・リードの問題を見分ける') }}</li>
        <li>{{ t('閾値を測って保存する') }}</li>
        <li>{{ t('テスト中の心停止を短くする') }}</li>
        <li>{{ t('安全域をとった出力に設定する') }}</li>
      </ul>
      <div class="mt-6 flex justify-end">
        <button
          type="button"
          class="rounded-xl bg-teal-700 px-6 py-2.5 font-bold text-white hover:bg-teal-800 disabled:cursor-wait disabled:opacity-60"
          :disabled="picking"
          data-testid="pm-start"
          @click="start"
        >
          {{ t('始める') }}
        </button>
      </div>
    </section>

    <!-- 通常表示はヘッダーと操作列の高さを引き、従来の幅上限(78rem)から画面の縦横比に合わせて広げる -->
    <div
      v-if="phase === 'playing' || phase === 'findings'"
      v-show="phase === 'playing'"
      :class="
        immersive.active.value
          ? 'fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-ink-950'
          : 'mx-auto max-w-[max(78rem,calc((100dvh-8rem)*1280/760))]'
      "
      data-testid="pm-stage"
    >
      <div v-if="!immersive.active.value" class="mb-2 flex items-center justify-end gap-2">
        <DifficultyBadge class="mr-auto" :difficulty="difficulty" />
        <!-- 機器の画面の「チェックを終える」と同じ。画面の外からも押せるように -->
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-bold text-white shadow-sm hover:bg-teal-800"
          data-testid="pm-finish-html"
          @click="actions.finish()"
        >
          <SvgIcon :path="mdiFlagCheckered" :size="18" />
          {{ t('チェックを終える') }}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          ref="enterButton"
          data-testid="pm-fullscreen"
          @click="immersive.enter()"
        >
          <SvgIcon :path="mdiFullscreen" :size="20" />
          {{ t('全画面で表示') }}
        </button>
      </div>
      <!-- 全画面では「全画面を終える」とキャンバスを 1 つの箱にし、縦長の画面では箱ごと回す -->
      <div
        :class="[
          'relative flex shrink-0 flex-col items-end',
          immersive.rotated.value ? 'rotate-90' : ''
        ]"
      >
        <FullscreenBar
          v-if="immersive.active.value"
          ref="exitButton"
          @finish="actions.finish()"
          @exit="immersive.exit()"
        />
        <canvas
          ref="canvas"
          :class="[
            'block touch-none rounded-lg',
            immersive.active.value ? '' : 'aspect-[1280/760] w-full'
          ]"
          :style="canvasStyle"
          data-testid="pm-canvas"
        />
        <!-- 患者(顔と安静・歩行・速歩)。機器の画面の上に重ねる(回した全画面でも一緒に回る) -->
        <PatientDialog
          v-if="patientOpen"
          :level="view?.activity ?? 0"
          @select="level => actions.setActivity(level)"
          @close="patientOpen = false"
        />
        <!-- 縮尺を合わせる(回した全画面では箱と一緒に回る) -->
        <ScreenScaleDialog
          v-if="scaleOpen"
          :mm-per-css-px="scale.mmPerCssPx.value"
          :estimated="scale.estimated.value"
          :calibrated="scale.calibrated.value !== null"
          @save="scale.save"
          @close="scaleOpen = false"
        />
      </div>
      <p class="sr-only" aria-live="polite" data-testid="pm-status">{{ status }}</p>
      <!-- 全画面では、キーボードで入ったときに見えるよう左下に重ねる -->
      <PacemakerDomControls
        :class="
          immersive.active.value
            ? 'absolute bottom-2 left-2 z-10 max-w-[90vw] bg-white p-2 text-sm'
            : ''
        "
        :screen="() => _screen"
        :actions="actions"
        :view="view"
        :paused="paused"
        :paper-speed="paperSpeed"
      />
    </div>

    <FindingsForm
      v-if="phase === 'findings'"
      @submit="rhythm => void finishWithFindings(rhythm)"
      @skip="void finishWithFindings(null)"
      @back="backToCheck"
    />

    <PacemakerResult
      v-if="doc && metrics && phase === 'result'"
      class="mx-2 max-w-2xl"
      :metrics="metrics"
      :rubric="doc.rubric"
      :doc="doc"
      :record-strip="_record"
      :random="random"
      :scenario-id="current?.id ?? ''"
      :duration-s="durationS"
      @retry="start"
      @next="_load()"
    />

    <ErrorToast ref="toast" />
  </div>
</template>
