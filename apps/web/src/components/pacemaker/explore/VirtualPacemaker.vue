<script setup lang="ts">
/**
 * バーチャルペースメーカー(2026-12-19 オーナー決定)。いつものプログラマの画面と、心臓のパネルを並べる。
 * 心臓のパネル・プリセットで変えた項目だけを、走らせたままコアへ送る(patch_heart・patch_lead・program。エンジン 0.11.0)。
 * 刺激が捕捉したかなど、本当に起きていることは波形の下にいつも出す(ゲームでは出さない)。
 * PC は並べ、スマホは「プログラマ / 心臓」を切り替える(シミュレーションは止めない)。点数・記録は無い。状態は URL の #
 */
import FullscreenBar from '@/components/pacemaker/FullscreenBar.vue'
import PacemakerDomControls from '@/components/pacemaker/PacemakerDomControls.vue'
import PatientDialog from '@/components/pacemaker/PatientDialog.vue'
import { statusText } from '@/components/pacemaker/status'
import { useImmersive } from '@/components/pacemaker/useImmersive'
import ErrorToast from '@/components/ui/ErrorToast.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import { track } from '@/scripts/analytics'
import { baseScenarioJson } from '@/sim/pacemaker/explore/baseScenario'
import { decodeHash, encodeHash } from '@/sim/pacemaker/explore/hash'
import { baseState, patchCommands, type VirtualState } from '@/sim/pacemaker/explore/heartState'
import {
  presetById,
  presetProgram,
  presetState,
  type Preset
} from '@/sim/pacemaker/explore/presets'
import type { FrameMessage } from '@/sim/pacemaker/protocol'
import type { ScreenActions } from '@/sim/pacemaker/screen/actions'
import { PacemakerScreen } from '@/sim/pacemaker/screen/PacemakerScreen'
import { EMERGENCY } from '@/sim/pacemaker/screen/theme'
import { PacemakerSession } from '@/sim/pacemaker/session'
import type { Command, SimEvent, View } from '@/sim/pacemaker/types'
import { mdiFullscreen } from '@mdi/js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import ConductionHeart from './ConductionHeart.vue'
import HeartPanel from './HeartPanel.vue'

const t = useT()
const toast = ref<{ show: (text: string) => void } | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const view = shallowRef<View | null>(null)
const paused = ref(false)
/** シミュレーションの速さ(刺激伝導系の絵の時計に使う) */
const speed = ref(1)
const conduction = ref<{ push(tick: number, events: readonly SimEvent[]): void } | null>(null)
/** 刺激伝導系の絵が不応期・室房伝導の長さに使う */
const conductionContext = computed(() => ({
  aErpMs: state.value.heart.aErpMs,
  vErpMs: state.value.heart.vErpMs,
  vaConductionMs: state.value.heart.vaConductionMs
}))
const patientOpen = ref(false)
const failed = ref(false)
/** スマホで出している側 */
const tab = ref<'programmer' | 'heart'>('programmer')
const immersive = useImmersive(_fit)
const status = computed(() => statusText(view.value, t))
const enterButton = ref<HTMLButtonElement | null>(null)
const exitButton = ref<{ focus: () => void } | null>(null)

const _initial = decodeHash(location.hash)
const preset = shallowRef<Preset | undefined>(_initial.preset)
const state = ref<VirtualState>(_initial.state)

let _session: PacemakerSession | null = null
let _screen: PacemakerScreen | null = null
let _queued: FrameMessage[] = []
let _testStart: Promise<boolean> | null = null
let _ready = false
/** コアに当て終えた心臓の状態と、機器の設定を変えたプリセット(次に変えるときの差分のもと) */
let _applied: VirtualState = baseState()
let _appliedPreset: Preset | undefined
/** コマンドは順に送る(前の変更が当たってから次を送る) */
let _chain: Promise<unknown> = Promise.resolve()
let _debounce: ReturnType<typeof setTimeout> | null = null

const _clone = (value: VirtualState): VirtualState =>
  JSON.parse(JSON.stringify(value)) as VirtualState

/** プリセットが変えた機器の設定の説明(パネルに出す) */
const deviceNote = computed(() => {
  const change = presetProgram(undefined, preset.value)
  if (!change) return ''
  const parts = Object.entries(change).map(([key, raw]) => {
    const value = Number(raw)
    switch (key) {
      case 'mode':
        return t('モード {mode}', { mode: String(raw) })
      case 'mode_switch':
        return raw ? t('モードスイッチ オン') : t('モードスイッチ オフ')
      case 'lower_rate_bpm':
        return t('下限レート {value} /分', { value })
      case 'upper_rate_bpm':
        return t('上限レート {value} /分', { value })
      case 'av_delay_ms':
        return t('AV ディレイ {value} ms', { value })
      case 'pv_delay_ms':
        return t('PV ディレイ {value} ms', { value })
      case 'pvarp_ms':
        return t('PVARP {value} ms', { value })
      case 'a_sensitivity_uv':
        return t('心房の感度 {value} mV', { value: value / 1000 })
      case 'v_sensitivity_uv':
        return t('心室の感度 {value} mV', { value: value / 1000 })
      case 'a_amplitude_cv':
        return t('心房の出力 {value} V', { value: value / 100 })
      default:
        return `${key} ${String(raw)}`
    }
  })
  return t('この現象のため、機器の設定も変えました: {items}', { items: parts.join('・') })
})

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

