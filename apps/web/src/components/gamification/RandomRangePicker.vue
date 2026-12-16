<script setup lang="ts">
/**
 * ランダムの始めの画面の「出題の範囲」(初級だけ・中級まで・上級まで)と、引いた症例の難易度。
 * ボタンは級ごとのテーマの色と段の棒のアイコン(difficultyTheme.ts。棒の数 = その級まで)。
 * 範囲は端末に覚える(gamification/difficulty.ts の saveRandomRange)。切り替えたら Play が始めの画面のまま引き直す。
 * 矢印キーで選べる radiogroup(選んだボタンだけがタブで止まる)。引いた症例の難易度は読み上げで知らせる
 */
import { computed, ref } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT, type MessageKey } from '@/i18n'
import { DIFFICULTIES, RANGE_LABEL, type Difficulty } from '@/gamification/difficulty'
import DifficultyBadge from './DifficultyBadge.vue'
import { DIFFICULTY_ICON, DIFFICULTY_THEME } from './difficultyTheme'

const props = defineProps<{
  /** 選んでいる範囲(この難易度まで) */
  range: Difficulty
  /** 引いた症例の難易度 */
  difficulty: Difficulty
}>()
const emit = defineEmits<{ change: [range: Difficulty] }>()
const t = useT()

const _INCLUDES: Record<Difficulty, MessageKey> = {
  1: '初級の症例だけを出します',
  2: '初級と中級の症例から出します',
  3: '初級・中級・上級のすべての症例から出します'
}
const includes = computed(() => t(_INCLUDES[props.range]))

const buttons = ref<HTMLButtonElement[]>([])

function choose(level: Difficulty): void {
  if (level !== props.range) emit('change', level)
}

/** 矢印キー・Home・End で隣の範囲へ(radiogroup の決まり) */
function onKey(event: KeyboardEvent, index: number): void {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
  let next: number | null = null
  if (step !== undefined) next = (index + step + DIFFICULTIES.length) % DIFFICULTIES.length
  if (event.key === 'Home') next = 0
  if (event.key === 'End') next = DIFFICULTIES.length - 1
  if (next === null) return
  event.preventDefault()
  buttons.value[next]?.focus()
  choose(DIFFICULTIES[next]!)
}
</script>

<template>
  <div data-testid="random-range">
    <p id="random-range-label" class="text-sm font-bold">{{ t('出題の範囲') }}</p>
    <div
      role="radiogroup"
      aria-labelledby="random-range-label"
      aria-describedby="random-range-includes"
      class="mt-2 grid grid-cols-3 gap-2"
    >
      <button
        v-for="(level, index) in DIFFICULTIES"
        :key="level"
        ref="buttons"
        type="button"
        role="radio"
        :aria-checked="range === level"
        :tabindex="range === level ? 0 : -1"
        :class="[
          'flex flex-col items-center gap-0.5 rounded-xl border-2 px-2 py-2 text-sm font-bold whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 sm:flex-row sm:justify-center sm:gap-1.5',
          range === level
            ? [DIFFICULTY_THEME[level].selected, 'motion-safe:animate-difficulty-pop']
            : DIFFICULTY_THEME[level].idle
        ]"
        :data-testid="`random-range-${level}`"
        @click="choose(level)"
        @keydown="onKey($event, index)"
      >
        <SvgIcon :path="DIFFICULTY_ICON[level]" :size="22" />
        {{ t(RANGE_LABEL[level]) }}
      </button>
    </div>
    <p id="random-range-includes" class="mt-1.5 text-xs text-slate-500">{{ includes }}</p>
    <p
      class="mt-3 flex items-center gap-1.5 text-sm text-slate-600"
      data-testid="random-difficulty"
      aria-live="polite"
    >
      {{ t('この症例') }}
      <DifficultyBadge :key="difficulty" :difficulty="difficulty" pop />
    </p>
  </div>
</template>
