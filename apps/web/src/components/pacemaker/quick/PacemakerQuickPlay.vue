<script setup lang="ts">
/**
 * ペースメーカクイック判定(ペースメーカマスターの短縮版。2026-12-17 オーナー決定)。
 * 開いたらすぐ、ランダムの症例の見どころの波形(先に録って繰り返し流す)と機器の情報を出し、
 * 現象 → 対処 を絞った選択肢(初級 3・中級 4・上級 5)から選んで、そのまま結果と解説へ進む。
 * どの症例かは結果まで出さない。記録はペースメーカマスターと共通(mode quick)。
 * 答える前も機器の設定を変えて、その設定で録り直した見どころを確かめられる(2026-12-21 オーナー決定・点は変えない)
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { mdiChevronRight } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import DifficultyBadge from '@/components/gamification/DifficultyBadge.vue'
import QuickResultActions from '@/components/gamification/QuickResultActions.vue'
import {
  levelParams,
  loadRandomRange,
  saveRandomRange,
  withinRange,
  type Difficulty
} from '@/gamification/difficulty'
import { useT } from '@/i18n'
import { difficultyOf } from '@/scenarios/caseDifficulty'
import { loadScenarioIndex, loadScenarioJson, type ScenarioEntry } from '@/scenarios/scenarioIndex'
import { track } from '@/scripts/analytics'
import type { RecordingRequest } from '@/sim/pacemaker/episodes'
import { quickClip } from '@/sim/pacemaker/quick/clip'
import {
  actionLabel,
  phenomenonLabel,
  quickChoices,
  type ActionId,
  type PhenomenonId,
  type QuickChoices
} from '@/sim/pacemaker/quick/phenomena'
import { parseScenarioDoc, type ScenarioDoc } from '@/sim/pacemaker/scenarioDoc'
import { PacemakerSession, type Recording } from '@/sim/pacemaker/session'
import type { SettingsChange, View } from '@/sim/pacemaker/types'
import { pickRandomEntry } from '../randomCase'
import PacemakerQuickResult from './PacemakerQuickResult.vue'
import QuickDevicePanel from './QuickDevicePanel.vue'
import QuickScreenCanvas from './QuickScreenCanvas.vue'
import { programmedView, useQuickProgram } from './useQuickProgram'

const t = useT()

type Phase = 'loading' | 'playing' | 'result' | 'failed'
const phase = ref<Phase>('loading')
const current = shallowRef<ScenarioEntry | null>(null)
const doc = shallowRef<ScenarioDoc | null>(null)
const view = shallowRef<View | null>(null)
const clip = shallowRef<(Recording & { fromTick: number; activity: number }) | null>(null)
/** 見どころを録った指定(設定を変えたときに録り直す) */
const clipRequest = shallowRef<RecordingRequest | null>(null)
const choices = shallowRef<QuickChoices | null>(null)
const phenomenon = ref<PhenomenonId | null>(null)
const action = ref<ActionId | null>(null)
/** ランダムの出題の範囲(この難易度まで。通常版のランダムと共通で端末に覚える) */
const range = ref<Difficulty>(3)
const durationS = ref(0)
/** 出題した回の番号(波形の部品を作り直す) */
const round = ref(0)

const scenarioId = computed(() => current.value?.id ?? '')
const difficulty = computed(() => difficultyOf('pacemaker', scenarioId.value))
const atrialLead = computed(() => view.value?.has_a_lead ?? false)
const stripBox = ref<HTMLElement | null>(null)
const step = computed<'phenomenon' | 'action'>(() =>
  phenomenon.value === null ? 'phenomenon' : 'action'
)

let _json = ''
let _session: PacemakerSession | null = null
let _startedAt = 0
let _generation = 0

/** 同じコアをこの症例で回して記録する(結果の解説の決め手の波形・設定を変えた見どころ) */
const recordStrip = (request: RecordingRequest) =>
  _session?.record(_json, request) ?? Promise.reject(new Error('session'))

const programming = useQuickProgram(clip, clipRequest, recordStrip)
/** いまの設定(変えた設定を重ねたもの) */
const shownView = computed(() =>
  view.value ? programmedView(view.value, programming.change.value) : null
)

/** 送った設定で録り直す。録り直せたら、スマホでは波形が見える所まで戻す */
async function program(change: SettingsChange): Promise<void> {
  if (!(await programming.program(change))) return
  // 録り直しを待つ間に答えて結果へ進んだら、問題の画面の操作として数えない
  if (phase.value !== 'playing') return
  track('quick_program', { sim: 'pacemaker', scenario_id: scenarioId.value, phase: 'question' })
  const box = stripBox.value
  if (box && box.getBoundingClientRect().top < 0) box.scrollIntoView({ behavior: 'smooth' })
}

