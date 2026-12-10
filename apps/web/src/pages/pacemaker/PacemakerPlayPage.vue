<script setup lang="ts">
import PacemakerDomControls from '@/components/pacemaker/PacemakerDomControls.vue'
import PacemakerResult from '@/components/pacemaker/PacemakerResult.vue'
import { useT } from '@/i18n'
import { loadScenarioIndex, loadScenarioJson } from '@/scenarios/scenarioIndex'
import { formatVolts } from '@/sim/pacemaker/format'
import type { FrameMessage } from '@/sim/pacemaker/protocol'
import { parseScenarioDoc, type ScenarioDoc } from '@/sim/pacemaker/scenarioDoc'
import type { ScreenActions } from '@/sim/pacemaker/screen/actions'
import { PacemakerScreen } from '@/sim/pacemaker/screen/PacemakerScreen'
import { EMERGENCY } from '@/sim/pacemaker/screen/theme'
import { PacemakerSession } from '@/sim/pacemaker/session'
import { modeLabel, type Command, type Metrics, type View } from '@/sim/pacemaker/types'
import { useQuasar } from 'quasar'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'

const props = defineProps<{ scenarioId: string }>()

const t = useT()
const $q = useQuasar()

type Phase = 'loading' | 'intro' | 'playing' | 'result' | 'missing' | 'failed'
const phase = ref<Phase>('loading')
const doc = shallowRef<ScenarioDoc | null>(null)
const view = shallowRef<View | null>(null)
const metrics = shallowRef<Metrics | null>(null)
const paused = ref(false)
/** 一覧の中の順番(1 から)。症例の内容が分からない呼び名に使う */
const caseNumber = ref(0)
const canvas = ref<HTMLCanvasElement | null>(null)

let _scenarioJson = ''
let _session: PacemakerSession | null = null
let _screen: PacemakerScreen | null = null
let _queued: FrameMessage[] = []
let _testStart: Promise<boolean> | null = null

const status = computed(() => {
  const current = view.value
  if (!current) return ''
  return t('モード {mode}・出力 {amplitude}・{state}', {
    mode: modeLabel(current.output.mode, current.output.rate_response),
    amplitude: current.has_a_lead
      ? `A ${formatVolts(current.output.a_amplitude_cv)} / V ${formatVolts(current.output.v_amplitude_cv)}`
      : formatVolts(current.output.v_amplitude_cv),
    state: current.test || current.sensing ? t('テスト中') : t('通常')
  })
})

/** 操作を送る。受け付けられなければ理由を出して false を返す */
async function _send(command: Command): Promise<boolean> {
  if (!_session) return false
  try {
    await _session.send(command)
    return true
  } catch (error) {
    $q.notify({ type: 'negative', message: error instanceof Error ? error.message : String(error) })
    return false
  }
}

const actions: ScreenActions = {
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
    _session?.setSpeed(speed)
  },
  finish: () => void _finish()
}

/** テスト中なら止めてから、緊急 VVI の設定を送る */
async function _emergency(): Promise<void> {
  const started = _testStart
  _testStart = null
  if (started && (await started)) await _send({ type: 'stop_threshold_test' })
  if (view.value?.sensing) await _send({ type: 'stop_sensing_test' })
  await _send({ type: 'program', ...EMERGENCY })
}

function _cleanup(): void {
  _screen?.destroy()
  _screen = null
  _session?.dispose()
  _session = null
  _queued = []
  _testStart = null
}

function _fail(message: string): void {
  _cleanup()
  phase.value = 'failed'
  $q.notify({ type: 'negative', message })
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
  for (const frame of _queued) _screen.pushFrame(frame)
  _queued = []
}

async function start(): Promise<void> {
  metrics.value = null
  paused.value = false
  phase.value = 'playing'
  await nextTick()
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

async function _finish(): Promise<void> {
  if (!_session) return
  const result = await _session.finish()
  metrics.value = result.metrics
  _cleanup()
  phase.value = 'result'
}

onMounted(async () => {
  try {
    const entries = await loadScenarioIndex('pacemaker')
    const index = entries.findIndex(item => item.id === props.scenarioId)
    const entry = entries[index]
    if (!entry) {
      phase.value = 'missing'
      return
    }
    caseNumber.value = index + 1
    _scenarioJson = await loadScenarioJson(entry)
    doc.value = parseScenarioDoc(_scenarioJson)
    phase.value = 'intro'
  } catch {
    phase.value = 'failed'
  }
})

onBeforeUnmount(_cleanup)
</script>

<template>
  <q-page padding class="tw:mx-auto tw:max-w-7xl">
    <q-linear-progress v-if="phase === 'loading'" indeterminate color="teal-8" />
    <q-banner v-else-if="phase === 'missing'" rounded class="bg-red-1 text-red-10">
      {{ t('シナリオが見つかりません。') }}
    </q-banner>
    <q-banner
      v-else-if="phase === 'failed'"
      rounded
      class="bg-red-1 text-red-10"
      data-testid="pm-failed"
    >
      {{ t('シミュレータを始められませんでした。') }}
    </q-banner>

    <template v-if="doc && (phase === 'intro' || phase === 'playing' || phase === 'result')">
      <h1 class="text-h6 text-weight-bold q-mt-sm q-mb-xs" data-testid="pm-title">
        {{ t('症例 {number}', { number: caseNumber }) }}
      </h1>
    </template>

    <q-card v-if="doc && phase === 'intro'" flat bordered class="tw:max-w-2xl">
      <q-card-section>
        <p class="text-body2 q-mb-md">
          {{
            t(
              'ペースメーカーを植え込んだ患者のチェックです。心電図と心内心電図から調律を見分け、必要なテストをして、適切な設定にしてください。'
            )
          }}
        </p>
        <div class="text-subtitle2 text-weight-bold">{{ t('目標') }}</div>
        <ul class="q-my-sm q-pl-lg">
          <li>{{ t('調律と機器・リードの問題を見分ける') }}</li>
          <li>{{ t('閾値を測って保存する') }}</li>
          <li>{{ t('テスト中の心停止を短くする') }}</li>
          <li>{{ t('安全域をとった出力に設定する') }}</li>
        </ul>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn
          unelevated
          no-caps
          color="teal-8"
          :label="t('始める')"
          data-testid="pm-start"
          @click="start"
        />
      </q-card-actions>
    </q-card>

    <div v-if="phase === 'playing'">
      <canvas
        ref="canvas"
        class="tw:block tw:w-full tw:rounded-lg tw:touch-none"
        style="aspect-ratio: 1280 / 760"
        data-testid="pm-canvas"
      />
      <p class="tw:sr-only" aria-live="polite" data-testid="pm-status">{{ status }}</p>
      <PacemakerDomControls
        :screen="() => _screen"
        :actions="actions"
        :view="view"
        :paused="paused"
      />
    </div>

    <PacemakerResult
      v-if="doc && metrics && phase === 'result'"
      class="tw:max-w-2xl"
      :metrics="metrics"
      :rubric="doc.rubric"
      :debrief="doc.debrief"
      @retry="start"
    />
  </q-page>
</template>