function _enqueue(commands: Command[]): void {
  if (commands.length === 0) return
  _chain = _chain.then(async () => {
    for (const command of commands) await _send(command)
  })
}

/** プリセットと心臓の状態を、まとめてコアへ当てる(前のプリセットの機器の設定はもとに戻す) */
function _applyTarget(
  next: Preset | undefined,
  target: VirtualState,
  activity: number | null
): void {
  const commands: Command[] = []
  const program = presetProgram(_appliedPreset, next)
  if (program) commands.push({ type: 'program', ...program })
  commands.push(...patchCommands(_applied, target))
  if (activity !== null) commands.push({ type: 'set_activity', level: activity })
  _appliedPreset = next
  _applied = _clone(target)
  _enqueue(commands)
}

function selectPreset(id: string): void {
  const next = presetById(id)
  if (!next) return
  if (_debounce) clearTimeout(_debounce)
  preset.value = next
  state.value = presetState(next)
  if (_ready) _applyTarget(next, state.value, next.activity ?? 0)
  _writeHash()
  track('explore_preset', { sim: 'pacemaker', preset: id })
}

function setActivity(level: number): void {
  void _send({ type: 'set_activity', level })
}

// パネルで値を動かしている間はまとめ、止まったら変わった項目だけを送る
watch(
  state,
  () => {
    if (_debounce) clearTimeout(_debounce)
    _debounce = setTimeout(() => {
      _debounce = null
      if (!_ready) return
      const commands = patchCommands(_applied, state.value)
      _applied = _clone(state.value)
      _enqueue(commands)
      _writeHash()
    }, 200)
  },
  { deep: true }
)

function _writeHash(): void {
  history.replaceState(history.state, '', `#${encodeHash(preset.value, state.value)}`)
}

/** 共有のリンクを開き直したとき・戻ったとき */
function _onHashChange(): void {
  const next = decodeHash(location.hash)
  if (encodeHash(next.preset, next.state) === encodeHash(preset.value, state.value)) return
  if (_debounce) clearTimeout(_debounce)
  preset.value = next.preset
  state.value = next.state
  if (_ready) _applyTarget(next.preset, next.state, next.preset?.activity ?? 0)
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
  setActivity,
  emergency: () => void _emergency(),
  setSpeed: value => {
    speed.value = value
    paused.value = value === 0
    _session?.setSpeed(value)
  },
  openPatient: () => (patientOpen.value = true),
  // エピソードの記録は無い(もとのシナリオは空)
  recordEpisode: () => Promise.reject(new Error('no episodes')),
  // ホームの大きいボタンは「心臓を初めに戻す」にする
  finish: () => selectPreset('normal'),
  finishLabel: '心臓を初めに戻す'
}

async function _emergency(): Promise<void> {
  const started = _testStart
  _testStart = null
  if (started && (await started)) await _send({ type: 'stop_threshold_test' })
  if (view.value?.sensing) await _send({ type: 'stop_sensing_test' })
  await _send({ type: 'program', ...EMERGENCY })
}

function _fail(message: string): void {
  _cleanup()
  failed.value = true
  toast.value?.show(message)
}

function _cleanup(): void {
  _screen?.destroy()
  _screen = null
  _session?.dispose()
  _session = null
  _queued = []
  _ready = false
}

async function _onReady(initial: View, channels: number): Promise<void> {
  view.value = initial
  if (!canvas.value) return
  _screen = await PacemakerScreen.create(canvas.value, initial, channels, t, actions, null)
  _screen.showTruth(t)
  // 問い合わせの手間を省き、開いたらすぐ波形とホームを出す
  _screen.interrogate()
  for (const frame of _queued) _screen.pushFrame(frame)
  _queued = []
  _ready = true
  _applied = baseState()
  _appliedPreset = undefined
  _applyTarget(preset.value, state.value, preset.value?.activity ?? 0)
  _fit()
}

function _start(): void {
  const seed = crypto.getRandomValues(new BigUint64Array(1))[0]?.toString() ?? '1'
  _session = new PacemakerSession(baseScenarioJson(), seed, {
    onReady: (initial, channels) => {
      _onReady(initial, channels).catch((error: unknown) => _fail(String(error)))
    },
    onFrame: frame => {
      view.value = frame.view
      conduction.value?.push(frame.tick, frame.events)
      if (_screen) _screen.pushFrame(frame)
      else _queued.push(frame)
    },
    onView: next => {
      view.value = next
      _screen?.setView(next)
    },
    onError: _fail
  })
  track('sim_start', { sim: 'pacemaker', mode: 'explore', preset: preset.value?.id ?? '' })
}

