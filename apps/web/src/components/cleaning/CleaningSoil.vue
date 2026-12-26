<script setup lang="ts">
import { computed } from 'vue'
import {
  mdiFingerprint,
  mdiWater,
  mdiWaterOutline,
  mdiGrain,
  mdiWaterOpacity,
  mdiCheckCircle
} from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { STAIN_LABELS, treatment, type Soil } from '@/sim/cleaning/soil'

const props = defineProps<{ soil: Soil; agent: number; cleared: boolean }>()
const choice = computed(() => treatment(props.soil, props.agent))
const appearance = {
  print: [mdiFingerprint, 'text-slate-600'],
  oil: [mdiWaterOpacity, 'text-amber-700'],
  liquid: [mdiWaterOutline, 'text-sky-700'],
  blood: [mdiWater, 'text-red-800'],
  dry: [mdiGrain, 'text-orange-900']
} as const
</script>
<template>
  <div
    class="pointer-events-none absolute left-0 top-2 flex flex-col items-start gap-1 landscape:lg:top-4"
  >
    <div
      class="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/95 py-1 pl-2 pr-2.5 text-xs font-bold shadow-xs"
      data-testid="stain"
      :class="cleared ? 'text-sim-700' : appearance[soil.stain][1]"
    >
      <SvgIcon :path="cleared ? mdiCheckCircle : appearance[soil.stain][0]" :size="16" />
      {{ t(STAIN_LABELS[soil.stain]) }}
    </div>
    <span
      v-if="!cleared && choice.passes > 1"
      data-testid="repeat"
      class="rounded-full bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-950"
      >{{ t('濃い跡は{n}回', { n: choice.passes }) }}</span
    >
  </div>
</template>
