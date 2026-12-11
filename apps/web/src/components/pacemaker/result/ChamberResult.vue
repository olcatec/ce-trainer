<script setup lang="ts">
/** 1 つの部屋(リード)の結果: 閾値の数直線・最終の出力の安全域の帯・感度の余裕の帯(2026-12-11 図にした) */
import { computed } from 'vue'
import { useT } from '@/i18n'
import { formatMillivolts, formatThreshold } from '@/sim/pacemaker/format'
import {
  HIGH_MARGIN_OK_MAX_CV,
  HIGH_MARGIN_OK_MAX_PW_US,
  type ChamberJudgment,
  type Rubric
} from '@/sim/pacemaker/judge'
import type { Chamber, ChamberMetrics } from '@/sim/pacemaker/types'
import GaugeBar, { type GaugeSegment } from './GaugeBar.vue'
import ResultItem from './ResultItem.vue'
import ThresholdLine from './ThresholdLine.vue'

const props = defineProps<{
  chamber: Chamber
  /** 心房リードがあるときだけ部屋の名前を出す */
  name: string
  metrics: ChamberMetrics
  result: ChamberJudgment
  rubric: Rubric
}>()
const t = useT()

const _threshold = computed(() => {
  const status = props.result.threshold
  return {
    ok: status === 'correct',
    neutral: status === 'missing' || status === 'skipped',
    label:
      status === 'correct'
        ? t('正解')
        : status === 'wrong'
          ? t('不正解')
          : status === 'skipped'
            ? t('採点しない')
            : t('保存なし'),
    note:
      status === 'skipped'
        ? t('この症例では閾値を正しく測れないので、採点しません。')
        : props.metrics.true_threshold_cv === null
          ? t('テストをしていないので、正解を出せません。')
          : ''
  }
})

const _margin = computed(() => {
  const [low, high] = props.rubric.safety_margin_percent
  const percent = props.result.marginPercent
  const exempt =
    props.metrics.final_amplitude_cv <= HIGH_MARGIN_OK_MAX_CV &&
    props.metrics.final_pulse_width_us <= HIGH_MARGIN_OK_MAX_PW_US
  const max = Math.max(high * 1.4, (percent ?? 0) * 1.1)
  const segments: GaugeSegment[] = [
    { to: low, label: t('足りない'), tone: 'warn' },
    { to: high, label: t('{low}〜{high} %', { low, high }), tone: 'ok' },
    {
      to: max,
      label: exempt ? t('高いが 2.5 V・0.4 ms 以下で可') : t('高すぎる'),
      tone: exempt ? 'ok' : 'warn'
    }
  ]
  return {
    ok: props.result.margin === 'ok',
    neutral: props.result.margin === 'unknown',
    max,
    segments,
    percent,
    valueLabel: t('{value}(閾値の {percent} %)', {
      value: formatThreshold(props.metrics.final_amplitude_cv, props.metrics.final_pulse_width_us),
      percent: percent ?? '—'
    })
  }
})

const _sensing = computed(() => {
  const sensing = props.result.sensing
  if (!sensing) return null
  const min = props.rubric.sensing_margin_percent ?? 200
  const max = Math.max(min * 2, sensing.marginPercent * 1.15)
  return {
    ok: sensing.ok,
    neutral: sensing.measuredUv === null,
    max,
    min,
    percent: sensing.marginPercent,
    segments: [
      { to: min, label: t('余裕が足りない'), tone: 'warn' },
      { to: max, label: t('目安 {min} % 以上', { min }), tone: 'ok' }
    ] satisfies GaugeSegment[],
    measured: sensing.measuredUv === null ? t('測れず') : formatMillivolts(sensing.measuredUv),
    sensitivity: formatMillivolts(props.metrics.final_sensitivity_uv)
  }
})
</script>

<template>
  <div class="space-y-3">
    <ResultItem
      :id="`${chamber}-threshold`"
      :ok="_threshold.ok"
      :neutral="_threshold.neutral"
      :title="`${name}${t('閾値')}`"
      :status="_threshold.label"
    >
      <ThresholdLine
        v-if="metrics.true_threshold_cv !== null && result.threshold !== 'skipped'"
        :truth-cv="metrics.true_threshold_cv"
        :reported-cv="metrics.reported_threshold_cv"
        :tolerance-cv="rubric.threshold_tolerance_cv"
        :pulse-width-us="metrics.test_pulse_width_us"
        :correct="_threshold.ok"
      />
      <p v-if="_threshold.note" class="text-sm text-slate-600">{{ _threshold.note }}</p>
    </ResultItem>
    <ResultItem
      :id="`${chamber}-margin`"
      :ok="_margin.ok"
      :neutral="_margin.neutral"
      :title="`${name}${t('最終の出力(安全域)')}`"
      :status="_margin.ok ? t('目安の中') : _margin.neutral ? t('判定なし') : t('目安の外')"
    >
      <GaugeBar
        :max="_margin.max"
        :segments="_margin.segments"
        :value="_margin.percent"
        :value-label="_margin.valueLabel"
        :ok="_margin.neutral ? null : _margin.ok"
      />
    </ResultItem>
    <ResultItem
      v-if="_sensing"
      :id="`${chamber}-sensing`"
      :ok="_sensing.ok"
      :neutral="_sensing.neutral"
      :title="`${name}${t('感度')}`"
      :status="_sensing.ok ? t('目安の中') : _sensing.neutral ? t('判定なし') : t('目安の外')"
    >
      <GaugeBar
        :max="_sensing.max"
        :segments="_sensing.segments"
        :value="_sensing.percent"
        :value-label="`${_sensing.percent} %`"
        :ok="_sensing.neutral ? null : _sensing.ok"
      />
      <p class="text-xs text-slate-500">
        {{
          t(
            '測定した波高 {measured}・感度 {sensitivity}(波高 ÷ 感度 {percent} %、目安は {min} % 以上)',
            {
              measured: _sensing.measured,
              sensitivity: _sensing.sensitivity,
              percent: _sensing.percent,
              min: _sensing.min
            }
          )
        }}
      </p>
    </ResultItem>
  </div>
</template>
