<script setup lang="ts">
import { mdiTimerOutline } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t, type MessageKey } from '@/i18n'
import { unitName, type Device } from '@/sim/cleaning/devices'
defineProps<{
  device: Device
  unit: number
  index: number
  time?: number
  rate: number
  panel: MessageKey
  rare: boolean
  hunt: boolean
}>()
</script>
<template>
  <div class="flex min-w-0 flex-1 items-center gap-2 pl-1 sm:gap-4">
    <span class="hidden text-xs font-bold text-slate-300 sm:inline">{{
      t('{n}台目', { n: index + 1 })
    }}</span>
    <div class="min-w-0 flex-1">
      <h2
        class="line-clamp-2 text-xs font-bold leading-tight min-[365px]:text-sm lg:text-lg"
        :class="rare && 'text-amber-200'"
        data-testid="device"
      >
        {{ t(unitName(device, unit)) }}
      </h2>
      <span data-testid="panel" class="sr-only">{{ hunt ? t('見落とし探し') : t(panel) }}</span>
    </div>
    <b
      class="text-lg leading-tight text-sim-300 tabular-nums lg:text-2xl"
      :aria-label="t('拭き取り率')"
      data-testid="coverage"
      >{{ (rate / 10).toFixed(1) }}<small class="ml-0.5 text-xs">%</small></b
    >
    <div
      v-if="time !== undefined"
      class="mr-1 hidden items-center gap-1 text-sm text-slate-300 tabular-nums sm:flex"
    >
      <SvgIcon :path="mdiTimerOutline" :size="16" />
      <span
        >{{ (Math.floor(time / 100) / 10).toFixed(1) }}<small>{{ t('秒') }}</small></span
      >
    </div>
  </div>
</template>
