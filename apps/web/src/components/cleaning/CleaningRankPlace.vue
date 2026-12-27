<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { mdiArrowUpBold, mdiStarFourPoints } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import type { Period, Standings } from '@/sim/cleaning/useStandings'
import { promotion } from '@/sim/cleaning/rankAwards'

const props = defineProps<{
  board: Standings
  period: Period
  celebrate: (key: Period) => boolean
}>()
const badge = ref<HTMLElement>()
const number = ref<HTMLElement>()
const shown = ref<number>()
const change = computed(() => promotion(props.board))
let frame = 0
onMounted(() => {
  const jump = change.value
  const rank = props.board.mine?.rank
  if (
    !rank ||
    !jump ||
    !props.celebrate(props.period) ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return
  const delay = jump.first ? 0 : 420
  badge.value?.animate(
    [
      { transform: 'translateY(8px) scale(.9)', opacity: 0 },
      { transform: 'translateY(-2px) scale(1.05)', opacity: 1, offset: 0.7 },
      { transform: 'none', opacity: 1 }
    ],
    { duration: 360, delay, fill: 'backwards', easing: 'ease-out' }
  )
  number.value?.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.18)', color: '#047857' },
      { transform: 'scale(1)' }
    ],
    { duration: 360, delay, easing: 'ease-out' }
  )
  if (jump.first) return
  const delta = jump.gain,
    from = rank + delta
  let start: number | undefined
  function step(now: number) {
    start ??= now
    const progress = Math.min(1, (now - start) / 420)
    shown.value = from - Math.round(delta * (1 - (1 - progress) ** 3))
    if (progress < 1) frame = requestAnimationFrame(step)
    else shown.value = undefined
  }
  shown.value = from
  frame = requestAnimationFrame(step)
})
onUnmounted(() => cancelAnimationFrame(frame))
</script>
<template>
  <template v-if="board.mine">
    <span class="mt-1 flex flex-wrap items-baseline gap-x-1">
      <strong
        ref="number"
        class="origin-left text-xl text-indigo-800"
        :aria-label="t('{n}位', { n: board.mine.rank })"
        >{{ t('{n}位', { n: shown ?? board.mine.rank }) }}</strong
      >

      <span class="text-xs text-slate-600">{{ t('/ {n}人', { n: board.total }) }}</span></span
    >
    <span class="block font-bold">{{ t('{n}点', { n: board.mine.points }) }}</span>
    <span
      v-if="change"
      ref="badge"
      role="status"
      data-testid="rank-change"
      class="mt-1 inline-flex origin-left items-center gap-0.5 rounded-full px-2 py-1 text-xs font-bold"
      :class="change.first ? 'bg-amber-100 text-amber-950' : 'bg-emerald-100 text-emerald-900'"
    >
      <SvgIcon :path="change.first ? mdiStarFourPoints : mdiArrowUpBold" :size="14" />
      {{ change.first ? t('初ランクイン') : t('{n}位アップ', { n: change.gain }) }}
    </span>
  </template>
  <span v-else class="block py-2 text-xs">{{ t('記録なし') }}</span>
</template>