const _levelParams = () => levelParams(difficulty.value, range.value)

/** 症例の設定(View)を受け取る。シミュレーションは進めない(波形は録ったものを流す) */
function _openSession(json: string): Promise<View> {
  _session?.dispose()
  const seed = crypto.getRandomValues(new BigUint64Array(1))[0]?.toString() ?? '1'
  return new Promise((resolve, reject) => {
    const session = new PacemakerSession(json, seed, {
      onReady: initial => resolve(initial),
      onFrame: () => {},
      onView: () => {},
      onError: message => reject(new Error(message))
    })
    session.setSpeed(0)
    _session = session
  })
}

/** ランダムに症例を選び、見どころを録って出題する(前と違う症例) */
async function load(): Promise<void> {
  const generation = ++_generation
  phase.value = 'loading'
  phenomenon.value = null
  action.value = null
  programming.reset()
  try {
    const entry = pickRandomEntry(await loadScenarioIndex('pacemaker'), scenarioId.value, item =>
      withinRange(difficultyOf('pacemaker', item.id), range.value)
    )
    if (!entry) throw new Error('no scenario')
    const json = await loadScenarioJson(entry)
    // 読み込みを待つ間に画面を離れたら、Worker を作らない
    if (generation !== _generation) return
    const parsed = parseScenarioDoc(json)
    const initial = await _openSession(json)
    const spec = quickClip(parsed, entry.id)
    const recording = await _session!.record(json, spec.request)
    if (generation !== _generation) return
    _json = json
    current.value = entry
    doc.value = parsed
    view.value = initial
    clip.value = { ...recording, fromTick: spec.fromTick, activity: spec.activity }
    clipRequest.value = spec.request
    choices.value = quickChoices(entry.id, difficultyOf('pacemaker', entry.id))
    round.value++
    phase.value = 'playing'
    _startedAt = performance.now()
    track('sim_start', {
      sim: 'pacemaker',
      scenario_id: entry.id,
      mode: 'quick',
      ..._levelParams()
    })
  } catch {
    if (generation === _generation) phase.value = 'failed'
  }
}

function choosePhenomenon(id: PhenomenonId): void {
  phenomenon.value = id
}

function chooseAction(id: ActionId): void {
  action.value = id
  durationS.value = Math.round((performance.now() - _startedAt) / 1000)
  track('sim_finish', {
    sim: 'pacemaker',
    scenario_id: scenarioId.value,
    mode: 'quick',
    ..._levelParams(),
    duration_s: durationS.value
  })
  phase.value = 'result'
}

/** 範囲は次の問題から効く(結果の画面で選ぶ) */
function changeRange(next: Difficulty): void {
  range.value = next
  saveRandomRange('pacemaker', next)
}

const _ACTIVITY = { 1: '歩行', 2: '速歩' } as const
const activityText = computed(() => {
  const level = clip.value?.activity ?? 0
  return level === 1 || level === 2 ? t(_ACTIVITY[level]) : null
})

onMounted(() => {
  range.value = loadRandomRange('pacemaker')
  void load()
})

onBeforeUnmount(() => {
  _generation++
  _session?.dispose()
  _session = null
})
</script>

