<script setup lang="ts">
/**
 * 症例の難易度の札(段の棒のアイコン・初級/中級/上級・点の倍率)。色は級ごとのテーマ(difficultyTheme.ts)。
 * 色だけに頼らず、アイコンの段の数と文字でも級を出す。Astro のページ(症例の一覧)からも、Vue の部品からも使う
 */
import { computed } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import { DIFFICULTY_LABEL, multiplierText, type Difficulty } from '@/gamification/difficulty'
import { DIFFICULTY_ICON, DIFFICULTY_THEME } from './difficultyTheme'

const props = withDefaults(
  defineProps<{
    difficulty: Difficulty
    /** 倍率(×1.5 など)も出す */
    multiplier?: boolean
    /** 暗い帯の上に置く */
    dark?: boolean
    /** 狭い画面ではアイコンだけにする(名前は読み上げに残す) */
    compact?: boolean
    /** 出たときに弾ませる(動きを減らす設定では動かさない) */
    pop?: boolean
  }>(),
  { multiplier: true, dark: false, compact: false, pop: false }
)
const t = useT()

const tone = computed(() => {
  const theme = DIFFICULTY_THEME[props.difficulty]
  return props.dark ? theme.badgeDark : theme.badge
})
</script>

<template>
  <span
    class="inline-flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1.5 text-xs font-bold whitespace-nowrap ring-1"
    :class="[tone, pop ? 'motion-safe:animate-difficulty-pop' : '', compact ? 'max-sm:px-1.5' : '']"
    data-testid="difficulty-badge"
    :data-difficulty="difficulty"
    :title="t(DIFFICULTY_LABEL[difficulty])"
  >
    <SvgIcon :path="DIFFICULTY_ICON[difficulty]" :size="14" class="shrink-0" />
    <span :class="compact ? 'max-sm:sr-only' : ''">{{ t(DIFFICULTY_LABEL[difficulty]) }}</span>
    <span v-if="multiplier" class="font-num font-medium tabular-nums">{{
      multiplierText(difficulty)
    }}</span>
  </span>
</template>
