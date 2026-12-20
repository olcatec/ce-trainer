<script setup lang="ts">
import SurveyForm from '@/components/feedback/SurveyForm.vue'
import ChamberResult from './result/ChamberResult.vue'
import FindingsReview from './result/FindingsReview.vue'
import GaugeBar from './result/GaugeBar.vue'
import ResultItem from './result/ResultItem.vue'
import DebriefFigures, { type StripRecording } from './debrief/DebriefFigures.vue'
import LoginPrompt from './LoginPrompt.vue'
import ScoreCard from '@/components/gamification/ScoreCard.vue'
import ShareResult from '@/components/gamification/ShareResult.vue'
import RewardPanel from '@/components/gamification/RewardPanel.vue'
import { itemOutcomes } from '@/gamification/types'
import { pacemakerGamification } from '@/sim/pacemaker/gamification'
import type { SurveyContext } from '@/feedback/validate'
import { useT, type MessageKey } from '@/i18n'
import {
  formatMillivolts,
  formatSeconds,
  formatThreshold,
  formatVolts
} from '@/sim/pacemaker/format'
import { judge, type ChamberJudgment, type Rubric } from '@/sim/pacemaker/judge'
import { RHYTHM_QUESTIONS, rhythmLabel } from '@/sim/pacemaker/rhythmOptions'
import type { RecordingRequest } from '@/sim/pacemaker/episodes'
import type { ScenarioDoc } from '@/sim/pacemaker/scenarioDoc'
import type { Chamber, ChamberMetrics, Metrics } from '@/sim/pacemaker/types'
import { computed } from 'vue'
import { loginAvailable } from '@/auth/oidc'
import { maybeSignedIn } from '@/auth/session'
import type { AttemptSummary } from '@/records/attempts'
import { difficultyOf } from '@/scenarios/caseDifficulty'
import { useSaveAttempt } from './useSaveAttempt'

const props = defineProps<{
  metrics: Metrics
  rubric: Rubric
  /** 症例の解説・記録・設定(解説の図に使う) */
  doc: ScenarioDoc
  /** 解説の注釈つきの波形を作る(同じコアをこの症例で回す) */
  recordStrip: (request: RecordingRequest) => Promise<StripRecording>
  /** ランダムに出題した回(「次の症例」を出す) */
  random?: boolean
  /** 症例の番号(アンケートに一緒に残す) */
  scenarioId: string
  /** 始めてから終えるまでの秒数(記録に残す) */
  durationS: number
}>()
const emit = defineEmits<{ retry: []; next: [] }>()

const t = useT()

const judgment = computed(() => judge(props.metrics, props.rubric))
/** 項目ごとの点と星 */
const score = computed(() =>
  pacemakerGamification.score({
    metrics: props.metrics,
    rubric: props.rubric,
    difficulty: difficultyOf('pacemaker', props.scenarioId)
  })
)

/** アンケートに一緒に残す概要(診断は入れない) */
const surveyContext = computed<SurveyContext>(() => ({
  sim: 'pacemaker',
  scenarioId: props.scenarioId,
  mode: props.random ? 'random' : 'pick',
  rhythmCorrect: judgment.value.rhythm.correct,
  rhythmTotal: RHYTHM_QUESTIONS.length,
  thresholdA: judgment.value.a?.threshold ?? null,
  thresholdV: judgment.value.v.threshold
}))

interface Row {
  id: string
  ok: boolean
  neutral: boolean
  title: string
  detail: string
}