/** 表示の幅に合わせて描く細かさを変える(全画面の出入り・窓の大きさ・タブの切り替え) */
function _fit(): void {
  void nextTick(() =>
    requestAnimationFrame(() => {
      if (canvas.value && canvas.value.clientWidth > 0)
        _screen?.fitTo(canvas.value.clientWidth, immersive.rotated.value)
    })
  )
}

watch(tab, () => _fit())
watch(immersive.active, active => {
  void nextTick(() => (active ? exitButton.value : enterButton.value)?.focus())
})

let _resize: ResizeObserver | null = null
onMounted(() => {
  _writeHash()
  _start()
  window.addEventListener('hashchange', _onHashChange)
  if (canvas.value) {
    _resize = new ResizeObserver(() => _fit())
    _resize.observe(canvas.value)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('hashchange', _onHashChange)
  _resize?.disconnect()
  if (_debounce) clearTimeout(_debounce)
  _cleanup()
})

const tabClass = (active: boolean) =>
  [
    'flex-1 rounded-lg px-3 py-1.5 text-sm',
    active ? 'bg-teal-700 font-bold text-white' : 'text-slate-700 hover:bg-slate-100'
  ].join(' ')
</script>

<template>
  <div data-testid="vpm-root">
    <div
      class="sticky top-0 z-20 -mx-2 mb-2 flex gap-1 border-b border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur sm:-mx-4 sm:px-4 lg:hidden"
      role="tablist"
    >
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'programmer'"
        :class="tabClass(tab === 'programmer')"
        data-testid="vpm-tab-programmer"
        @click="tab = 'programmer'"
      >
        {{ t('プログラマ') }}
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'heart'"
        :class="tabClass(tab === 'heart')"
        data-testid="vpm-tab-heart"
        @click="tab = 'heart'"
      >
        {{ t('心臓') }}
      </button>
    </div>

    <p v-if="failed" class="rounded-xl bg-rose-50 px-4 py-3 text-rose-900" role="alert">
      {{ t('シミュレーションを始められませんでした。ページを読み込み直してください。') }}
    </p>

    <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <!-- プログラマ(スマホでは「心臓」を選んでいる間は隠す。シミュレーションは止めない) -->
      <div
        :class="[
          tab === 'programmer' ? '' : 'max-lg:hidden',
          immersive.active.value
            ? 'fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-ink-950'
            : ''
        ]"
        data-testid="vpm-programmer"
      >
        <div v-if="!immersive.active.value" class="mb-2 flex items-center justify-between gap-2">
          <p class="text-xs text-slate-500">
            {{ t('波形の下に、捕捉・伝導・誤感知など心臓で本当に起きていることを出しています。') }}
          </p>
          <button
            ref="enterButton"
            type="button"
            class="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            data-testid="vpm-fullscreen"
            @click="immersive.enter()"
          >
            <SvgIcon :path="mdiFullscreen" :size="20" />
            {{ t('全画面で表示') }}
          </button>
        </div>
        <div
          :class="[
            'relative flex shrink-0 flex-col items-end',
            immersive.rotated.value ? 'rotate-90' : ''
          ]"
        >
          <FullscreenBar
            v-if="immersive.active.value"
            ref="exitButton"
            no-finish
            @exit="immersive.exit()"
          />
          <canvas
            ref="canvas"
            :class="[
              'block touch-none rounded-lg',
              immersive.active.value ? '' : 'aspect-[1280/760] w-full'
            ]"
            :style="immersive.canvasStyle.value"
            data-testid="vpm-canvas"
          />
          <PatientDialog
            v-if="patientOpen"
            :level="view?.activity ?? 0"
            @select="level => setActivity(level)"
            @close="patientOpen = false"
          />
        </div>
        <p class="sr-only" aria-live="polite">{{ status }}</p>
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
        />
      </div>

      <!-- 心臓のパネル -->
      <aside
        :class="[
          'rounded-xl border border-slate-200 bg-white lg:sticky lg:top-4 lg:flex lg:max-h-[calc(100dvh-2rem)] lg:flex-col',
          tab === 'heart' ? '' : 'max-lg:hidden'
        ]"
        data-testid="vpm-panel"
      >
        <!-- 刺激伝導系の絵(PC は列の上に固定してパネルだけを送る・スマホはタブの下に固定) -->
        <div
          class="sticky top-12 z-10 rounded-t-xl border-b border-slate-200 bg-white/95 px-3 pt-2 pb-1.5 backdrop-blur lg:static lg:shrink-0"
        >
          <ConductionHeart ref="conduction" :speed="speed" :context="conductionContext" />
        </div>
        <div class="p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <HeartPanel
            v-model:state="state"
            :preset="preset"
            :activity="view?.activity ?? 0"
            :device-note="deviceNote"
            @preset="selectPreset"
            @activity="setActivity"
          />
        </div>
      </aside>
    </div>
    <ErrorToast ref="toast" />
  </div>
</template>
