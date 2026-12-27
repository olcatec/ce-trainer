<script setup lang="ts">
import { computed } from 'vue'
import { mdiTimerOutline, mdiLightningBolt } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { RUSH_MS } from '@/sim/cleaning/rush'

const props = defineProps<{
  tenths: number
  waiting: boolean
  points: number
  best: number
}>()
const urgent = computed(() => props.tenths <= 100)
const message = computed(() => {
  if (props.tenths > 0 && props.tenths <= 30)
    return t('ラスト{n}秒！', { n: Math.ceil(props.tenths / 10) })
  if (!props.best) return t('返却ラッシュ')
  return props.points > props.best
    ? t('自己ベスト更新中！')
    : t('あと{n}点で記録更新', { n: props.best + 1 - props.points })
})
</script>
<template>
  <div
    class="flex min-w-0 items-stretch rounded-2xl bg-ink-950 p-1 text-xs font-bold text-white shadow-md tabular-nums [@media(max-height:500px)_and_(min-aspect-ratio:3/2)]:w-34 [@media(max-height:500px)_and_(min-aspect-ratio:3/2)]:flex-col"
  >
    <div
      role="timer"
      :aria-label="t('残り時間')"
      class="flex shrink-0 flex-col justify-center gap-1 rounded-xl px-2.5 py-1.5 max-[375px]:px-1"
      :class="urgent ? 'bg-rose-700 text-white' : 'bg-amber-300 text-amber-950'"
    >
      <div class="flex items-center justify-center gap-1 whitespace-nowrap">
        <SvgIcon :path="mdiTimerOutline" :size="16" class="max-[375px]:hidden" />
        {{ t('残り') }}
        <span
          data-testid="rush-time"
          class="min-w-[3.8rem] text-right text-2xl leading-none lg:text-3xl"
          >{{ (tenths / 10).toFixed(1) }}<small class="ml-0.5 text-xs">{{ t('秒') }}</small></span
        >
      </div>
      <svg
        viewBox="0 0 100 4"
        preserveAspectRatio="none"
        aria-hidden="true"
        class="h-1 w-full overflow-hidden rounded-full bg-current/20"
      >
        <rect
          data-testid="rush-bar"
          :width="(tenths * 10000) / RUSH_MS"
          height="4"
          class="fill-current"
        />
      </svg>
    </div>
    <div
      class="flex w-40 min-w-0 flex-col items-center justify-center text-center px-1 py-0.5 max-[405px]:text-[11px] max-[360px]:text-[10px] max-[360px]:px-0 [@media(max-height:500px)_and_(min-aspect-ratio:3/2)]:w-full [@media(max-height:500px)_and_(min-aspect-ratio:3/2)]:text-[11px]"
    >
      <span class="flex items-center gap-1 text-base leading-5">
        <SvgIcon :path="mdiLightningBolt" class="text-amber-300" :size="17" />
        <b data-testid="rush-score">{{ t('{n}点', { n: points }) }}</b>
      </span>
      <template v-if="waiting">
        <span class="pointer-coarse:hidden">{{ t('正面を拭いてスタート') }}</span>
        <span class="hidden pointer-coarse:inline">{{ t('1本指でなぞって開始') }}</span>
      </template>
      <span v-else>{{ message }}</span>
    </div>
  </div>
</template>
