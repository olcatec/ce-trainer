<script setup lang="ts">
import {
  mdiTrophyOutline,
  mdiShimmer,
  mdiStar,
  mdiStarOutline,
  mdiLightningBolt,
  mdiCrown
} from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { unitName } from '@/sim/cleaning/devices'
import type { Notice, Result } from '@/sim/cleaning/results'
import { coverage } from '@/sim/cleaning/gamification'
defineProps<{ previous?: Result; reward?: Notice; bonus: boolean }>()
</script>
<template>
  <div
    v-if="reward"
    role="status"
    :class="
      reward.best
        ? 'bg-linear-to-r from-indigo-900 to-violet-800 text-white ring-2 ring-amber-300'
        : 'bg-amber-50 text-amber-900'
    "
    data-testid="reward"
    class="pointer-events-none absolute top-3 max-sm:top-14 left-1/2 flex w-max max-w-[75%] -translate-x-1/2 items-center gap-2 rounded-full border border-amber-200 px-3 py-2 text-center text-xs font-bold shadow-sm sm:text-sm"
  >
    <SvgIcon
      :path="reward.best ? mdiTrophyOutline : mdiShimmer"
      :size="21"
      :class="reward.best ? 'text-amber-200 motion-safe:animate-bounce' : ''"
    /><span class="flex flex-col"
      ><span v-for="message in reward.messages" :key="message">{{ message }}</span></span
    >
  </div>
  <div
    v-if="previous"
    data-testid="previous"
    aria-live="polite"
    class="pointer-events-none absolute right-2 bottom-2 flex max-w-[96%] flex-col items-end text-[11px] text-white tabular-nums sm:right-4 sm:bottom-4 sm:text-sm"
  >
    <div
      v-if="previous.combo"
      :class="
        previous.combo >= 6 ? 'bg-violet-950' : previous.combo >= 3 ? 'bg-sim-950' : 'bg-ink-950/95'
      "
      class="flex items-center gap-2 rounded-t-lg px-2.5 pt-1.5 text-[10px] font-bold sm:text-xs"
    >
      <span
        v-if="previous.remaining === 0"
        data-testid="perfect"
        class="flex items-center gap-1 text-amber-300"
      >
        <SvgIcon :path="mdiCrown" :size="16" />{{ t('パーフェクト！') }}
      </span>
      <span data-testid="combo" class="inline-flex items-center gap-0.5 text-sim-200">
        <SvgIcon :path="mdiLightningBolt" :size="15" />{{ t('{n}台連続', { n: previous.combo }) }}
      </span>
      <span
        v-if="bonus"
        data-testid="bonus"
        class="rounded-full bg-amber-300 px-1.5 py-0.5 text-amber-950"
        >{{ t('ワイドボーナス') }}</span
      >
    </div>
    <div
      class="flex items-center gap-1.5 rounded-lg bg-ink-950/95 px-2.5 py-1.5 sm:px-3"
      :class="{ 'rounded-tr-none': previous.combo }"
    >
      <span class="text-slate-300">{{ t('前回') }}</span>
      {{ t(unitName(previous.device, previous.unit)) }}
      <b class="text-sim-200">{{ (coverage(previous) / 10).toFixed(1) }}%</b>
      {{ (previous.elapsedMs / 1000).toFixed(1) }}{{ t('秒') }}
      <span class="flex text-amber-300"
        ><SvgIcon
          v-for="n in 3"
          :key="n"
          :path="n <= previous.score.stars ? mdiStar : mdiStarOutline"
          :size="14"
      /></span>
    </div>
  </div>
</template>