<template>
  <div :data-sim-phase="phase">
    <div v-if="phase === 'loading'" class="h-1 w-full overflow-hidden rounded bg-sim-100">
      <div class="h-full w-1/3 animate-pulse bg-sim-600" />
    </div>
    <p
      v-else-if="phase === 'failed'"
      class="rounded-xl bg-red-50 px-4 py-3 text-red-800"
      data-testid="pmq-failed"
    >
      {{ t('シミュレータを始められませんでした。') }}
    </p>

    <div
      v-if="phase === 'playing' && clip && doc && choices"
      class="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]"
      data-testid="pmq-stage"
    >
      <div class="space-y-3">
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <DifficultyBadge :difficulty="difficulty" multiplier />
          <span class="font-medium text-slate-700">
            {{ t('モード') }} {{ view?.permanent.mode }}
          </span>
          <span
            v-if="activityText"
            class="border-l border-slate-300 pl-2 font-medium text-amber-800"
            data-testid="pmq-activity"
          >
            {{ t('患者の活動: {level}', { level: activityText }) }}
          </span>
          <span class="text-slate-500">{{ t('見どころを繰り返し再生しています') }}</span>
        </div>
        <!-- 波形・いまの設定・「設定を変える」と設定の画面を 1 枚の絵に描く(2026-12-21 オーナー決定)。
             リード・電池・推移はその下(スマホ・タブレットは畳む。2026-12-17 オーナー指示) -->
        <div ref="stripBox" class="scroll-mt-16">
          <QuickScreenCanvas
            v-if="programming.clip.value && shownView"
            :key="`screen-${round}`"
            :clip="programming.clip.value"
            :revision="programming.revision.value"
            :atrial-lead="atrialLead"
            :view="shownView"
            :busy="programming.busy.value"
            :failed="programming.failed.value"
            :changed="programming.changed.value"
            @program="program"
            @reset="programming.reset()"
          />
        </div>
        <details class="group lg:hidden" data-testid="pmq-device-toggle">
          <summary
            class="cursor-pointer px-1 py-2 text-sm font-medium text-slate-700 hover:text-sim-800"
          >
            {{ t('リード・電池・測定値の推移') }}
          </summary>
          <QuickDevicePanel class="mt-3" :view="shownView" :history="doc.history" part="rest" />
        </details>
        <QuickDevicePanel
          class="hidden lg:block"
          :view="shownView"
          :history="doc.history"
          part="rest"
        />
      </div>

      <aside
        class="sticky bottom-0 z-10 -mx-2 border-t border-sim-200 bg-sim-50 px-3 pt-3 pb-4 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] sm:-mx-4 sm:px-4 lg:static lg:mx-0 lg:self-start lg:rounded-2xl lg:border lg:p-4 lg:shadow-none"
        data-testid="pmq-answer"
        :data-step="step"
      >
        <template v-if="step === 'phenomenon'">
          <!-- 答える所は目立たせる(2026-12-21 オーナー指示) -->
          <h2 class="flex items-center gap-2 text-base font-bold text-sim-900">
            <span class="rounded-full bg-sim-600 px-2 py-0.5 text-xs text-white">1/2</span>
            {{ t('起きている現象は?') }}
          </h2>
          <div
            class="mt-3 grid gap-px overflow-hidden rounded-xl bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-1"
          >
            <button
              v-for="id in choices.phenomena"
              :key="id"
              type="button"
              class="flex min-h-11 items-center justify-between gap-3 bg-white px-3 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-sim-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sim-600 sm:max-lg:odd:last:col-span-full"
              :data-testid="`pmq-phenomenon-${id}`"
              @click="choosePhenomenon(id)"
            >
              {{ t(phenomenonLabel(id)) }}
              <SvgIcon :path="mdiChevronRight" :size="18" class="text-slate-400" />
            </button>
          </div>
        </template>
        <template v-else>
          <p class="text-xs text-slate-500">
            {{ t('現象') }}:
            <span class="font-bold text-slate-800">{{ t(phenomenonLabel(phenomenon!)) }}</span>
          </p>
          <h2 class="mt-1 flex items-center gap-2 text-base font-bold text-sim-900">
            <span class="rounded-full bg-sim-600 px-2 py-0.5 text-xs text-white">2/2</span>
            {{ t('対処は?') }}
          </h2>
          <div
            class="mt-3 grid gap-px overflow-hidden rounded-xl bg-slate-200 ring-1 ring-slate-200 sm:grid-cols-2 lg:grid-cols-1"
          >
            <button
              v-for="id in choices.actions"
              :key="id"
              type="button"
              class="flex min-h-11 items-center justify-between gap-3 bg-white px-3 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-sim-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sim-600 sm:max-lg:odd:last:col-span-full"
              :data-testid="`pmq-action-${id}`"
              @click="chooseAction(id)"
            >
              {{ t(actionLabel(id)) }}
              <SvgIcon :path="mdiChevronRight" :size="18" class="text-slate-400" />
            </button>
          </div>
          <button
            type="button"
            class="mt-2 text-sm font-medium text-sim-700 hover:underline"
            data-testid="pmq-back"
            @click="phenomenon = null"
          >
            {{ t('現象を選び直す') }}
          </button>
        </template>
      </aside>
    </div>

    <PacemakerQuickResult
      v-if="phase === 'result' && doc && choices && phenomenon && action"
      :doc="doc"
      :scenario-id="scenarioId"
      :answer="choices.answer"
      :report="{ phenomenon, action }"
      :duration-s="durationS"
      :record-strip="recordStrip"
      :clip="clip"
      :clip-request="clipRequest"
      :view="view"
    >
      <template #actions>
        <QuickResultActions
          sim="pacemaker"
          :range="range"
          :difficulty="difficulty"
          @change="changeRange"
          @next="load()"
        />
      </template>
    </PacemakerQuickResult>
  </div>
</template>