/** 1 つの部屋(リード)の、閾値と最終の出力の行 */
function chamberRows(chamber: Chamber, metrics: ChamberMetrics, result: ChamberJudgment): Row[] {
  // 心房リードが無ければ、部屋の名前は付けない
  const name = props.metrics.a ? (chamber === 'a' ? `${t('心房')} ` : `${t('心室')} `) : ''
  const label =
    result.threshold === 'correct'
      ? t('正解')
      : result.threshold === 'wrong'
        ? t('不正解')
        : result.threshold === 'skipped'
          ? t('採点しない')
          : t('保存なし')
  const { reported_threshold_cv: reported, true_threshold_cv: truth } = metrics
  // 閾値は、測ったパルス幅と必ず並べる
  const withWidth = (cv: number) =>
    metrics.test_pulse_width_us === null
      ? formatVolts(cv)
      : formatThreshold(cv, metrics.test_pulse_width_us)
  const thresholdDetail =
    result.threshold === 'skipped'
      ? t('この症例では閾値を正しく測れないので、採点しません。')
      : truth === null
        ? t('テストをしていないので、正解を出せません。')
        : t('保存した閾値 {reported}・正解 {truth}', {
            reported: reported === null ? '—' : withWidth(reported),
            truth: withWidth(truth)
          })
  const [low, high] = props.rubric.safety_margin_percent
  let marginDetail = t('{value}(閾値の {percent} %)', {
    value: formatThreshold(metrics.final_amplitude_cv, metrics.final_pulse_width_us),
    percent: result.marginPercent ?? '—'
  })
  if (result.margin === 'low') {
    marginDetail += ` ${t('安全域が足りません(目安は閾値の {low}〜{high} %)', { low, high })}`
  } else if (result.margin === 'high') {
    marginDetail += ` ${t('出力が高すぎます(目安は閾値の {low}〜{high} %。2.5 V・0.4 ms 以下まで下げていればよい)', { low, high })}`
  }
  const sensingRows: Row[] = result.sensing
    ? [
        {
          id: `${chamber}-sensing`,
          ok: result.sensing.ok,
          // 自己の拍が出ず波高を測れなかったときは、感度の良し悪しを判定しない
          neutral: result.sensing.measuredUv === null,
          title: `${name}${t('感度')}`,
          detail: t(
            '測定した波高 {measured}・感度 {sensitivity}(波高 ÷ 感度 {percent} %、目安は {min} % 以上)',
            {
              measured:
                result.sensing.measuredUv === null
                  ? t('測れず')
                  : formatMillivolts(result.sensing.measuredUv),
              sensitivity: formatMillivolts(metrics.final_sensitivity_uv),
              percent: result.sensing.marginPercent,
              min: props.rubric.sensing_margin_percent ?? 200
            }
          )
        }
      ]
    : []
  return [
    ...sensingRows,
    {
      id: `${chamber}-threshold`,
      ok: result.threshold === 'correct',
      neutral: result.threshold === 'missing' || result.threshold === 'skipped',
      title: `${name}${t('閾値')}: ${label}`,
      detail: thresholdDetail
    },
    {
      id: `${chamber}-margin`,
      ok: result.margin === 'ok',
      neutral: result.margin === 'unknown',
      title: `${name}${t('最終の出力')}`,
      detail: marginDetail
    }
  ]
}

/** 所見。問いごとに「あなたの記録(正解)」を並べる */
const rhythmRow = computed<Row>(() => {
  const result = judgment.value.rhythm
  const { reported_rhythm: reported, true_rhythm: truth } = props.metrics
  if (!result.items || !reported) {
    return { id: 'rhythm', ok: false, neutral: true, title: t('所見: 記録なし'), detail: '' }
  }
  const label = (key: MessageKey | null) => (key ? t(key) : '—')
  const detail = RHYTHM_QUESTIONS.map(question =>
    t('{question}: {yours}(正解 {truth})', {
      question: t(question.label),
      yours: label(rhythmLabel(question.key, reported[question.key])),
      truth: label(rhythmLabel(question.key, truth[question.key]))
    })
  ).join(' ・ ')
  return {
    id: 'rhythm',
    ok: result.correct === RHYTHM_QUESTIONS.length,
    neutral: false,
    title: t('所見: {correct} / {total} 問正解', {
      correct: result.correct,
      total: RHYTHM_QUESTIONS.length
    }),
    detail
  }
})

const rows = computed<Row[]>(() => [
  rhythmRow.value,
  ...(props.metrics.a && judgment.value.a
    ? chamberRows('a', props.metrics.a, judgment.value.a)
    : []),
  ...chamberRows('v', props.metrics.v, judgment.value.v),
  {
    id: 'pause',
    ok: judgment.value.pauseOk,
    neutral: false,
    title: t('いちばん長い心停止'),
    detail: t('{value}(目安は {max} まで)', {
      value: formatSeconds(props.metrics.longest_vv_interval_ms),
      max: formatSeconds(props.rubric.max_pause_ms)
    })
  }
])

/** 記録に残す結果の概要 */
const attemptSummary = (): AttemptSummary => {
  const judged = rows.value.filter(row => !row.neutral)
  return {
    sim: 'pacemaker',
    scenarioId: props.scenarioId,
    mode: props.random ? 'random' : 'pick',
    ok: judged.filter(row => row.ok).length,
    total: judged.length,
    rhythmCorrect: judgment.value.rhythm.correct,
    rhythmTotal: RHYTHM_QUESTIONS.length,
    thresholdA: judgment.value.a?.threshold ?? null,
    thresholdV: judgment.value.v.threshold,
    pauseOk: judgment.value.pauseOk,
    durationS: props.durationS,
    points: score.value.points,
    stars: score.value.stars,
    items: itemOutcomes(score.value.items),
    scoringVersion: pacemakerGamification.scoringVersion
  }
}

// ログインしていれば、結果の概要を記録に残す
const { state: saved, outcome } = useSaveAttempt(attemptSummary)
/** ログインしていなければ、この結果を記録に残せるとログインを促す(2026-12-11 オーナー依頼) */
const promptLogin = loginAvailable() && !maybeSignedIn()

const lostPaces = computed(
  () => props.metrics.v.loss_of_capture_paces + (props.metrics.a?.loss_of_capture_paces ?? 0)
)
</script>

