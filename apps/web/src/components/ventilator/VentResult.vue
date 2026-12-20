<script setup lang="ts">
/**
 * 人工呼吸器マスターの結果: 点と星・波形の比較(始めたとき・終えたとき・模範の操作の後)・項目ごとの結果
 * (所見/問い・目標・行うべき操作・時間)・終えたときの値と胸部の状態・解説(debrief。終えた後なのでここでだけ出す。
 * 長い文は「詳しい解説」に畳む)・記録・アンケート。図を先に、文は後に置く。
 * ペースメーカー・心カテの結果と同じ流れ(ScoreCard・ShareResult・RewardPanel・LoginPrompt・SurveyForm を使い回す)
 */
import { computed } from 'vue'
import SurveyForm from '@/components/feedback/SurveyForm.vue'
import RewardPanel from '@/components/gamification/RewardPanel.vue'
import ScoreCard from '@/components/gamification/ScoreCard.vue'
import ShareResult from '@/components/gamification/ShareResult.vue'
import LoginPrompt from '@/components/pacemaker/LoginPrompt.vue'
import { useSaveAttempt } from '@/components/pacemaker/useSaveAttempt'
import { loginAvailable } from '@/auth/oidc'
import { maybeSignedIn } from '@/auth/session'
import type { SurveyContext } from '@/feedback/validate'
import { itemOutcomes, type SimGamification } from '@/gamification/types'
import { useT } from '@/i18n'
import type { AttemptSummary } from '@/records/attempts'
import { ventilatorGamification, ventStarLabels } from '@/sim/ventilator/gamification'
import { judge } from '@/sim/ventilator/judge'
import type { ChestView } from '@/sim/ventilator/questionTypes'
import type { VentScenarioDoc } from '@/sim/ventilator/scenarioDoc'
import type { Metrics } from '@/sim/ventilator/types'
import { difficultyOf } from '@/scenarios/caseDifficulty'
import VentResultFacts from './result/VentResultFacts.vue'
import VentResultItems from './result/VentResultItems.vue'
import VentResultWaves from './result/VentResultWaves.vue'
import type { ResultWaves } from './result/resultWaves'

const props = defineProps<{
  doc: VentScenarioDoc
  metrics: Metrics
  chest: ChestView | null
  /** 終えたときの胸部の状態のレントゲンの画像(描けなければ null) */
  chestImage?: string | null
  random: boolean
  scenarioId: string
  /** 始めてから終えるまでの秒数(記録に残す) */
  durationS: number
  /** 波形の図(無ければ出さない) */
  waves?: ResultWaves
}>()
const emit = defineEmits<{ retry: []; next: [] }>()
const t = useT()

const judgment = computed(() => judge(props.metrics, props.doc.rubric, props.doc))
const score = computed(() =>
  ventilatorGamification.score({
    judgment: judgment.value,
    difficulty: difficultyOf('ventilator', props.scenarioId)
  })
)
const starLabels = computed(() => ventStarLabels(props.doc.kind))
/** 共有の画像の星の意味も、症例か課題かで変える */
const shareGamification = computed<SimGamification<never>>(() => ({
  ...ventilatorGamification,
  starLabels: starLabels.value
}))
const surveyContext = computed<SurveyContext>(() => ({
  sim: 'ventilator',
  scenarioId: props.scenarioId,
  mode: props.random ? 'random' : 'pick'
}))

