<script setup lang="ts">
/**
 * ペースメーカークイック判定の結果: 点と星・現象と対処の答え合わせ・症例の解説(解説の図は通常版と同じ)・記録・アンケート。
 * 通常版の結果(PacemakerResult)と同じ部品を使い回す(ScoreCard・ShareResult・RewardPanel・LoginPrompt・SurveyForm)。
 * 結果でも機器の設定を変えて、選んだ対処や解説の設定を見どころで確かめられる(2026-12-21 オーナー決定)
 */
import { computed, ref, toRef } from 'vue'
import SurveyForm from '@/components/feedback/SurveyForm.vue'
import ScoreCard from '@/components/gamification/ScoreCard.vue'
import ShareResult from '@/components/gamification/ShareResult.vue'
import RewardPanel from '@/components/gamification/RewardPanel.vue'
import { loginAvailable } from '@/auth/oidc'
import { maybeSignedIn } from '@/auth/session'
import type { SurveyContext } from '@/feedback/validate'
import { itemOutcomes, type SimGamification } from '@/gamification/types'
import { useT } from '@/i18n'
import type { AttemptSummary } from '@/records/attempts'
import { difficultyOf } from '@/scenarios/caseDifficulty'
import type { RecordingRequest } from '@/sim/pacemaker/episodes'
import { pacemakerGamification } from '@/sim/pacemaker/gamification'
import { actionLabel, phenomenonLabel, type QuickAnswer } from '@/sim/pacemaker/quick/phenomena'
import {
  PACEMAKER_QUICK_STAR_LABELS,
  scorePacemakerQuick,
  type QuickReport
} from '@/sim/pacemaker/quick/score'
import type { ScenarioDoc } from '@/sim/pacemaker/scenarioDoc'
import { track } from '@/scripts/analytics'
import type { SettingsChange, View } from '@/sim/pacemaker/types'
import QuickDevicePanel from './QuickDevicePanel.vue'
import QuickProgramPanel from './QuickProgramPanel.vue'
import QuickStrip from './QuickStrip.vue'
import { programmedView, useQuickProgram, type QuickClipState } from './useQuickProgram'
import DebriefFigures, { type StripRecording } from '../debrief/DebriefFigures.vue'
import LoginPrompt from '../LoginPrompt.vue'
import ResultItem from '../result/ResultItem.vue'
import { useSaveAttempt } from '../useSaveAttempt'

const props = defineProps<{
  doc: ScenarioDoc
  scenarioId: string
  answer: QuickAnswer
  report: QuickReport
  durationS: number
  /** 解説の注釈つきの波形を作る(同じコアをこの症例で回す) */
  recordStrip: (request: RecordingRequest) => Promise<StripRecording>
  /** 出題した見どころ(設定を変えて録り直す元) */
  clip: QuickClipState | null
  clipRequest: RecordingRequest | null
  view: View | null
}>()
const emit = defineEmits<{ next: [] }>()
const t = useT()

/** 「設定を変えて確かめる」を開いているか(開いたときだけ波形を作る) */
const programOpen = ref(false)
const programming = useQuickProgram(toRef(props, 'clip'), toRef(props, 'clipRequest'), request =>
  props.recordStrip(request)
)
const shownView = computed(() =>
  props.view ? programmedView(props.view, programming.change.value) : null
)

async function program(change: SettingsChange): Promise<void> {
  if (await programming.program(change))
    track('quick_program', { sim: 'pacemaker', scenario_id: props.scenarioId, phase: 'result' })
}

const score = computed(() =>
  scorePacemakerQuick(props.report, props.answer, difficultyOf('pacemaker', props.scenarioId))
)
/** 共有の文に載せるアプリの名前と星の札 */
const shareGamification = computed<SimGamification<never>>(() => ({
  ...(pacemakerGamification as SimGamification<never>),
  label: 'ペースメーカークイック判定',
  starLabels: PACEMAKER_QUICK_STAR_LABELS
}))
const surveyContext = computed<SurveyContext>(() => ({
  sim: 'pacemaker',
  scenarioId: props.scenarioId,
  mode: 'quick'
}))

const rows = computed(() => [
  {
    id: 'phenomenon',
    ok: props.report.phenomenon === props.answer.phenomenon,
    title: t('現象'),
    yours: props.report.phenomenon ? t(phenomenonLabel(props.report.phenomenon)) : '—',
    truth: t(phenomenonLabel(props.answer.phenomenon))
  },
  {
    id: 'action',
    ok: props.report.action === props.answer.action,
    title: t('対処'),
    yours: props.report.action ? t(actionLabel(props.report.action)) : '—',
    truth: t(actionLabel(props.answer.action))
  }
])

