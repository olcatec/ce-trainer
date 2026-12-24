<script setup lang="ts">
/**
 * 心カテの結果: 点と星・項目ごとの答え合わせとコメント(答えに応じた決まった規則)・症例の解説・記録・アンケート。
 * スマホでは左右の余白を詰める(枠を画面の端まで広げ、3D は端から端まで)。
 * PC(幅 1024 px 以上)では横に広げる: 点と星を左、答え合わせを右に並べ、解説の 3D と透視も並べる(2026-12-14 オーナー依頼)。
 * ペースメーカの結果と同じ流れ(ScoreCard・ShareResult・RewardPanel・LoginPrompt・SurveyForm を使い回す)。
 * クイック判定(quick)は「見方」を採点しない(区域・狭窄度・所見の 3 項目。2026-12-17 オーナー決定)
 */
import { computed } from 'vue'
import ExploreQuickLink from '@/components/ui/ExploreQuickLink.vue'
import SurveyForm from '@/components/feedback/SurveyForm.vue'
import ScoreCard from '@/components/gamification/ScoreCard.vue'
import ShareResult from '@/components/gamification/ShareResult.vue'
import RewardPanel from '@/components/gamification/RewardPanel.vue'
import LoginPrompt from '@/components/pacemaker/LoginPrompt.vue'
import ResultItem from '@/components/pacemaker/result/ResultItem.vue'
import { useSaveAttempt } from '@/components/pacemaker/useSaveAttempt'
import { loginAvailable } from '@/auth/oidc'
import { maybeSignedIn } from '@/auth/session'
import type { SurveyContext } from '@/feedback/validate'
import { itemOutcomes, type SimGamification } from '@/gamification/types'
import { useT, type MessageKey } from '@/i18n'
import { MESSAGE_KEYS } from '@/i18n/keys'
import type { AttemptSummary, PlayMode } from '@/records/attempts'
import type { CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import { FINDING_LABELS, type FindingKey } from '@/sim/cath/quiz/findings'
import { difficultyOf } from '@/scenarios/caseDifficulty'
import { CATH_QUICK_STAR_LABELS, cathGamification } from '@/sim/cath/quiz/gamification'
import type { CathJudgment, Comment, LesionJudgment } from '@/sim/cath/quiz/judge'
import CathReview from './CathReview.vue'

const props = defineProps<{
  judgment: CathJudgment
  doc: CathCaseDoc
  random?: boolean
  /** クイック判定(ランダムの出題。見方を採点しない) */
  quick?: boolean
  scenarioId: string
  durationS: number
}>()
const emit = defineEmits<{ retry: []; next: [] }>()
const t = useT()

const score = computed(() =>
  cathGamification.score({
    judgment: props.judgment,
    difficulty: difficultyOf('cath', props.scenarioId),
    quick: props.quick
  })
)
const mode = computed<PlayMode>(() => (props.quick ? 'quick' : props.random ? 'random' : 'pick'))
const starLabels = computed<[MessageKey, MessageKey, MessageKey]>(() => {
  if (!props.judgment.lesions.length)
    return [
      '病変の有無が正解',
      '病変の数が正解',
      props.quick ? 'すべて正解' : '左右をそれぞれ 2 方向以上で確認'
    ]
  return props.quick ? CATH_QUICK_STAR_LABELS : cathGamification.starLabels
})
/** 共有の文に載せるアプリの名前と星の札(クイック判定は 3 つ目が違う) */
const shareGamification = computed<SimGamification<never>>(() => ({
  ...cathGamification,
  ...(props.quick ? { label: '心カテクイック判定' as const } : {}),
  starLabels: starLabels.value
}))
const surveyContext = computed<SurveyContext>(() => ({
  sim: 'cath',
  scenarioId: props.scenarioId,
  mode: mode.value
}))

const _KEYS = new Set<string>(MESSAGE_KEYS)
/** コメントの文(差し込む値が画面の文言なら、それも訳す) */
function say(comment: Comment): string {
  const params = Object.fromEntries(
    Object.entries(comment.params ?? {}).map(([name, value]) => [
      name,
      typeof value === 'string' && _KEYS.has(value) ? t(value as MessageKey) : value
    ])
  )
  return t(comment.key, params)
}

const list = (keys: FindingKey[] | null) =>
  keys === null
    ? '—'
    : keys.length === 0
      ? t('特になし')
      : keys.map(key => t(FINDING_LABELS[key])).join('・')
const mark = (ok: boolean) => (ok ? t('正解') : t('不正解'))

function rows(j: LesionJudgment) {
  return [
    {
      id: 'segment',
      ok: j.segment.ok,
      title: t('責任病変の区域'),
      detail: t('あなたの答え {yours}(正解 {truth})', {
        yours: j.segment.yours ? `#${j.segment.yours}` : '—',
        truth: `#${j.segment.truth}`
      }),
      comments: j.segment.comments
    },
    {
      id: 'severity',
      ok: j.severity.ok,
      title: t('狭窄度'),
      detail: t('あなたの答え {yours}(正解 {truth})', {
        yours: j.severity.yours === null ? '—' : `${j.severity.yours} %`,
        truth: `${j.severity.truth} %`
      }),
      comments: j.severity.comments
    },
    {
      id: 'lesion',
      ok: j.findings.ok,
      title: t('病変の所見'),
      detail: t('あなたの答え {yours}(正解 {truth})', {
        yours: list(j.findings.yours),
        truth: j.findings.optionalThrombus
          ? t('{first} または {second}', {
              first: list(j.findings.truth.filter(key => key !== 'thrombus')),
              second: list(j.findings.truth)
            })
          : list(j.findings.truth)
      }),
      comments: j.findings.comments
    }
  ]
}

const attemptSummary = (): AttemptSummary => ({
  sim: 'cath',
  scenarioId: props.scenarioId,
  mode: mode.value,
  ok: score.value.items.filter(item => item.ok === true).length,
  total: score.value.items.length,
  durationS: props.durationS,
  points: score.value.points,
  stars: score.value.stars,
  items: itemOutcomes(score.value.items),
  scoringVersion: cathGamification.scoringVersion
})
const { state: saved, outcome } = useSaveAttempt(attemptSummary)
const promptLogin = loginAvailable() && !maybeSignedIn()
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-4 lg:max-w-none">
    <section
      class="rounded-2xl border border-slate-200 max-sm:-mx-2 max-sm:rounded-none max-sm:border-x-0"
      data-testid="cath-result"
    >
      <h2 class="px-3 sm:px-6 pt-5 text-xl font-bold">{{ t('結果') }}</h2>
      <!-- PC では、点と星(左)と答え合わせ(右)を並べる -->
      <div class="lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
        <div>
          <div class="px-3 sm:px-6 pt-4">
            <ScoreCard :result="score" :star-labels="starLabels">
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
          <LoginPrompt v-if="promptLogin" :summary="attemptSummary" class="max-sm:mx-3" />
        </div>
        <div class="space-y-3 px-3 sm:px-6 pt-4 pb-5 lg:pl-0">
          <h3 class="text-sm font-bold text-slate-700">{{ t('所見の答え合わせ') }}</h3>
          <p v-if="!judgment.answered" class="text-sm text-slate-500">
            {{ t('所見を記録しなかったので、点になりません。') }}
          </p>
          <ResultItem
            v-if="!judgment.lesions.length"
            id="normal"
            :title="t('病変の有無')"
            :ok="judgment.answeredNone"
            :neutral="false"
            :status="mark(judgment.answeredNone)"
          >
            <p class="text-sm text-slate-700">{{ t('対象病変なし') }}</p>
          </ResultItem>
          <p v-else-if="judgment.answeredNone" class="text-sm text-slate-700">
            {{ t('対象病変なしと判定') }}。{{ t('見落とした病変があります。') }}
          </p>
          <div v-if="judgment.extra.length" class="text-sm text-slate-700">
            <p>
              {{
                t('追加で選んだ区域 {segments}', {
                  segments: judgment.extra.map(item => '#' + item.segment).join('・')
                })
              }}
            </p>
            <p v-if="judgment.lesions.length">
              {{ t('回答した病変の数が多いため、所見の点は入りません。') }}
            </p>
          </div>
          <template v-for="(lesion, index) in judgment.lesions" :key="lesion.segment.truth">
            <h4 v-if="judgment.lesions.length > 1" class="pt-2 text-sm font-bold text-sim-800">
              {{ t('病変 {number}', { number: index + 1 }) }} · #{{ lesion.segment.truth }}
            </h4>
            <ResultItem
              v-for="row in rows(lesion)"
              :id="index ? row.id + '-' + index : row.id"
              :key="row.id"
              :ok="row.ok"
              :neutral="false"
              :title="row.title"
              :status="mark(row.ok)"
            >
              <p class="text-sm text-slate-700">{{ row.detail }}</p>
              <ul
                v-if="row.comments.length"
                class="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-600"
              >
                <li v-for="(comment, index) in row.comments" :key="index">{{ say(comment) }}</li>
              </ul>
            </ResultItem>
          </template>
          <template v-if="!quick">
            <h3 class="pt-2 text-sm font-bold text-slate-700">{{ t('見方') }}</h3>
            <ResultItem
              id="viewing"
              :ok="judgment.bothSides && judgment.views >= 2"
              :neutral="false"
              :title="
                judgment.requireBothViews
                  ? t('左右をそれぞれ 2 方向以上で確認')
                  : t('左右の造影と、病変を見た方向')
              "
              :status="t('{count} 方向', { count: judgment.views })"
            >
              <p class="text-sm text-slate-700">
                {{
                  judgment.bothSides
                    ? t('左右の冠動脈を造影しました。')
                    : t('片側だけ造影しました。')
                }}
              </p>
              <p v-if="judgment.requireBothViews" class="text-xs text-slate-500">
                {{ t('左右それぞれの方向数のうち少ない方を表示しています。') }}
              </p>
              <ul
                v-if="judgment.viewingComments.length"
                class="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-600"
              >
                <li v-for="(comment, index) in judgment.viewingComments" :key="index">
                  {{ say(comment) }}
                </li>
              </ul>
            </ResultItem>
          </template>
          <p
            v-if="saved !== 'idle'"
            :aria-busy="saved === 'saving'"
            class="text-xs text-slate-500"
            data-testid="cath-result-saved"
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
      </div>
      <div class="border-t border-slate-200 px-3 sm:px-6 py-5" data-testid="cath-result-debrief">
        <p class="text-xs text-slate-500">{{ t('この症例') }}</p>
        <p class="mt-1 text-lg font-bold">{{ doc.debrief.diagnosis }}</p>
        <p class="mt-2 text-sm leading-relaxed lg:max-w-5xl">{{ doc.debrief.explanation }}</p>
        <CathReview :doc="doc" :quick="quick" class="max-sm:-mx-3" />
      </div>
      <!-- クイック判定: 次の問題の出題の範囲 -->
      <div v-if="$slots.range" class="border-t border-slate-200 px-3 py-4 sm:px-6">
        <slot name="range" />
      </div>
      <div class="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-3 sm:px-6 py-4">
        <LoginPrompt v-if="promptLogin" :summary="attemptSummary" compact class="mr-auto" />
        <ExploreQuickLink v-if="quick" sim="cath" placement="result" />
        <a
          :href="quick ? '/cath-quick/' : random ? '/cath/' : '/cath/cases/'"
          class="rounded-xl px-4 py-2 font-medium text-sim-700 hover:bg-sim-50"
          >{{
            quick
              ? t('クイック判定のトップへ')
              : random
                ? t('心カテマスターのトップへ')
                : t('症例の一覧へ')
          }}</a
        >
        <button
          type="button"
          :class="
            random
              ? 'rounded-xl border border-sim-700 px-5 py-2 font-bold text-sim-700 hover:bg-sim-50'
              : 'rounded-xl bg-sim-700 px-5 py-2 font-bold text-white hover:bg-sim-800'
          "
          data-testid="cath-retry"
          @click="emit('retry')"
        >
          {{ t('もう一度') }}
        </button>
        <button
          v-if="random"
          type="button"
          class="rounded-xl bg-sim-700 px-5 py-2 font-bold text-white hover:bg-sim-800"
          data-testid="cath-next"
          @click="emit('next')"
        >
          {{ quick ? t('次の問題') : t('次の症例(ランダム)') }}
        </button>
      </div>
    </section>
    <SurveyForm
      :context="surveyContext"
      class="max-sm:-mx-2 max-sm:rounded-none max-sm:border-x-0 max-sm:px-3 lg:mx-auto lg:max-w-3xl"
    />
    <section v-if="doc.debrief.references?.length" class="px-1 sm:px-6 lg:mx-auto lg:max-w-3xl">
      <h2 class="text-xs text-slate-500">{{ t('参考にした文献・資料') }}</h2>
      <ul class="mt-1 list-disc space-y-1 pl-5 text-xs">
        <li v-for="reference in doc.debrief.references" :key="reference.url">
          <a
            :href="reference.url"
            target="_blank"
            rel="noopener noreferrer"
            class="text-sim-700 underline"
            >{{ reference.title }}</a
          >
        </li>
      </ul>
    </section>
  </div>
</template>