const attemptSummary = (): AttemptSummary => ({
  sim: 'ventilator',
  scenarioId: props.scenarioId,
  mode: props.random ? 'random' : 'pick',
  ok: score.value.items.filter(item => item.ok === true).length,
  total: score.value.items.filter(item => item.ok !== null).length,
  durationS: props.durationS,
  points: score.value.points,
  stars: score.value.stars,
  items: itemOutcomes(score.value.items),
  scoringVersion: ventilatorGamification.scoringVersion
})
const { state: saved, outcome } = useSaveAttempt(attemptSummary)
const promptLogin = loginAvailable() && !maybeSignedIn()
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-4">
    <section
      class="rounded-2xl border border-slate-200 max-sm:-mx-2 max-sm:rounded-none max-sm:border-x-0"
      data-testid="vent-result"
    >
      <div class="px-3 pt-5 sm:px-6">
        <p class="text-xs text-slate-500">
          {{ doc.kind === 'drill' ? t('基礎の課題') : t('症例') }}・{{ scenarioId }}
        </p>
        <h2 class="text-xl font-bold">{{ t('結果') }}</h2>
      </div>
      <div class="px-3 pt-4 sm:px-6">
        <ScoreCard :result="score" :star-labels="starLabels">
          <template #actions>
            <ShareResult :gamification="shareGamification" :case-id="scenarioId" :result="score" />
          </template>
        </ScoreCard>
        <RewardPanel v-if="outcome" :outcome="outcome" class="mt-3" />
      </div>
      <LoginPrompt v-if="promptLogin" :summary="attemptSummary" class="max-sm:mx-3" />
      <div class="space-y-5 px-3 pt-4 pb-5 sm:px-6">
        <VentResultWaves v-if="waves" :waves="waves" />
        <VentResultItems :judgment="judgment" :doc="doc" :question-waves="waves?.questions" />
        <VentResultFacts :metrics="metrics" :chest="chest" :image="chestImage ?? null" />
        <p
          v-if="saved !== 'idle'"
          :aria-busy="saved === 'saving'"
          class="text-xs text-slate-500"
          data-testid="vent-result-saved"
        >
          {{
            saved === 'saved'
              ? t('この結果を記録しました。')
              : saved === 'failed'
                ? t('記録できませんでした。')
                : t('記録しています…')
          }}
        </p>
      </div>
      <div class="border-t border-slate-200 px-3 py-5 sm:px-6" data-testid="vent-result-debrief">
        <p class="text-xs text-slate-500">
          {{ doc.kind === 'drill' ? t('この課題') : t('この症例') }}
        </p>
        <p class="mt-1 text-lg font-bold">{{ doc.diagnosis }}</p>
        <details
          class="group mt-2 rounded-xl border border-slate-200"
          data-testid="vent-result-explanation"
        >
          <summary
            class="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-bold text-teal-700 hover:bg-teal-50"
          >
            {{ t('詳しい解説') }}
            <span class="text-xs text-slate-500 group-open:hidden">{{ t('開く') }}</span>
            <span class="hidden text-xs text-slate-500 group-open:inline">{{ t('閉じる') }}</span>
          </summary>
          <div class="border-t border-slate-200 px-3 py-3">
            <p class="text-sm leading-relaxed">{{ doc.debrief.explanation }}</p>
            <template v-if="doc.debrief.examNote">
              <p class="mt-4 text-xs font-bold text-slate-500">{{ t('試験との関わり') }}</p>
              <p class="mt-1 text-sm leading-relaxed">{{ doc.debrief.examNote }}</p>
            </template>
          </div>
        </details>
        <template v-if="doc.debrief.references.length">
          <p class="mt-4 text-xs text-slate-500">{{ t('参考にした文献・資料') }}</p>
          <ul class="mt-1 list-disc space-y-1 pl-5 text-xs">
            <li v-for="reference in doc.debrief.references" :key="reference.url">
              <a
                :href="reference.url"
                target="_blank"
                rel="noopener noreferrer"
                class="text-teal-700 underline"
                >{{ reference.title }}</a
              >
            </li>
          </ul>
        </template>
      </div>
      <div class="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-3 py-4 sm:px-6">
        <LoginPrompt v-if="promptLogin" :summary="attemptSummary" compact class="mr-auto" />
        <a
          :href="random ? '/ventilator/' : '/ventilator/cases/'"
          class="rounded-xl px-4 py-2 font-medium text-teal-700 hover:bg-teal-50"
          >{{ random ? t('人工呼吸器マスターのトップへ') : t('症例の一覧へ') }}</a
        >
        <button
          type="button"
          :class="
            random
              ? 'rounded-xl border border-teal-700 px-5 py-2 font-bold text-teal-700 hover:bg-teal-50'
              : 'rounded-xl bg-teal-700 px-5 py-2 font-bold text-white hover:bg-teal-800'
          "
          data-testid="vent-retry"
          @click="emit('retry')"
        >
          {{ t('もう一度') }}
        </button>
        <button
          v-if="random"
          type="button"
          class="rounded-xl bg-teal-700 px-5 py-2 font-bold text-white hover:bg-teal-800"
          data-testid="vent-next"
          @click="emit('next')"
        >
          {{ t('次の症例(ランダム)') }}
        </button>
      </div>
    </section>
    <SurveyForm
      :context="surveyContext"
      class="max-sm:-mx-2 max-sm:rounded-none max-sm:border-x-0 max-sm:px-3"
    />
  </div>
</template>
