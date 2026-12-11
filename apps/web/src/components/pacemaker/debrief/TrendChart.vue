<script setup lang="ts">
/**
 * 1 つの測定値の推移の小さなグラフ(自前の SVG。縦軸は 1 つだけ)。
 * 目安の範囲を帯で、目安を外れた点・急に変わった点を橙の輪と下の文で示す(色だけに頼らない)
 */
import { computed } from 'vue'
import { useT } from '@/i18n'

export interface TrendPoint {
  value: number
  /** 表示用の値(単位つき) */
  label: string
  /** 目安を外れた・急に変わった(下の文に理由を出す) */
  flag?: string
}

const props = defineProps<{
  title: string
  points: TrendPoint[]
  /** 目安の範囲(グラフの単位)。無ければ帯を描かない */
  band?: { min?: number; max?: number; label: string }
  /** 縦軸の範囲の最小の幅(値が近いときに線が暴れないように) */
  minSpan: number
}>()

const t = useT()

const W = 260
const H = 120
const PAD = { left: 8, right: 8, top: 12, bottom: 22 }

const _domain = computed(() => {
  const values = props.points.map(point => point.value)
  const bandValues = [props.band?.min, props.band?.max].filter(
    (value): value is number => value !== undefined
  )
  let lo = Math.min(...values, ...bandValues)
  let hi = Math.max(...values, ...bandValues)
  if (hi - lo < props.minSpan) {
    const mid = (hi + lo) / 2
    lo = mid - props.minSpan / 2
    hi = mid + props.minSpan / 2
  }
  const margin = (hi - lo) * 0.12
  return { lo: Math.max(0, lo - margin), hi: hi + margin }
})

const _x = (index: number) =>
  props.points.length <= 1
    ? W / 2
    : PAD.left + ((W - PAD.left - PAD.right) * index) / (props.points.length - 1)
const _y = (value: number) => {
  const { lo, hi } = _domain.value
  return PAD.top + (H - PAD.top - PAD.bottom) * (1 - (value - lo) / (hi - lo))
}

const _path = computed(() =>
  props.points
    .map((point, index) => `${index ? 'L' : 'M'}${_x(index)},${_y(point.value)}`)
    .join(' ')
)
const _bandRect = computed(() => {
  if (!props.band) return null
  const top = _y(Math.min(props.band.max ?? _domain.value.hi, _domain.value.hi))
  const bottom = _y(Math.max(props.band.min ?? _domain.value.lo, _domain.value.lo))
  return { y: top, height: Math.max(0, bottom - top) }
})
/** 同じ理由の印は 1 行にまとめる(例: 「1.2・0.9・0.6 mV: 目安より低い」) */
const _flags = computed(() => {
  const groups = new Map<string, string[]>()
  for (const point of props.points) {
    if (point.flag) groups.set(point.flag, [...(groups.get(point.flag) ?? []), point.label])
  }
  return [...groups].map(([flag, labels]) => ({ flag, labels: labels.join('・') }))
})
const _last = computed(() => props.points[props.points.length - 1])
</script>

<template>
  <figure class="rounded-xl border border-slate-200 bg-white p-3">
    <figcaption class="flex items-baseline justify-between gap-2">
      <span class="text-sm font-bold text-slate-800">{{ title }}</span>
      <span v-if="_last" class="font-num text-sm font-bold text-slate-900">{{ _last.label }}</span>
    </figcaption>
    <svg
      :viewBox="`0 0 ${W} ${H}`"
      class="mt-1 w-full"
      role="img"
      :aria-label="`${title}: ${points.map(point => point.label).join('、')}`"
    >
      <rect
        v-if="_bandRect"
        :x="PAD.left"
        :y="_bandRect.y"
        :width="W - PAD.left - PAD.right"
        :height="_bandRect.height"
        class="fill-teal-50"
      />
      <path
        :d="_path"
        fill="none"
        stroke-width="2"
        class="stroke-teal-600"
        stroke-linejoin="round"
      />
      <g v-for="(point, index) in points" :key="index">
        <!-- 当たり判定は点より大きく(ふれると値が出る) -->
        <circle :cx="_x(index)" :cy="_y(point.value)" r="12" fill="transparent">
          <title>{{ point.label }}{{ point.flag ? `(${point.flag})` : '' }}</title>
        </circle>
        <circle
          :cx="_x(index)"
          :cy="_y(point.value)"
          :r="point.flag ? 6 : 4"
          :class="point.flag ? 'fill-white stroke-orange-600' : 'fill-teal-600 stroke-white'"
          stroke-width="2"
          pointer-events="none"
        />
      </g>
      <text :x="PAD.left" :y="H - 6" class="fill-slate-400 text-[10px]">{{ t('古い') }}</text>
      <text :x="W - PAD.right" :y="H - 6" text-anchor="end" class="fill-slate-400 text-[10px]">
        {{ t('最新') }}
      </text>
    </svg>
    <p v-if="band" class="font-num mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
      <span class="inline-block h-2.5 w-4 rounded-sm bg-teal-50 ring-1 ring-teal-100"></span>
      {{ band.label }}
    </p>
    <ul v-if="_flags.length" class="mt-1 space-y-0.5">
      <li v-for="group in _flags" :key="group.flag" class="text-[11px] font-medium text-orange-700">
        <span aria-hidden="true">▲</span><span class="font-num">{{ group.labels }}</span
        >: {{ group.flag }}
      </li>
    </ul>
  </figure>
</template>
