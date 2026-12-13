<script setup lang="ts">
/**
 * 血液ガスのトレンド(自前の SVG)。PaCO2・PaO2・pH を、時刻の軸をそろえた 3 段のグラフで描く。
 * 正常範囲は帯で、範囲を外れた点は白抜きの点と「高」「低」の文字で示す(色だけに頼らない)。
 * 点には番号を振り、下の一覧にその時の時刻と設定を並べる(スマホでもふれずに読めるように)
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import { labelVisible, rangeFlag, TREND_ITEMS, trendDomain, trendXs } from '@/sim/ventilator/exam'
import type { BloodGasRecord } from '@/sim/ventilator/types'
import { formatSettings, formatTime } from './examFormat'

/** records は時刻の順。fresh は結果が出たばかりの記録の番号(目立たせる) */
const props = defineProps<{ records: BloodGasRecord[]; fresh: number | null }>()

const t = useT()

const W = 360
const H = 90
const AXIS_H = 18
/** 左は項目の名前・単位・正常範囲の文字の場所。上は点の値の文字の場所 */
const PAD = { left: 76, right: 26, top: 24, bottom: 10 }

const xs = computed(() => trendXs(props.records.map(record => record.at_min)))
const _px = (fraction: number) => PAD.left + (W - PAD.left - PAD.right) * fraction
/** 文字を出す点(重ならないように間引く。最新は必ず出す) */
const labelShown = computed(() => labelVisible(xs.value, 46 / (W - PAD.left - PAD.right)))

const charts = computed(() =>
  TREND_ITEMS.map(item => {
    const values = props.records.map(item.read)
    const domain = trendDomain(values, item, item.minSpan)
    const y = (value: number) =>
      PAD.top + (H - PAD.top - PAD.bottom) * (1 - (value - domain.lo) / (domain.hi - domain.lo))
    const points = values.map((value, index) => ({
      x: _px(xs.value[index] ?? 0.5),
      y: y(value),
      text: value.toFixed(item.digits),
      flag: rangeFlag(value, item)
    }))
    return {
      ...item,
      points,
      path: points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' '),
      band: { y: y(item.max), height: Math.max(0, y(item.min) - y(item.max)) },
      latest: points.at(-1),
      label: `${item.name}${item.unit ? `(${item.unit})` : ''}`
    }
  })
)
</script>

<template>
  <figure class="mt-2" data-testid="vent-abg-trend">
    <figcaption class="font-bold">{{ t('血液ガスのトレンド') }}</figcaption>
    <div class="mt-1 space-y-1">
      <svg
        v-for="chart in charts"
        :key="chart.id"
        :viewBox="`0 0 ${W} ${H}`"
        class="block w-full rounded-md border border-slate-100 bg-white"
        role="img"
        :aria-label="
          t('{name} のトレンド: {values}', {
            name: chart.name,
            values: chart.points.map(point => point.text).join('、')
          })
        "
        :data-testid="`vent-abg-trend-${chart.id}`"
      >
        <rect
          :x="PAD.left"
          :y="chart.band.y"
          :width="W - PAD.left - PAD.right"
          :height="chart.band.height"
          class="fill-teal-50"
        />
        <text :x="6" :y="16" class="fill-slate-700 text-[11px] font-bold">{{ chart.name }}</text>
        <text v-if="chart.unit" :x="6" :y="30" class="fill-slate-400 text-[9px]">
          {{ chart.unit }}
        </text>
        <text :x="6" :y="H - 10" class="fill-teal-700 text-[9px]">
          {{ t('正常 {min}–{max}', { min: chart.min, max: chart.max }) }}
        </text>
        <path
          :d="chart.path"
          fill="none"
          stroke-width="1.5"
          class="stroke-slate-400"
          stroke-linejoin="round"
        />
        <g v-for="(point, index) in chart.points" :key="index">
          <!-- 結果が出たばかりの点は橙の輪で囲む(範囲を外れた白抜きの点でも分かるように) -->
          <circle
            v-if="index === fresh"
            :cx="point.x"
            :cy="point.y"
            r="9"
            fill="none"
            stroke-width="2"
            class="stroke-amber-500"
          />
          <circle
            :cx="point.x"
            :cy="point.y"
            :r="index === chart.points.length - 1 ? 5 : 4"
            stroke-width="2"
            :class="[
              point.flag
                ? 'fill-white stroke-rose-600'
                : index === fresh
                  ? 'fill-amber-500 stroke-amber-700'
                  : 'fill-teal-600 stroke-white'
            ]"
          >
            <title>
              {{ index + 1 }}. {{ formatTime(t, records[index]!) }} {{ chart.name }}
              {{ point.text }}
              {{ point.flag === 'high' ? t('高') : point.flag === 'low' ? t('低') : '' }}
              ({{ formatSettings(t, records[index]!) }})
            </title>
          </circle>
          <text
            v-if="labelShown[index]"
            :x="point.x"
            :y="point.y - 12"
            text-anchor="middle"
            class="font-num text-[10px]"
            :class="point.flag ? 'fill-rose-700 font-bold' : 'fill-slate-700'"
          >
            {{ point.text
            }}{{
              point.flag === 'high' ? ` ${t('高')}` : point.flag === 'low' ? ` ${t('低')}` : ''
            }}
          </text>
        </g>
      </svg>
      <!-- 時刻の軸(3 段で共通)。点の番号は下の一覧と同じ -->
      <svg :viewBox="`0 0 ${W} ${AXIS_H}`" class="block w-full" aria-hidden="true">
        <g v-for="(record, index) in records" :key="index">
          <text
            v-if="labelShown[index]"
            :x="_px(xs[index] ?? 0.5)"
            :y="12"
            text-anchor="middle"
            class="font-num text-[10px]"
            :class="index === fresh ? 'fill-amber-700 font-bold' : 'fill-slate-500'"
          >
            {{ index + 1 }}: {{ formatTime(t, record) }}
          </text>
        </g>
      </svg>
    </div>
    <ol class="mt-1 space-y-0.5 text-xs text-slate-600" data-testid="vent-abg-trend-settings">
      <li
        v-for="(record, index) in records"
        :key="index"
        class="flex gap-2"
        :class="index === fresh ? 'font-bold text-amber-800' : ''"
      >
        <span class="font-num w-4 shrink-0 text-right">{{ index + 1 }}</span>
        <span class="font-num w-16 shrink-0">{{ formatTime(t, record) }}</span>
        <span>{{ formatSettings(t, record) }}</span>
      </li>
    </ol>
  </figure>
</template>
