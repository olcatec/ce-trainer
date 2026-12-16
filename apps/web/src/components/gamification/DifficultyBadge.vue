<script setup lang="ts">
/**
 * 症例の難易度の札(初級・中級・上級と、点の倍率)。色だけに頼らず、文字で難易度を出す。
 * Astro のページ(症例の一覧)からも、Vue の部品からも使う
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import { DIFFICULTY_LABEL, multiplierText, type Difficulty } from '@/gamification/difficulty'

const props = withDefaults(
  defineProps<{
    difficulty: Difficulty
    /** 倍率(×1.5 など)も出す */
    multiplier?: boolean
    /** 暗い帯の上に置く */
    dark?: boolean
  }>(),
  { multiplier: true, dark: false }
)
const t = useT()

const _LIGHT: Record<Difficulty, string> = {
  1: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  2: 'bg-amber-50 text-amber-800 ring-amber-200',
  3: 'bg-rose-50 text-rose-800 ring-rose-200'
}
const _DARK: Record<Difficulty, string> = {
  1: 'bg-emerald-900/60 text-emerald-100 ring-emerald-500/50',
  2: 'bg-amber-900/60 text-amber-100 ring-amber-500/50',
  3: 'bg-rose-900/60 text-rose-100 ring-rose-500/50'
}

const tone = computed(() => (props.dark ? _DARK : _LIGHT)[props.difficulty])
</script>

<template>
  <span
    class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap ring-1"
    :class="tone"
    data-testid="difficulty-badge"
    :data-difficulty="difficulty"
  >
    {{ t(DIFFICULTY_LABEL[difficulty]) }}
    <span v-if="multiplier" class="font-num font-medium tabular-nums">{{
      multiplierText(difficulty)
    }}</span>
  </span>
</template>
