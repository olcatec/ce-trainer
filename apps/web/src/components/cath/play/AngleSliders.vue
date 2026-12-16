<script setup lang="ts">
/**
 * PC の、管球(C アーム)の角度のスライダー(LAO/RAO と CRA/CAU)。ドラッグ・矢印キーと同じ角度を動かす。
 * スライダーを選んでいる間の矢印キーは、スライダー自身が受ける(1° ずつ)
 */
import { computed } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import { ANGLE_LIMITS, clampAngles } from '@/sim/cath/quiz/angleControl'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'

/** overlay は画像の上に重ねる、1 行ずつの小さな見た目 */
const props = defineProps<{ angles: CarmAngles; overlay?: boolean }>()
const emit = defineEmits<{ change: [angles: CarmAngles] }>()
const t = useT()

const SLIDERS: {
  key: keyof CarmAngles
  label: MessageKey
  limits: readonly [number, number]
  low: string
  high: string
}[] = [
  { key: 'lao', label: 'RAO/LAO の角度', limits: ANGLE_LIMITS.lao, low: 'RAO', high: 'LAO' },
  { key: 'cranial', label: 'CAU/CRA の角度', limits: ANGLE_LIMITS.cranial, low: 'CAU', high: 'CRA' }
]

const values = computed(() => ({
  lao: Math.round(props.angles.lao),
  cranial: Math.round(props.angles.cranial)
}))
const shown = (key: keyof CarmAngles, low: string, high: string) => {
  const value = values.value[key]
  return `${value >= 0 ? high : low} ${Math.abs(value)}°`
}

function change(key: keyof CarmAngles, event: Event): void {
  const value = Number((event.target as HTMLInputElement).value)
  emit('change', clampAngles({ ...values.value, [key]: value }))
}
</script>

<template>
  <div v-if="overlay" class="space-y-1.5" data-testid="cath-sliders">
    <label
      v-for="slider in SLIDERS"
      :key="slider.key"
      class="flex items-center gap-2 text-[11px] font-bold text-white/80"
    >
      <span class="font-num w-8 text-right">{{ slider.low }}</span>
      <input
        type="range"
        class="block h-1.5 min-w-0 flex-1 cursor-pointer accent-teal-400"
        :min="slider.limits[0]"
        :max="slider.limits[1]"
        step="1"
        :value="values[slider.key]"
        :aria-label="t(slider.label)"
        :aria-valuetext="shown(slider.key, slider.low, slider.high)"
        :data-testid="`cath-slider-${slider.key}`"
        @input="change(slider.key, $event)"
      />
      <span class="font-num w-8">{{ slider.high }}</span>
    </label>
  </div>
  <fieldset
    v-else
    class="space-y-2 rounded-xl border border-slate-200 px-4 pt-2 pb-3"
    data-testid="cath-sliders"
  >
    <legend class="px-1 text-xs text-slate-500">{{ t('管球の角度') }}</legend>
    <label v-for="slider in SLIDERS" :key="slider.key" class="block">
      <span class="flex items-baseline justify-between text-xs text-slate-500">
        <span class="font-num">{{ slider.low }} {{ -slider.limits[0] }}°</span>
        <span class="font-num text-sm font-bold text-slate-800">{{
          shown(slider.key, slider.low, slider.high)
        }}</span>
        <span class="font-num">{{ slider.high }} {{ slider.limits[1] }}°</span>
      </span>
      <input
        type="range"
        class="mt-1 block w-full cursor-pointer accent-teal-700"
        :min="slider.limits[0]"
        :max="slider.limits[1]"
        step="1"
        :value="values[slider.key]"
        :aria-label="t(slider.label)"
        :aria-valuetext="shown(slider.key, slider.low, slider.high)"
        :data-testid="`cath-slider-${slider.key}`"
        @input="change(slider.key, $event)"
      />
    </label>
  </fieldset>
</template>
