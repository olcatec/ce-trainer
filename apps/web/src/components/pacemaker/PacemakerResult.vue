<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCheckCircleOutline,
  mdiMinusCircleOutline
} from '@quasar/extras/mdi-v7'
import { useT, type MessageKey } from '@/i18n'
import { formatMillivolts, formatSeconds, formatVolts } from '@/sim/pacemaker/format'
import { judge, type ChamberJudgment, type Rubric } from '@/sim/pacemaker/judge'
import { RHYTHM_QUESTIONS, rhythmLabel } from '@/sim/pacemaker/rhythmOptions'
import type { Debrief } from '@/sim/pacemaker/scenarioDoc'
import type { Chamber, ChamberMetrics, Metrics } from '@/sim/pacemaker/types'
import { computed } from 'vue'

const props = defineProps<{ metrics: Metrics; rubric: Rubric; debrief: Debrief }>()
const emit = defineEmits<{ retry: [] }>()

const t = useT()

const judgment = computed(() => judge(props.metrics, props.rubric))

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
  const thresholdDetail =
    result.threshold === 'skipped'
      ? t('この症例では閾値を正しく測れないので、採点しません。')
      : truth === null
        ? t('テストをしていないので、正解を出せません。')
        : t('保存した閾値 {reported}・正解 {truth}', {
            reported: reported === null ? '—' : formatVolts(reported),
            truth: formatVolts(truth)
          })
  const [low, high] = props.rubric.safety_margin_percent
  let marginDetail = t('{value}(閾値の {percent} %)', {
    value: formatVolts(metrics.final_amplitude_cv),
    percent: result.marginPercent ?? '—'
  })
  if (result.margin === 'low') {
    marginDetail += ` ${t('安全域が足りません(目安は閾値の {low}〜{high} %)', { low, high })}`
  } else if (result.margin === 'high') {
    marginDetail += ` ${t('出力が高すぎます(目安は閾値の {low}〜{high} %)', { low, high })}`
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

const lostPaces = computed(
  () => props.metrics.v.loss_of_capture_paces + (props.metrics.a?.loss_of_capture_paces ?? 0)
)
</script>

<template>
  <q-card flat bordered data-testid="pm-result">
    <q-card-section>
      <h2 class="text-h6 text-weight-bold q-my-none">{{ t('結果') }}</h2>
    </q-card-section>
    <q-list separator>
      <q-item v-for="row in rows" :key="row.id" :data-testid="`pm-result-${row.id}`">
        <q-item-section avatar>
          <q-icon
            :name="
              row.neutral
                ? mdiMinusCircleOutline
                : row.ok
                  ? mdiCheckCircleOutline
                  : mdiAlertCircleOutline
            "
            :color="row.neutral ? 'grey-6' : row.ok ? 'teal-7' : 'orange-9'"
            size="28px"
            :data-ok="row.neutral ? 'neutral' : String(row.ok)"
          />
        </q-item-section>
        <q-item-section>
          <q-item-label class="text-weight-medium">{{ row.title }}</q-item-label>
          <q-item-label caption>{{ row.detail }}</q-item-label>
        </q-item-section>
      </q-item>
      <q-item>
        <q-item-section avatar />
        <q-item-section>
          <q-item-label caption data-testid="pm-result-extra">
            {{ t('テストの時間') }} {{ formatSeconds(metrics.test_duration_ms) }} ・
            {{ t('捕捉しなかった刺激') }}
            {{ t('{count} 回', { count: lostPaces }) }}
          </q-item-label>
        </q-item-section>
      </q-item>
    </q-list>
    <q-separator />
    <q-card-section data-testid="pm-result-debrief">
      <div class="text-caption text-grey-7">{{ t('この症例') }}</div>
      <div class="text-subtitle1 text-weight-bold">{{ debrief.diagnosis }}</div>
      <p class="text-body2 q-mt-xs q-mb-none">{{ debrief.explanation }}</p>
      <template v-if="debrief.references?.length">
        <div class="text-caption text-grey-7 q-mt-md">{{ t('参考にした文献・資料') }}</div>
        <ul class="q-my-xs q-pl-md text-caption" data-testid="pm-result-references">
          <li v-for="reference in debrief.references" :key="reference.url">
            <a :href="reference.url" target="_blank" rel="noopener noreferrer">{{
              reference.title
            }}</a>
          </li>
        </ul>
      </template>
    </q-card-section>
    <q-card-actions align="right">
      <q-btn flat no-caps color="teal-8" to="/pacemaker" :label="t('シナリオの一覧へ')" />
      <q-btn
        unelevated
        no-caps
        color="teal-8"
        :label="t('もう一度')"
        data-testid="pm-retry"
        @click="emit('retry')"
      />
    </q-card-actions>
  </q-card>
</template>
