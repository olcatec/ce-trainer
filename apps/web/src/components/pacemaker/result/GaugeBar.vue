<script setup lang="ts">
/**
 * 結果の帯つきの棒(出力の安全域・感度の余裕・心停止の長さ)。横に帯(低い・目安・高い など)を並べ、
 * 値の位置に印と値を出す。色だけに頼らず、帯に文字を、印に値を付ける(自前の HTML。2026-12-11)
 */
import { computed } from 'vue'

export interface GaugeSegment {
  /** 帯の終わり(目盛りの単位)。最後の帯は max まで */
  to: number
  label: string
  tone: 'ok' | 'warn' | 'neutral'
}

const props = defineProps<{
  /** 目盛りの右端 */
  max: number
  segments: GaugeSegment[]
  /** 値。null なら印を出さない */
  value: number | null
  valueLabel: string
  /** 値が良い帯にあるか(印の色。null は対象外) */
  ok: boolean | null
}>()

/** 印の札の寄せ方。端の近くでは札を内側へ寄せ、棒の外にはみ出さないようにする */
const _align = computed(() => {
  const at = props.value === null ? 50 : (props.value / props.max) * 100
  return at < 18
    ? 'items-start -translate-x-[3px]'
    : at > 82
      ? 'items-end translate-x-[calc(-100%+3px)]'
      : 'items-center -translate-x-1/2'
})
const _pct = (value: number) => `${Math.max(0, Math.min(100, (value / props.max) * 100))}%`
const _bands = computed(() => {
  let from = 0
  return props.segments.map(segment => {
    const band = {
      ...segment,
      left: _pct(from),
      width: _pct(Math.min(segment.to, props.max) - from)
    }
    from = Math.min(segment.to, props.max)
    return band
  })
})
const TONE = {
  ok: 'bg-teal-100 text-teal-800',
  warn: 'bg-orange-50 text-orange-700',
  neutral: 'bg-slate-100 text-slate-500'
} as const
</script>

<template>
  <div class="pt-7">
    <div class="relative h-7 w-full overflow-visible rounded-lg">
      <div
        v-for="band in _bands"
        :key="band.label"
        class="absolute top-0 flex h-full items-center justify-center overflow-hidden border-r border-white text-[10px] font-medium first:rounded-l-lg last:rounded-r-lg last:border-r-0"
        :class="TONE[band.tone]"
        :style="{ left: band.left, width: band.width }"
      >
        <span class="truncate px-1">{{ band.label }}</span>
      </div>
      <div
        v-if="value !== null"
        class="absolute -top-7 flex flex-col"
        :class="_align"
        :style="{ left: _pct(value) }"
      >
        <span
          class="font-num rounded-md px-1.5 py-0.5 text-[11px] font-bold whitespace-nowrap text-white"
          :class="ok === null ? 'bg-slate-500' : ok ? 'bg-teal-600' : 'bg-orange-600'"
          >{{ valueLabel }}</span
        >
        <span
          class="h-0 w-0 border-x-[6px] border-t-[7px] border-x-transparent"
          :class="
            ok === null ? 'border-t-slate-500' : ok ? 'border-t-teal-600' : 'border-t-orange-600'
          "
          aria-hidden="true"
        ></span>
        <span
          class="h-7 w-0.5"
          :class="ok === null ? 'bg-slate-500' : ok ? 'bg-teal-600' : 'bg-orange-600'"
        ></span>
      </div>
    </div>
  </div>
</template>
