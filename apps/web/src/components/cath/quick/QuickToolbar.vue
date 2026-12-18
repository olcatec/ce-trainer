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
      <div role="radiogroup" :aria-label="t('造影する冠動脈')" class="flex gap-1.5">
        <button
          v-for="side in ['lca', 'rca'] as const"
          :key="side"
          type="button"
          role="radio"
          :aria-checked="vessel === side"
          class="rounded-lg border px-2.5 py-1 text-xs font-bold hover:border-teal-500 max-[360px]:px-1.5 max-sm:landscape:px-1.5"
          :class="
            full
              ? 'border-slate-600 text-white aria-checked:border-teal-400 aria-checked:bg-teal-800'
              : 'border-slate-300 text-slate-700 aria-checked:border-teal-600 aria-checked:bg-teal-50 aria-checked:text-teal-900'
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
          class="rounded-lg border border-slate-600 p-1.5 text-white hover:bg-slate-800"
          :aria-label="_hideLabel"
          :title="_hideLabel"
          data-testid="cath-quick-hide"
          @click="emit('hide')"
        >
          <SvgIcon :path="hidden ? mdiEyeOutline : mdiEyeOffOutline" :size="20" />
        </button>
        <button
          type="button"
          class="rounded-lg border p-1.5"
          :class="
            full
              ? 'border-teal-400 bg-teal-800 text-white'
              : 'border-slate-300 text-slate-700 hover:border-teal-500'
          "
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
      class="col-start-2 row-start-3 inline-flex items-center justify-center gap-1 rounded-lg border border-amber-400 py-2 text-xs font-bold disabled:opacity-40 lg:px-2.5 lg:py-1 [@media(max-height:355px)]:py-1"
      :class="full ? 'text-amber-300 hover:bg-amber-950' : 'text-amber-800 hover:bg-amber-50'"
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