<template>
  <div class="space-y-4">
    <section class="rounded-2xl border border-slate-200" data-testid="pm-result">
      <h2 class="px-6 pt-5 text-xl font-bold">{{ t('結果') }}</h2>
      <div class="px-6 pt-4">
        <ScoreCard :result="score" :star-labels="pacemakerGamification.starLabels">
          <template #actions>
            <ShareResult
              :gamification="pacemakerGamification"
              :case-id="scenarioId"
              :result="score"
            />
          </template>
        </ScoreCard>
        <RewardPanel v-if="outcome" :outcome="outcome" class="mt-3" />
      </div>
      <LoginPrompt v-if="promptLogin" :summary="attemptSummary" />
      <div class="space-y-5 px-6 pt-4 pb-5">
        <section>
          <h3 class="mb-2 text-sm font-bold text-slate-700">{{ t('所見の答え合わせ') }}</h3>
          <div
            data-testid="pm-result-rhythm"
            :data-ok="rhythmRow.neutral ? 'neutral' : String(rhythmRow.ok)"
          >
            <FindingsReview :reported="metrics.reported_rhythm" :truth="metrics.true_rhythm" />
            <p v-if="rhythmRow.neutral" class="mt-2 text-sm text-slate-500">
              {{ t('所見を記録しなかったので、採点していません。') }}
            </p>
          </div>
        </section>
        <section class="space-y-3">
          <h3 class="text-sm font-bold text-slate-700">{{ t('測定と出力') }}</h3>
          <ChamberResult
            v-if="metrics.a && judgment.a"
            chamber="a"
            :name="`${t('心房')} `"
            :metrics="metrics.a"
            :result="judgment.a"
            :rubric="rubric"
          />
          <ChamberResult
            chamber="v"
            :name="metrics.a ? `${t('心室')} ` : ''"
            :metrics="metrics.v"
            :result="judgment.v"
            :rubric="rubric"
          />
          <ResultItem
            id="pause"
            :ok="judgment.pauseOk"
            :neutral="false"
            :title="t('いちばん長い心停止')"
            :status="judgment.pauseOk ? t('目安の中') : t('目安の外')"
          >
            <GaugeBar
              :max="Math.max(rubric.max_pause_ms * 1.6, metrics.longest_vv_interval_ms * 1.1)"
              :segments="[
                {
                  to: rubric.max_pause_ms,
                  label: t('目安 {max} まで', { max: formatSeconds(rubric.max_pause_ms) }),
                  tone: 'ok'
                },
                { to: Number.MAX_SAFE_INTEGER, label: t('長すぎる'), tone: 'warn' }
              ]"
              :value="metrics.longest_vv_interval_ms"
              :value-label="formatSeconds(metrics.longest_vv_interval_ms)"
              :ok="judgment.pauseOk"
            />
          </ResultItem>
        </section>
        <p
          v-if="saved !== 'idle'"
          :aria-busy="saved === 'saving'"
          class="text-xs text-slate-500"
          data-testid="pm-result-saved"
        >
          {{
            saved === 'saved'
              ? t('この結果を記録しました。')
              : saved === 'failed'
                ? t('記録できませんでした。')
                : t('記録しています…')
          }}
        </p>
        <p class="text-sm text-slate-600" data-testid="pm-result-extra">
          {{ t('テストの時間') }} {{ formatSeconds(metrics.test_duration_ms) }} ・
          {{ t('捕捉しなかった刺激') }}
          {{ t('{count} 回', { count: lostPaces }) }}
        </p>
      </div>
      <div class="border-t border-slate-200 px-6 py-5" data-testid="pm-result-debrief">
        <p class="text-xs text-slate-500">{{ t('この症例') }}</p>
        <p class="mt-1 text-lg font-bold">{{ doc.debrief.diagnosis }}</p>
        <p class="mt-2 text-sm leading-relaxed">{{ doc.debrief.explanation }}</p>
        <DebriefFigures :doc="doc" :scenario-id="scenarioId" :record="recordStrip" />
        <template v-if="doc.debrief.references?.length">
          <p class="mt-4 text-xs text-slate-500">{{ t('参考にした文献・資料') }}</p>
          <ul class="mt-1 list-disc space-y-1 pl-5 text-xs" data-testid="pm-result-references">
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
      <div class="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-6 py-4">
        <LoginPrompt v-if="promptLogin" :summary="attemptSummary" compact class="mr-auto" />
        <a
          :href="random ? '/pacemaker/' : '/pacemaker/cases/'"
          class="rounded-xl px-4 py-2 font-medium text-teal-700 hover:bg-teal-50"
          >{{ random ? t('ペースメーカーのトップへ') : t('症例の一覧へ') }}</a
        >
        <button
          type="button"
          :class="
            random
              ? 'rounded-xl border border-teal-700 px-5 py-2 font-bold text-teal-700 hover:bg-teal-50'
              : 'rounded-xl bg-teal-700 px-5 py-2 font-bold text-white hover:bg-teal-800'
          "
          data-testid="pm-retry"
          @click="emit('retry')"
        >
          {{ t('もう一度') }}
        </button>
        <button
          v-if="random"
          type="button"
          class="rounded-xl bg-teal-700 px-5 py-2 font-bold text-white hover:bg-teal-800"
          data-testid="pm-next"
          @click="emit('next')"
        >
          {{ t('次の症例(ランダム)') }}
        </button>
      </div>
    </section>
    <SurveyForm :context="surveyContext" />
  </div>
</template>