const attemptSummary = (): AttemptSummary => ({
  sim: 'pacemaker',
  scenarioId: props.scenarioId,
  mode: 'quick',
  ok: score.value.items.filter(item => item.ok === true).length,
  total: score.value.items.length,
  durationS: props.durationS,
  points: score.value.points,
  stars: score.value.stars,
  items: itemOutcomes(score.value.items),
  scoringVersion: pacemakerGamification.scoringVersion
})
const { state: saved, outcome } = useSaveAttempt(attemptSummary)
const promptLogin = loginAvailable() && !maybeSignedIn()
</script>

<template>
  <div class="space-y-4">
    <section class="rounded-2xl border border-slate-200" data-testid="pmq-result">
      <h2 class="px-6 pt-5 text-xl font-bold">{{ t('結果') }}</h2>
      <div class="lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
        <div>
          <div class="px-6 pt-4">
            <ScoreCard :result="score" :star-labels="PACEMAKER_QUICK_STAR_LABELS">
              <template #actions>
                <ShareResult
                  :gamification="shareGamification"
                  :case-id="scenarioId"
                  :result="score"
                />
              </template>
            </ScoreCard>
            <RewardPanel v-if="outcome" :outcome="outcome" class="mt-3" />
          </div>
          <LoginPrompt v-if="promptLogin" :summary="attemptSummary" />
        </div>
        <div class="space-y-3 px-6 pt-4 pb-5 lg:pl-0">
          <h3 class="text-sm font-bold text-slate-700">{{ t('答え合わせ') }}</h3>
          <ResultItem
            v-for="row in rows"
            :id="row.id"
            :key="row.id"
            :ok="row.ok"
            :neutral="false"
            :title="row.title"
            :status="row.ok ? t('正解') : t('不正解')"
          >
            <p class="text-sm text-slate-700" :data-testid="`pmq-result-${row.id}`">
              {{ t('あなたの答え {yours}(正解 {truth})', { yours: row.yours, truth: row.truth }) }}
            </p>
          </ResultItem>
          <p v-if="saved !== 'idle'" class="text-xs text-slate-500" data-testid="pmq-result-saved">
            {{
              saved === 'saved'
                ? t('この結果を記録しました。')
                : saved === 'failed'
                  ? t('記録できませんでした。')
                  : t('記録しています…')
            }}
          </p>
        </div>
      </div>
      <div
        v-if="clip && shownView"
        class="border-t border-slate-200 px-6 py-5"
        data-testid="pmq-result-program"
      >
        <button
          type="button"
          class="flex w-full items-center justify-between text-left text-sm font-bold text-slate-700"
          :aria-expanded="programOpen"
          data-testid="pmq-result-program-toggle"
          @click="programOpen = !programOpen"
        >
          <span>{{ t('設定を変えて確かめる') }}</span>
          <span aria-hidden="true">{{ programOpen ? '−' : '+' }}</span>
        </button>
        <div
          v-if="programOpen && programming.clip.value"
          class="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"
        >
          <div class="space-y-3">
            <QuickStrip
              :key="`result-strip-${programming.revision.value}`"
              :samples="programming.clip.value.samples"
              :events="programming.clip.value.events"
              :channels="programming.clip.value.channels"
              :from-tick="programming.clip.value.fromTick"
              :atrial-lead="shownView.has_a_lead"
            />
            <QuickDevicePanel :view="shownView" :history="null" part="settings" />
          </div>
          <QuickProgramPanel
            :view="shownView"
            :busy="programming.busy.value"
            :failed="programming.failed.value"
            :changed="programming.changed.value"
            @program="program"
            @reset="programming.reset()"
          />
        </div>
      </div>
      <div class="border-t border-slate-200 px-6 py-5" data-testid="pmq-result-debrief">
        <p class="text-xs text-slate-500">{{ t('この症例') }}</p>
        <p class="mt-1 text-lg font-bold">{{ doc.debrief.diagnosis }}</p>
        <p class="mt-2 text-sm leading-relaxed lg:max-w-5xl">{{ doc.debrief.explanation }}</p>
        <DebriefFigures :doc="doc" :scenario-id="scenarioId" :record="recordStrip" />
        <template v-if="doc.debrief.references?.length">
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
      <!-- 次の問題の出題の範囲 -->
      <div v-if="$slots.range" class="border-t border-slate-200 px-6 py-4">
        <slot name="range" />
      </div>
      <div class="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-6 py-4">
        <LoginPrompt v-if="promptLogin" :summary="attemptSummary" compact class="mr-auto" />
        <a
          href="/pacemaker/"
          class="rounded-xl px-4 py-2 font-medium text-teal-700 hover:bg-teal-50"
          >{{ t('ペースメーカーのトップへ') }}</a
        >
        <button
          type="button"
          class="rounded-xl bg-teal-700 px-5 py-2 font-bold text-white hover:bg-teal-800"
          data-testid="pmq-next"
          @click="emit('next')"
        >
          {{ t('次の問題') }}
        </button>
      </div>
    </section>
    <SurveyForm :context="surveyContext" />
  </div>
</template>
