<script setup lang="ts">
/**
 * ランダムの始めの画面の「出題の範囲」(初級だけ・中級まで・上級まで)と、引いた症例の難易度。
 * 範囲は端末に覚える(gamification/difficulty.ts の saveRandomRange)。切り替えたら Play が引き直す
 */
import { useT } from '@/i18n'
import { DIFFICULTIES, RANGE_LABEL, type Difficulty } from '@/gamification/difficulty'
import DifficultyBadge from './DifficultyBadge.vue'

defineProps<{
  /** 選んでいる範囲(この難易度まで) */
  range: Difficulty
  /** 引いた症例の難易度 */
  difficulty: Difficulty
}>()
const emit = defineEmits<{ change: [range: Difficulty] }>()
const t = useT()
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="random-range">
    <div class="flex items-center gap-2">
      <span id="random-range-label" class="text-sm font-bold">{{ t('出題の範囲') }}</span>
      <div role="radiogroup" aria-labelledby="random-range-label" class="flex gap-1.5">
        <button
          v-for="level in DIFFICULTIES"
          :key="level"
          type="button"
          role="radio"
          :aria-checked="range === level"
          :class="[
            'rounded-xl border px-3 py-1.5 text-sm font-bold',
            range === level
              ? 'border-teal-600 bg-teal-50 text-teal-900'
              : 'border-slate-300 text-slate-700 hover:border-teal-500'
          ]"
          :data-testid="`random-range-${level}`"
          @click="emit('change', level)"
        >
          {{ t(RANGE_LABEL[level]) }}
        </button>
      </div>
    </div>
    <p class="flex items-center gap-1.5 text-sm text-slate-600" data-testid="random-difficulty">
      {{ t('この症例') }}
      <DifficultyBadge :difficulty="difficulty" />
    </p>
  </div>
</template>
