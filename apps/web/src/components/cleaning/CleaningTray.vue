<script setup lang="ts">
import { computed } from 'vue'
import { mdiSprayBottle, mdiArrowRight, mdiLightningBolt } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { AGENTS, treatment, type Soil } from '@/sim/cleaning/soil'
import { FOLDED, TOOLS, toolFor } from '@/sim/cleaning/devices'
import { t } from '@/i18n'
const props = defineProps<{
  hunt: boolean
  started: boolean
  normal: boolean
  live: boolean
  activeTool: number
  count: number
  manual: number
  soil?: Soil
  trial: boolean
  agent: number
}>()
defineEmits<{ open: []; start: []; finish: [] }>()
const tool = computed(() =>
  props.activeTool < 0
    ? toolFor(
        props.count,
        props.manual,
        props.count >= 6 && props.soil?.material === 'grip',
        props.trial
      )
    : props.activeTool
)
const choice = computed(() => (props.soil ? treatment(props.soil, props.agent) : undefined))
</script>
<template>
  <div
    class="flex min-h-14 shrink-0 items-center justify-between gap-x-1 rounded-2xl bg-white/90 p-1 shadow-sm lg:gap-x-3 lg:px-3"
  >
    <button
      class="pointer-events-auto flex min-h-10 min-w-9 items-center justify-center gap-1 rounded-xl text-left text-sim-800 hover:bg-sim-50"
      :disabled="!live"
      @click="$emit('open')"
      :aria-label="t('道具と薬剤')"
      :title="t('道具と薬剤')"
      data-testid="tool"
    >
      <SvgIcon :path="mdiSprayBottle" :size="21" />
      <span class="sr-only lg:not-sr-only lg:text-xs"
        >{{ t(tool === FOLDED ? '細部用クロス' : TOOLS[tool]!) }} ·
        <span data-testid="applied-agent">{{ t(AGENTS[choice?.agent ?? 0]!) }}</span></span
      >
      <span v-if="choice?.fallback" class="sr-only">{{ t('適合する剤に自動切替') }}</span>
    </button>
    <button
      v-if="normal"
      data-testid="to-rush"
      :aria-label="t('返却ラッシュ')"
      class="pointer-events-auto flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-xl bg-amber-300 px-2 text-xs font-bold text-amber-950 hover:bg-amber-200 sm:px-4"
      :disabled="!live"
      @click="$emit('start')"
    >
      <SvgIcon :path="mdiLightningBolt" :size="18" />
      <span class="hidden sm:inline">{{ t('返却ラッシュ') }}</span>
      <span class="sm:hidden">{{ t('ラッシュ') }}</span>
    </button>
    <button
      v-if="!hunt && started"
      class="pointer-events-auto flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-xl bg-sim-700 px-2 text-sm whitespace-nowrap font-bold text-white hover:bg-sim-800 disabled:bg-slate-200 disabled:text-slate-500 min-[375px]:px-4 lg:px-8"
      :title="t('拭いた分を記録して次へ')"
      :disabled="!live || !started"
      @click="$emit('finish')"
    >
      {{ t('スキップして次へ') }}<SvgIcon :path="mdiArrowRight" :size="18" />
    </button>
  </div>
</template>
