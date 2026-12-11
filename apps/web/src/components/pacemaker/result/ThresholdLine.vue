<script setup lang="ts">
/**
 * 閾値の数直線: 正解の閾値と、保存した閾値を同じ線の上に置く(パルス幅を併記)。
 * 許す幅があれば正解の周りに帯を描く
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import { formatVolts } from '@/sim/pacemaker/format'

const props = defineProps<{
  /** 正解(10 mV 単位)。テストをしていなければ null */
  truthCv: number | null
  /** 保存した閾値。保存していなければ null */
  reportedCv: number | null
  toleranceCv: number
  /** テストのパルス幅(µs) */
  pulseWidthUs: number | null
  correct: boolean
}>()
const t = useT()

const _max = computed(() => {
  const top = Math.max(props.truthCv ?? 0, props.reportedCv ?? 0, 100)
  return Math.ceil((top * 1.35) / 50) * 50
})
const _pct = (cv: number) => `${Math.max(0, Math.min(100, (cv / _max.value) * 100))}%`
const _ticks = computed(() => {
  const step = _max.value > 400 ? 100 : 50
  const ticks: number[] = []
  for (let cv = 0; cv <= _max.value; cv += step) ticks.push(cv)
  return ticks
})
const _width = computed(() =>
  props.pulseWidthUs === null ? '' : `(${(props.pulseWidthUs / 1000).toFixed(1)} ms)`
)
</script>

<template>
  <div class="px-1 pt-7 pb-5">
    <div class="relative h-1.5 rounded-full bg-slate-200">
      <div
        v-if="truthCv !== null && toleranceCv > 0"
        class="absolute top-1/2 h-4 -translate-y-1/2 rounded bg-teal-100"
        :style="{ left: _pct(truthCv - toleranceCv), width: _pct(2 * toleranceCv) }"
      ></div>
      <!-- 正解(上) -->
      <div
        v-if="truthCv !== null"
        class="absolute bottom-full mb-1 flex -translate-x-1/2 flex-col items-center"
        :style="{ left: _pct(truthCv) }"
      >
        <span
          class="font-num rounded-md bg-teal-600 px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap text-white"
        >
          {{ t('正解') }} {{ formatVolts(truthCv) }}{{ _width }}
        </span>
        <span class="h-2 w-0.5 bg-teal-600"></span>
      </div>
      <!-- 保存した閾値(下) -->
      <div
        v-if="reportedCv !== null"
        class="absolute top-full mt-1 flex -translate-x-1/2 flex-col items-center"
        :style="{ left: _pct(reportedCv) }"
      >
        <span class="h-2 w-0.5" :class="correct ? 'bg-teal-600' : 'bg-orange-600'"></span>
        <span
          class="font-num rounded-md border bg-white px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap"
          :class="correct ? 'border-teal-600 text-teal-800' : 'border-orange-600 text-orange-700'"
        >
          {{ t('保存') }} {{ formatVolts(reportedCv) }}
        </span>
      </div>
      <span
        v-for="cv in _ticks"
        :key="cv"
        class="font-num absolute top-full mt-9 -translate-x-1/2 text-[10px] text-slate-400"
        :style="{ left: _pct(cv) }"
        >{{ (cv / 100).toFixed(cv % 100 === 0 ? 0 : 1) }}</span
      >
    </div>
    <p class="mt-14 text-right text-[10px] text-slate-400">V</p>
  </div>
</template>
