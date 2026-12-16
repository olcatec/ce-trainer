<script setup lang="ts">
/**
 * 1 回の結果の点と星(シミュレータに依らない。docs/specs/gamification.md)。
 * 点は 0 から数え上げる(動きを減らす設定なら、すぐに最後の値を出す)
 */
import { mdiCheck, mdiClose, mdiMinus, mdiStar } from '@mdi/js'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import DifficultyBadge from './DifficultyBadge.vue'
import { DIFFICULTY_THEME } from './difficultyTheme'
import { useT, type MessageKey } from '@/i18n'
import {
  SCORE_GROUPS,
  type ScoreGroup,
  type ScoreItem,
  type ScoreResult
} from '@/gamification/types'

const props = defineProps<{
  result: ScoreResult
  starLabels: [MessageKey, MessageKey, MessageKey]
}>()
const t = useT()

const GROUP_LABEL: Record<ScoreGroup, MessageKey> = {
  findings: '所見',
  answers: '問い',
  goals: '目標',
  measure: '測定',
  actions: '行うべき操作',
  safety: '安全',
  bonus: '丁寧さ',
  time: '時間'
}

const _groups = computed(() =>
  SCORE_GROUPS.map(group => ({
    group,
    items: props.result.items.filter(item => item.group === group)
  })).filter(entry => entry.items.length > 0)
)

const _label = (item: ScoreItem) =>
  item.prefix ? `${t(item.prefix)} ${t(item.label)}` : t(item.label)

const shown = ref(0)
let _frame = 0
onMounted(() => {
  const target = props.result.points
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || target === 0) {
    shown.value = target
    return
  }
  const start = performance.now()
  const step = (now: number) => {
    const progress = Math.min(1, (now - start) / 900)
    shown.value = Math.round(target * (1 - (1 - progress) ** 3))
    if (progress < 1) _frame = requestAnimationFrame(step)
  }
  _frame = requestAnimationFrame(step)
})
onBeforeUnmount(() => cancelAnimationFrame(_frame))
</script>

<template>
  <section
    class="rounded-2xl border border-t-4 border-slate-200 bg-white p-4"
    :class="DIFFICULTY_THEME[result.difficulty].accent"
    data-testid="score-card"
    :data-points="result.points"
    :data-stars="result.stars"
  >
    <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div>
        <div class="flex items-baseline gap-1">
          <span class="font-num text-4xl font-bold text-slate-900 tabular-nums" aria-hidden="true"
            >+{{ shown }}</span
          >
          <span class="text-sm font-bold text-slate-600" aria-hidden="true">pt</span>
          <span class="sr-only">{{ t('今回の点 {points} pt', { points: result.points }) }}</span>
        </div>
        <p
          class="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600"
          data-testid="score-multiplier"
        >
          <span class="font-num tabular-nums">{{
            t('項目の合計 {points} pt', { points: result.basePoints })
          }}</span>
          <span aria-hidden="true">×</span>
          <DifficultyBadge :difficulty="result.difficulty" pop />
        </p>
      </div>
      <ul class="flex flex-col gap-1" :aria-label="t('星 {stars} / 3', { stars: result.stars })">
        <li
          v-for="(label, index) in starLabels"
          :key="label"
          class="flex items-center gap-1.5 text-xs"
          :class="result.starsMet[index] ? 'text-slate-800' : 'text-slate-400'"
          :data-testid="`score-star-${index + 1}`"
          :data-met="String(result.starsMet[index])"
        >
          <SvgIcon
            :path="mdiStar"
            :size="20"
            :class="result.starsMet[index] ? 'text-amber-400' : 'text-slate-200'"
          />
          <span class="font-medium">{{ t(label) }}</span>
          <span class="sr-only">{{ result.starsMet[index] ? t('達成') : t('未達成') }}</span>
        </li>
      </ul>
      <div class="ml-auto self-start"><slot name="actions" /></div>
    </div>
    <div class="mt-4 grid gap-3 sm:grid-cols-2">
      <div v-for="entry in _groups" :key="entry.group">
        <p class="mb-1 text-xs font-bold text-slate-500">{{ t(GROUP_LABEL[entry.group]) }}</p>
        <ul class="space-y-0.5">
          <li
            v-for="item in entry.items"
            :key="item.key"
            class="flex items-center gap-2 text-sm"
            :data-testid="`score-item-${item.key}`"
            :data-ok="item.ok === null ? 'neutral' : String(item.ok)"
          >
            <SvgIcon
              :path="item.ok === null ? mdiMinus : item.ok ? mdiCheck : mdiClose"
              :size="16"
              class="shrink-0"
              :class="
                item.ok === null ? 'text-slate-400' : item.ok ? 'text-teal-600' : 'text-orange-600'
              "
            />
            <span :class="item.ok === null ? 'text-slate-400' : 'text-slate-700'">{{
              _label(item)
            }}</span>
            <span
              class="font-num ml-auto text-xs whitespace-nowrap tabular-nums"
              :class="
                item.ok === null
                  ? 'text-slate-400'
                  : item.ok
                    ? 'font-bold text-teal-700'
                    : 'text-slate-500'
              "
              >{{
                item.ok === null ? t('対象外') : item.ok ? `+${item.points}` : `0 / ${item.max}`
              }}</span
            >
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>
