<script setup lang="ts">
import { useT } from '@/i18n'
import type { VesselFocus } from '@/sim/cath/review/vesselFocus'
import { CORONARY_COLORS } from '@/sim/cath/review/vesselTubes'

const focus = defineModel<VesselFocus>({ required: true })
const t = useT()
const _items = [
  { value: null, label: '全体', title: 'すべての冠動脈を表示' },
  { value: 'lad', label: 'LMT・LAD', title: '左主幹部・左前下行枝' },
  { value: 'lcx', label: 'LCx', title: '左回旋枝' },
  { value: 'rca', label: 'RCA', title: '右冠動脈' }
] as const
</script>

<template>
  <div
    class="pointer-events-auto flex w-fit flex-wrap items-center rounded-lg bg-slate-900/90 p-0.5 text-[10px] font-bold text-white"
    role="group"
    :aria-label="t('強調する冠動脈')"
    data-testid="cath-vessel-focus"
    @pointerdown.stop
    @pointermove.stop
    @pointerup.stop
    @touchstart.stop
    @touchmove.stop
    @touchend.stop
  >
    <button
      v-for="item in _items"
      :key="item.label"
      type="button"
      class="flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 hover:bg-white/15 aria-pressed:bg-slate-600 aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-white/60"
      :aria-pressed="focus === item.value"
      :title="t(item.title)"
      @click="focus = focus === item.value ? null : item.value"
    >
      <svg v-if="item.value" width="8" height="8" aria-hidden="true">
        <circle
          cx="4"
          cy="4"
          r="4"
          :fill="'#' + CORONARY_COLORS[item.value].toString(16).padStart(6, '0')"
        />
      </svg>
      {{ t(item.label) }}
    </button>
  </div>
</template>
