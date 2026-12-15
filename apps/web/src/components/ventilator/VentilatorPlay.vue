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
import { useT } from '@/i18n'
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
import VentExamPanel from '@/components/ventilator/VentExamPanel.vue'
import VentFindingsForm from '@/components/ventilator/VentFindingsForm.vue'
import VentGameBar from '@/components/ventilator/VentGameBar.vue'
import VentIntro from '@/components/ventilator/VentIntro.vue'
import VentPatientCard from '@/components/ventilator/VentPatientCard.vue'
import VentQuestionPanel from '@/components/ventilator/VentQuestionPanel.vue'
import VentResult from '@/components/ventilator/VentResult.vue'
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
const tab = ref<VentTab>('room')
/** 加湿の方法(加温加湿器か人工鼻か)。3D で描き分ける */
const humidification = ref<Humidification>('heated')
const random = props.entry === undefined
const sound = useMonitorSound(t)
const immersive = useVentFullscreen(() => stage.value?.fit())
/** three.js のレンダラーの貸し借り(ベッドサイドの 3D が貸し、レントゲンが借りる) */
const lender = new RendererLender()
const xrays = useChestXrays(lender)
let _scenarioJson = ''
let _session: VentilatorSession | null = null
let _startedAt = 0

const elapsedMs = computed(() => view.value?.tick ?? 0)
const drill = computed(() => doc.value?.kind === 'drill')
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
  return _session ? _session.send(command) : Promise.reject(new Error('no session'))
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
  speed.value = 1
  tab.value = drill.value ? 'control' : 'room'
  phase.value = 'playing'
  immersive.start()
  _startedAt = performance.now()
  track('sim_start', {
    sim: 'ventilator',
    scenario_id: _entryId(),
    mode: random ? 'random' : 'pick'
  })
  await nextTick()
  _session?.dispose()
  const seed = crypto.getRandomValues(new BigUint64Array(1))[0]?.toString() ?? '1'
  _session = new VentilatorSession(_scenarioJson, seed, {
    onReady: ready => {
      view.value = ready.view
      stage.value
        ?.start(ready.spec, ready.channels, ready.sampleIntervalMs, ready.view)
        .catch((error: unknown) => _fail(String(error)))
    },
    onFrame: frame => {
      view.value = frame.view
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
  durationS.value = Math.round((performance.now() - _startedAt) / 1000)
  track('sim_finish', {
    sim: 'ventilator',
    scenario_id: _entryId(),
    mode: random ? 'random' : 'pick',
    duration_s: durationS.value
  })
  _cleanup()
  phase.value = 'result'
}

function _entryId(): string {
  return current.value?.id ?? ''
}

/** 症例を読み込んで、始める前の画面にする。ランダムなら前と違う症例を選ぶ */
async function _load(): Promise<void> {
  phase.value = 'loading'
  doc.value = null
  metrics.value = null
  try {
    if (random) current.value = pickRandomEntry(await loadScenarioIndex('ventilator'), _entryId())
    if (!current.value) throw new Error('no scenario')
    _scenarioJson = await loadScenarioJson(current.value)
    doc.value = parseVentScenarioDoc(_scenarioJson)
    humidification.value = humidificationOf(_scenarioJson)
    phase.value = 'intro'
  } catch {
    phase.value = 'failed'
  }
}

onMounted(() => void _load())
onBeforeUnmount(() => {
  _cleanup()
  xrays.reset()
})
</script>

<template>
  <div>
    <div v-if="phase === 'loading'" class="h-1 w-full overflow-hidden rounded bg-teal-100">
      <div class="h-full w-1/3 animate-pulse bg-teal-600" />
    </div>
    <p
      v-else-if="phase === 'failed'"
      class="rounded-xl bg-red-50 px-4 py-3 text-red-800"
      data-testid="vent-failed"
    >
      {{ t('シミュレータを始められませんでした。') }}
    </p>

    <VentIntro v-if="doc && phase === 'intro'" :doc="doc" @start="start" />

    <div
      v-if="phase === 'playing' || phase === 'findings'"
      v-show="phase === 'playing'"
      :class="immersive.playClass.value"
      data-testid="vent-play"
    >
      <VentGameBar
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
      />
      <VentPatientCard v-if="doc?.patient" class="mt-1" :patient="doc.patient" />
      <VentQuestionPanel
        v-if="drill && view"
        :questions="view.questions"
        :busy="busy"
        @ask="askQuestion"
        @answer="answerQuestion"
        @finish="toFindings"
      />
      <VentStage
        ref="stage"
        v-model:tab="tab"
        class="mt-1"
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
    <section
      v-if="phase === 'findings' && drill"
      class="mx-2 mt-2 max-w-2xl rounded-2xl border border-slate-200 p-6"
      data-testid="vent-drill-finish"
    >
      <p class="text-sm">
        {{
          unanswered > 0
            ? t('答えていない問いが {count} 個あります。答えていない問いは不正解になります。', {
                count: unanswered
              })
            : t('すべての問いに答えました。正誤は結果の画面で出します。')
        }}
      </p>
      <div class="mt-6 flex justify-end gap-2">
        <button
          type="button"
          class="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
          data-testid="vent-back"
          @click="backToPlay"
        >
          {{ t('プレイに戻る') }}
        </button>
        <button
          type="button"
          class="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          :disabled="busy"
          data-testid="vent-finish"
          @click="finish"
        >
          {{ t('終えて結果へ') }}
        </button>
      </div>
    </section>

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
      @retry="start"
      @next="_load"
    />

    <ErrorToast ref="toast" />
  </div>
</template>
