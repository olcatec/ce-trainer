<script setup lang="ts">
import {
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiFullscreen,
  mdiFullscreenExit,
  mdiStarOutline
} from '@mdi/js'
import { computed } from 'vue'
import CathApproach from '@/components/cath/CathApproach.vue'
import type { CathApproach as Approach } from '@/components/cath/play/useCathApproach'
import DifficultyBadge from '@/components/gamification/DifficultyBadge.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import type { Difficulty } from '@/gamification/difficulty'
import { useT } from '@/i18n'
import type { VesselName } from '@/sim/cath/aortaCore'

const props = defineProps<{
  difficulty?: Difficulty
  vessel: VesselName
  atBest: boolean
  full: boolean
  hidden: boolean
}>()
const approach = defineModel<Approach>({ required: true })
const emit = defineEmits<{
  vessel: [next: VesselName]
  restore: []
  fullscreen: []
  hide: []
}>()
const t = useT()
const _fullLabel = computed(() => (props.full ? t('全画面を終える') : t('全画面で表示')))
const _hideLabel = computed(() => (props.hidden ? t('操作を表示') : t('操作を隠す')))
</script>

<template>
  <div class="col-span-full contents lg:flex lg:flex-wrap lg:items-center lg:gap-2">
    <div
      class="flex flex-wrap items-center gap-1.5 lg:contents"
      :class="full && !hidden ? 'col-span-full min-[35rem]:landscape:col-span-1' : 'col-span-full'"
    >
      <DifficultyBadge v-if="difficulty" :difficulty="difficulty" :dark="full" :compact="full" />
      <div
        role="radiogroup"
        :aria-label="t('造影する冠動脈')"
        class="inline-flex rounded-lg p-0.5"
        :class="full ? 'bg-slate-800' : 'bg-slate-100'"
      >
        <button
          v-for="side in ['lca', 'rca'] as const"
          :key="side"
          type="button"
          role="radio"
          :aria-checked="vessel === side"
          class="rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors focus-visible:outline-sim-500 max-[360px]:px-1.5 max-sm:landscape:px-1.5"
          :class="
            full
              ? 'text-slate-300 hover:text-white aria-checked:bg-sim-700 aria-checked:text-white'
              : 'text-slate-600 hover:text-sim-800 aria-checked:bg-white aria-checked:text-sim-800 aria-checked:shadow-sm'
          "
          :data-testid="`cath-quick-vessel-${side}`"
          @click="emit('vessel', side)"
        >
          {{ side === 'lca' ? 'LCA' : 'RCA' }}
        </button>
      </div>
      <CathApproach v-model="approach" compact :dark="full" />
      <div class="ml-auto flex gap-1.5 lg:order-last">
        <button
          v-if="full"
          type="button"
          class="rounded-lg p-2 text-white hover:bg-slate-800"
          :aria-label="_hideLabel"
          :title="_hideLabel"
          data-testid="cath-quick-hide"
          @click="emit('hide')"
        >
          <SvgIcon :path="hidden ? mdiEyeOutline : mdiEyeOffOutline" :size="20" />
        </button>
        <button
          type="button"
          class="rounded-lg p-2"
          :class="full ? 'text-white hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'"
          :aria-label="_fullLabel"
          :title="_fullLabel"
          data-testid="cath-quick-fullscreen"
          @click="emit('fullscreen')"
        >
          <SvgIcon :path="full ? mdiFullscreenExit : mdiFullscreen" :size="20" />
        </button>
      </div>
    </div>
    <button
      v-if="!hidden"
      type="button"
      :disabled="atBest"
      class="col-start-2 row-start-3 inline-flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-bold disabled:opacity-60 lg:px-2.5 lg:py-1 [@media(max-height:355px)]:py-1"
      :class="
        full ? 'text-sim-200 enabled:hover:bg-slate-800' : 'text-sim-800 enabled:hover:bg-sim-50'
      "
      data-testid="cath-quick-best"
      @click="emit('restore')"
    >
      <SvgIcon
        class="hidden min-[35rem]:landscape:block lg:block"
        :path="mdiStarOutline"
        :size="14"
      />
      {{ t('ベストビューに戻す') }}
    </button>
  </div>
</template>
