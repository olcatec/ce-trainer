<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { mdiStarFourPoints } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { unitName } from '@/sim/cleaning/devices'
import type { Metrics } from '@/sim/cleaning/gamification'
defineProps<{ last?: Metrics; count: number; fresh: boolean }>()
const reward = ref<HTMLElement>()
onMounted(() => {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    reward.value?.animate(
      [
        { transform: 'translateY(6px) scale(.9)', opacity: 0 },
        { transform: 'translateY(0) scale(1.06)', opacity: 1, offset: 0.6 },
        { transform: 'scale(1)', opacity: 1 }
      ],
      { duration: 320, easing: 'ease-out' }
    )
})
</script>
<template>
  <div class="absolute inset-x-2 bottom-2 flex items-end justify-between gap-1 text-xs font-bold">
    <span
      v-if="fresh"
      data-testid="rush-new"
      class="shrink-0 rounded-full bg-amber-200 px-2 py-1 text-amber-950"
      >{{ t('未登録') }}</span
    >
    <div
      v-if="last"
      ref="reward"
      data-testid="rush-previous"
      class="ml-auto flex min-w-0 items-center gap-2 rounded-xl bg-ink-950/95 px-3 py-2 text-white"
    >
      <span class="truncate"
        >{{ t(unitName(last.device, last.unit)) }} <b class="text-sim-200">100%</b>
        {{ (last.elapsedMs / 1000).toFixed(1) }}{{ t('秒') }}</span
      >
      <span
        class="flex shrink-0 items-center gap-1"
        :class="count >= 5 ? 'text-amber-300' : 'text-sim-200'"
        ><SvgIcon :path="mdiStarFourPoints" :size="count >= 5 ? 18 : 14" />{{
          t('{n}台達成', { n: count })
        }}</span
      >
    </div>
  </div>
</template>
