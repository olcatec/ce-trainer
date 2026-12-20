<script setup lang="ts">
/** 調整の画面の、名前・スライダー・値の 1 行 */
const props = defineProps<{
  label: string
  min: number
  max: number
  step: number
  disabled?: boolean
  /** 値の後ろに付ける単位 */
  unit?: string
  /** 値の代わりに出す文字(「なし」など) */
  display?: string
}>()
const value = defineModel<number>({ required: true })

/** step の小数の桁に合わせて表示する */
const digits = Math.max(0, -Math.floor(Math.log10(props.step) + 1e-9))
</script>

<template>
  <label class="grid grid-cols-[9.5rem_1fr_4.5rem] items-center gap-2 text-xs">
    <span class="truncate text-slate-700">{{ label }}</span>
    <input
      v-model.number="value"
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :disabled="disabled"
      class="w-full accent-teal-700 disabled:opacity-40"
    />
    <span class="font-num text-right text-slate-600 tabular-nums">{{
      display ?? `${value.toFixed(digits)}${unit ?? ''}`
    }}</span>
  </label>
</template>
