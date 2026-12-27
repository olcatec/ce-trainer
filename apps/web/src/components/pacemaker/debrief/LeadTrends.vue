<script setup lang="ts">
/**
 * 解説の推移のグラフ: 部屋(心房・心室)ごとに、閾値・波高・抵抗の小さなグラフを並べる(縦軸は 1 つずつ)。
 * plain: 目安の帯と、目安を外れた印を出さない(クイック判定の出題中。印が答えの手がかりになるため)
 */
import { computed } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import { formatMillivolts, formatVolts } from '@/sim/pacemaker/format'
import {
  flagTrend,
  LEAD_RANGES,
  trendValues,
  type FlaggedValue,
  type TrendKind
} from '@/sim/pacemaker/leadTrends'
import type { LeadTrend } from '@/sim/pacemaker/scenarioDoc'
import type { Chamber } from '@/sim/pacemaker/types'
import TrendChart, { type TrendPoint } from './TrendChart.vue'

const props = defineProps<{ leads: Partial<Record<Chamber, LeadTrend>>; plain?: boolean }>()
const t = useT()

const _format = (kind: TrendKind, value: number) =>
  kind === 'threshold'
    ? `${formatVolts(Math.round(value * 100))}(0.4 ms)`
    : kind === 'sensing'
      ? formatMillivolts(Math.round(value * 1000))
      : `${Math.round(value)} Ω`

const _flagText = (flag: FlaggedValue['flag']) =>
  flag === 'above'
    ? t('目安より高い')
    : flag === 'below'
      ? t('目安より低い')
      : flag === 'jump_up'
        ? t('前の回から急に上がった')
        : flag === 'jump_down'
          ? t('前の回から急に下がった')
          : undefined

const _bandLabel = (kind: TrendKind, chamber: Chamber) => {
  const range = LEAD_RANGES[kind][chamber] as { min?: number; max?: number }
  const unit = (value: number) => _format(kind, value)
  if (range.min !== undefined && range.max !== undefined)
    return t('目安 {min}〜{max}', { min: unit(range.min), max: unit(range.max) })
  // 閾値・波高の目安は植込みのときの推奨(閾値は 0.5 ms の値)。慢性期の合意された値は見つからなかった
  if (range.min !== undefined) return t('植込み時の目安 {value} 以上', { value: unit(range.min) })
  return t('植込み時の目安 {value} 以下(0.5 ms)', {
    value: formatVolts(Math.round((range.max ?? 0) * 100))
  })
}

const KINDS: { kind: TrendKind; title: MessageKey; minSpan: number }[] = [
  { kind: 'threshold', title: '閾値', minSpan: 1 },
  { kind: 'sensing', title: '波高', minSpan: 2 },
  { kind: 'impedance', title: 'リード抵抗', minSpan: 300 }
]

const _groups = computed(() =>
  (['a', 'v'] as const)
    .filter(chamber => props.leads[chamber])
    .map(chamber => {
      const trend = props.leads[chamber]!
      return {
        chamber,
        label: chamber === 'a' ? t('心房リード') : t('心室リード'),
        charts: KINDS.map(({ kind, title, minSpan }) => {
          const points: TrendPoint[] = flagTrend(kind, chamber, trendValues(trend, kind)).map(
            item => ({
              value: item.value,
              label: _format(kind, item.value),
              flag: props.plain ? undefined : _flagText(item.flag)
            })
          )
          const range = LEAD_RANGES[kind][chamber] as { min?: number; max?: number }
          return {
            kind,
            title: t(title),
            points,
            minSpan,
            band: props.plain ? undefined : { ...range, label: _bandLabel(kind, chamber) }
          }
        }).filter(chart => chart.points.length > 0)
      }
    })
)
</script>

<template>
  <section class="space-y-3" data-testid="pm-debrief-trends">
    <h3 class="text-sm font-bold text-slate-800">{{ t('リードの測定値の推移(自動測定)') }}</h3>
    <div v-for="group in _groups" :key="group.chamber">
      <p class="mb-1 text-xs font-bold text-slate-500">{{ group.label }}</p>
      <div class="grid gap-2 sm:grid-cols-3">
        <TrendChart
          v-for="chart in group.charts"
          :key="chart.kind"
          :title="chart.title"
          :points="chart.points"
          :band="chart.band"
          :min-span="chart.minSpan"
        />
      </div>
    </div>
  </section>
</template>
