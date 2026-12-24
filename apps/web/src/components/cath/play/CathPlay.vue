<script setup lang="ts">
/**
 * 心カテマスターの 1 回: 始める(患者の年齢・経過などの背景は出さない)→ 造影を見る(角度・左右を変える)→ 所見入力に進む → 所見 → 結果と解説 → 記録。
 * ペースメーカマスターと同じ流れ。ランダムの出題は、どの症例かを結果まで出さない(題・診断はプレイ中に出さない)。
 * 始めるたびに、冠動脈の走行と心臓の大きさ・傾きのパターンをランダムに選ぶ(同じ症例でも形が変わる。答えは同じ)。
 * quick(心カテクイック判定)は、開いたらすぐ始め(説明の画面を飛ばす)、ベストビューの 2 方向を並べる画面で遊ぶ。
 * 出題はランダム(範囲は心カテマスターのランダムと共通)・記録の mode は quick
 */
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue'
import DifficultyBadge from '@/components/gamification/DifficultyBadge.vue'
import QuickResultActions from '@/components/gamification/QuickResultActions.vue'
import RandomRangePicker from '@/components/gamification/RandomRangePicker.vue'
import ErrorToast from '@/components/ui/ErrorToast.vue'
import { createCathPool } from '@/sim/cath/quiz/casePool'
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
import { parseCathCase, type CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import { judgeCath, type CathSubmission, type CathJudgment } from '@/sim/cath/quiz/judge'
import { caseVariant, pickVariant } from '@/sim/cath/quiz/variants'
import type { ViewSummary } from '@/sim/cath/quiz/viewLog'
import CathFindingsForm from './CathFindingsForm.vue'
import CathResult from './CathResult.vue'
import { provideCathApproach } from '@/components/cath/play/useCathApproach'
import CathStage from './CathStage.vue'
import CathQuickStage from '@/components/cath/quick/CathQuickStage.vue'

const props = defineProps<{ entry?: ScenarioEntry; quick?: boolean }>()
const t = useT()
provideCathApproach()
const toast = ref<{ show: (text: string) => void } | null>(null)

type Phase = 'loading' | 'intro' | 'playing' | 'findings' | 'result' | 'failed'
const phase = ref<Phase>('loading')
/** 範囲を変えて引き直している間(始めるを押せない。押すと範囲の外の症例を遊ぶことになる) */
const picking = ref(false)
const doc = shallowRef<CathCaseDoc | null>(null)
/** いま遊んでいるパターンの症例(冠動脈の走行と心臓の形を変えたもの。結果の 3D も同じ形) */
const played = shallowRef<CathCaseDoc | null>(null)
let _variant: number | null = null
const current = shallowRef<ScenarioEntry | null>(props.entry ?? null)
const random = props.entry === undefined
const stage = ref<{ summary: () => ViewSummary } | null>(null)
const judgment = shallowRef<CathJudgment | null>(null)
/** 始めるたびに増やして、造影の場面を作り直す */
const round = ref(0)
const durationS = ref(0)
let _startedAt = 0

const quick = props.quick === true && random
const _mode = () => (quick ? 'quick' : random ? 'random' : 'pick')
/** ランダムの出題の範囲(この難易度まで。端末に覚える) */
const range = ref<Difficulty>(3)
const _pool = createCathPool()
/** 症例の難易度(点の倍率。始める前から見せる) */
const difficulty = computed(() => difficultyOf('cath', current.value?.id ?? ''))
/** GA4 に送る難易度(ランダムなら範囲も) */
const _levelParams = () => levelParams(difficulty.value, random ? range.value : null)

/** 範囲を変えたら覚え、いまの症例が範囲の外なら、始めの画面のまま引き直す */
function changeRange(next: Difficulty): void {
  if (range.value !== next) _pool.reset()
  range.value = next
  saveRandomRange('cath', next)
  // クイック判定は結果の画面で変える(次の問題から効く)
  if (quick) return
  if (!withinRange(difficulty.value, next)) void load(true)
}
let _loadGeneration = 0

async function start(): Promise<void> {
  judgment.value = null
  if (!doc.value) return
  if (random) _pool.started(doc.value.id)
  _variant = pickVariant(_variant)
  played.value = caseVariant(doc.value, _variant)
  round.value++
  phase.value = 'playing'
  _startedAt = performance.now()
  track('sim_start', {
    sim: 'cath',
    scenario_id: current.value?.id ?? '',
    mode: _mode(),
    ..._levelParams()
  })
  await nextTick()
  window.scrollTo({ top: 0 })
}

function toFindings(): void {
  phase.value = 'findings'
  window.scrollTo({ top: 0 })
}

function backToPlay(): void {
  phase.value = 'playing'
  window.scrollTo({ top: 0 })
}

function finish(answer: CathSubmission | null): void {
  if (!doc.value) return
  const summary = stage.value?.summary() ?? { vessels: [], views: { lca: [], rca: [] } }
  judgment.value = judgeCath(doc.value, answer, summary)
  durationS.value = Math.round((performance.now() - _startedAt) / 1000)
  track('sim_finish', {
    sim: 'cath',
    scenario_id: current.value?.id ?? '',
    mode: _mode(),
    ..._levelParams(),
    duration_s: durationS.value
  })
  phase.value = 'result'
  window.scrollTo({ top: 0 })
}

async function load(quiet = false): Promise<void> {
  const generation = ++_loadGeneration
  picking.value = quiet
  if (!quiet) {
    phase.value = 'loading'
    doc.value = null
    played.value = null
    _variant = null
    judgment.value = null
  }
  try {
    const entry = random
      ? _pool.pick(await loadScenarioIndex('cath'), range.value, current.value?.id ?? '')
      : current.value
    if (!entry) throw new Error('no scenario')
    const next = parseCathCase(await loadScenarioJson(entry))
    // 後から押した範囲の読み込み・始めた後に届いた読み込みは捨てる
    if (generation !== _loadGeneration || (quiet && phase.value !== 'intro')) return
    picking.value = false
    current.value = entry
    doc.value = next
    _variant = null
    phase.value = 'intro'
    if (quick) void start()
  } catch (error) {
    if (generation !== _loadGeneration) return
    picking.value = false
    // 範囲を変えた引き直しの失敗は、始めの画面(前の症例)を残してトーストだけ
    if (!quiet) phase.value = 'failed'
    toast.value?.show(error instanceof Error ? error.message : String(error))
  }
}

onMounted(() => {
  if (random) range.value = loadRandomRange('cath')
  void load()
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
      data-testid="cath-failed"
    >
      {{ t('シミュレータを始められませんでした。') }}
    </p>

    <section
      v-if="doc && phase === 'intro'"
      class="mx-auto mt-2 max-w-2xl rounded-2xl border border-slate-200 p-6"
      data-testid="cath-intro"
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
            '冠動脈造影の検査です。C アームの角度を変えながら左右の冠動脈を確認してください。病変がない場合や、複数ある場合もあります。'
          )
        }}
      </p>
      <h2 class="mt-4 text-sm font-bold">{{ t('目標') }}</h2>
      <ul class="mt-2 list-disc space-y-1 pl-6 text-sm">
        <li>{{ t('左右の冠動脈を造影する') }}</li>
        <li>{{ t('左右をそれぞれ 2 方向以上で見る') }}</li>
        <li>{{ t('病変の有無を判断し、区域ごとに狭窄度と所見を答える') }}</li>
      </ul>
      <div class="mt-6 flex justify-end">
        <button
          type="button"
          class="rounded-xl bg-sim-700 px-6 py-2.5 font-bold text-white hover:bg-sim-800 disabled:cursor-wait disabled:opacity-60"
          :disabled="picking"
          data-testid="cath-start"
          @click="start"
        >
          {{ t('始める') }}
        </button>
      </div>
    </section>

    <!-- 所見のページでは造影を止めて残す(造影に戻れる) -->
    <CathQuickStage
      v-if="quick && played && (phase === 'playing' || phase === 'findings')"
      v-show="phase === 'playing'"
      ref="stage"
      :key="`quick-${round}`"
      :doc="played"
      :active="phase === 'playing'"
      :difficulty="difficulty"
      @finish="toFindings"
    />
    <CathStage
      v-else-if="played && (phase === 'playing' || phase === 'findings')"
      v-show="phase === 'playing'"
      ref="stage"
      :key="round"
      :doc="played"
      :active="phase === 'playing'"
      :difficulty="difficulty"
      @finish="toFindings"
    />

    <!-- 別の血管を確認しに戻っても、同じ問題の入力は残す -->
    <CathFindingsForm
      v-if="played && (phase === 'playing' || phase === 'findings')"
      v-show="phase === 'findings'"
      :key="`findings-${round}`"
      @submit="answer => finish(answer)"
      @skip="finish(null)"
      @back="backToPlay"
    />

    <CathResult
      v-if="played && judgment && phase === 'result'"
      :judgment="judgment"
      :doc="played"
      :random="random"
      :quick="quick"
      :scenario-id="current?.id ?? ''"
      :duration-s="durationS"
      @retry="start"
      @next="load()"
    >
      <template v-if="quick" #actions>
        <QuickResultActions
          sim="cath"
          :range="range"
          :difficulty="difficulty"
          @change="changeRange"
          @retry="start"
          @next="load()"
        />
      </template>
    </CathResult>

    <ErrorToast ref="toast" />
  </div>
</template>
