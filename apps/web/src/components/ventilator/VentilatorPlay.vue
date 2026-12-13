<script setup lang="ts">
/**
 * 人工呼吸器マスターのプレイの画面(docs/specs/ventilator-screen.md)。状態は loading → intro → playing → findings → result。
 * プレイ中は題(症例の番号・診断)を出さない。PC(1024 px 以上)は 2 列、スマホは縦向きで上 2 区画(モニターと呼吸器の波形)を
 * いつも出し、下をタブ(操作・機器・患者・検査)で切り替える。WebGL はページ全体で three.js の 1 つだけ(PixiJS は canvas の描画)
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { pickRandomEntry } from '@/components/pacemaker/randomCase'
import { useImmersive } from '@/components/pacemaker/useImmersive'
import ErrorToast from '@/components/ui/ErrorToast.vue'
import { useT } from '@/i18n'
import { track } from '@/scripts/analytics'
import { loadScenarioIndex, loadScenarioJson, type ScenarioEntry } from '@/scenarios/scenarioIndex'
import { parseVentScenarioDoc, type VentScenarioDoc } from '@/sim/ventilator/scenarioDoc'
import { VentilatorSession } from '@/sim/ventilator/session'
import type { Command, Metrics, View } from '@/sim/ventilator/types'
import type { WaitKind } from '@/sim/ventilator/waits'
import VentExamPanel from './VentExamPanel.vue'
import VentGameBar from './VentGameBar.vue'
import VentIntro from './VentIntro.vue'
import VentResultStub from './VentResultStub.vue'
import type { StageApi, VentTab } from './stage'
import VentStage from './VentStage.vue'
import { useMonitorSound } from './useMonitorSound'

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
const current = shallowRef<ScenarioEntry | null>(props.entry ?? null)
const speed = ref(1)
const skipping = ref(false)
const tab = ref<VentTab>('control')
const random = props.entry === undefined
const sound = useMonitorSound(t)
const immersive = useImmersive(() => stage.value?.fit(), { landscape: false })
let _scenarioJson = ''
let _session: VentilatorSession | null = null
let _startedAt = 0

const elapsedMs = computed(() => view.value?.tick ?? 0)

// モニタのアラームの音は、モニタのアラームに合わせて鳴らす(スイッチが切なら鳴らない)
watch(view, next => {
  if (phase.value === 'playing') sound.update(next)
})

// 遊んでいる間だけ全画面にする(所見・結果・失敗のときは必ず抜ける)
watch(phase, next => {
  if (next !== 'playing') {
    void immersive.exit()
    sound.stop()
  }
})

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
  speed.value = 1
  tab.value = 'control'
  phase.value = 'playing'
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
  _session?.setSpeed(speed.value)
  void nextTick(() => stage.value?.fit())
}

async function finish(): Promise<void> {
  if (!_session) return
  const result = await _session.finish()
  metrics.value = result.metrics
  track('sim_finish', {
    sim: 'ventilator',
    scenario_id: _entryId(),
    mode: random ? 'random' : 'pick',
    duration_s: Math.round((performance.now() - _startedAt) / 1000)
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
    phase.value = 'intro'
  } catch {
    phase.value = 'failed'
  }
}

onMounted(() => void _load())
onBeforeUnmount(_cleanup)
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
      :class="immersive.active.value ? 'fixed inset-0 z-50 overflow-y-auto bg-ink-950 p-1' : 'px-1'"
      data-testid="vent-play"
    >
      <VentGameBar
        :elapsed-ms="elapsedMs"
        :speed="speed"
        :fullscreen="immersive.active.value"
        :sound="sound.enabled.value"
        :skipping="skipping"
        @speed="setSpeed"
        @findings="toFindings"
        @fullscreen="immersive.enter()"
        @exit-fullscreen="immersive.exit()"
        @sound="sound.toggle()"
      />
      <VentStage
        ref="stage"
        v-model:tab="tab"
        class="mt-1"
        :active="phase === 'playing'"
        :send="sendFromPanel"
      >
        <template #exam>
          <VentExamPanel
            :view="view"
            :skipping="skipping"
            @draw-abg="sendAndWait({ type: 'draw_abg' }, 'abg')"
            @xray="sendAndWait({ type: 'xray' }, 'xray')"
          />
        </template>
      </VentStage>
    </div>

    <section
      v-if="phase === 'findings'"
      class="mx-2 mt-2 max-w-2xl rounded-2xl border border-slate-200 p-6"
      data-testid="vent-findings"
    >
      <p class="text-sm">
        {{
          doc?.kind === 'drill'
            ? t('問いの画面は手順 6 で作ります。')
            : t('所見の入力は手順 6 で作ります。')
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
          class="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800"
          data-testid="vent-finish"
          @click="finish"
        >
          {{ t('終えて結果へ') }}
        </button>
      </div>
    </section>

    <VentResultStub
      v-if="doc && metrics && phase === 'result'"
      class="mx-2 max-w-3xl"
      :doc="doc"
      :metrics="metrics"
      :random="random"
      @retry="start"
      @next="_load"
    />

    <ErrorToast ref="toast" />
  </div>
</template>
