<script setup lang="ts">
/**
 * 「冠動脈を作って学ぶ」の冠動脈の走行のメニュー(3D の中に重ねる。2026-12-16 オーナー決定)。
 * 「走行を変える」(新しい種)・前の走行に戻る・優位の型(自動・右・バランス・左)。何度も押せるよう、押しても閉じない
 */
import { mdiArrowULeftTop, mdiClose, mdiShuffleVariant } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT, type MessageKey } from '@/i18n'
import type { Dominance } from '@/sim/cath/coronaryCore'
import type { DominanceChoice } from '@/sim/cath/explore/state'

defineProps<{
  seed: number
  choice: DominanceChoice
  /** いまの走行の優位の型 */
  dominance: Dominance
  canBack: boolean
}>()
const emit = defineEmits<{
  next: []
  back: []
  dominance: [choice: DominanceChoice]
  close: []
}>()
const t = useT()

const CHOICES: { value: DominanceChoice; label: MessageKey }[] = [
  { value: 'auto', label: '自動' },
  { value: 'right', label: '右優位' },
  { value: 'balanced', label: 'バランス' },
  { value: 'left', label: '左優位' }
]
const NAMES: Record<Dominance, MessageKey> = {
  right: '右優位',
  balanced: 'バランス',
  left: '左優位'
}
</script>

<template>
  <div
    class="absolute inset-x-1 top-1 z-30 space-y-2 rounded-lg bg-slate-950/90 p-2 text-white shadow-xl ring-1 ring-white/15 backdrop-blur-sm"
    role="dialog"
    :aria-label="t('冠動脈の走行')"
    data-testid="cath-explore-course-menu"
  >
    <div class="flex items-center gap-1.5">
      <p class="flex-1 text-xs font-bold">{{ t('冠動脈の走行') }}</p>
      <button
        type="button"
        class="rounded-md bg-white/10 p-1 text-white/90 hover:bg-white/20"
        :aria-label="t('閉じる')"
        data-testid="cath-explore-course-menu-close"
        @click="emit('close')"
      >
        <SvgIcon :path="mdiClose" :size="16" />
      </button>
    </div>
    <div class="flex items-center gap-1.5">
      <button
        type="button"
        class="flex flex-1 items-center justify-center gap-1 rounded-lg bg-teal-600 px-2 py-2 text-xs font-bold text-white hover:bg-teal-500"
        data-track="cath_explore_course"
        data-testid="cath-explore-new-course"
        @click="emit('next')"
      >
        <SvgIcon :path="mdiShuffleVariant" :size="16" />
        {{ t('走行を変える') }}
      </button>
      <button
        type="button"
        class="rounded-lg bg-white/10 p-2 text-white/90 hover:bg-white/20 disabled:opacity-30"
        :disabled="!canBack"
        :aria-label="t('前の走行に戻る')"
        :title="t('前の走行に戻る')"
        data-testid="cath-explore-back-course"
        @click="emit('back')"
      >
        <SvgIcon :path="mdiArrowULeftTop" :size="16" />
      </button>
    </div>
    <div class="grid grid-cols-4 gap-1" role="radiogroup" :aria-label="t('優位の型')">
      <button
        v-for="item in CHOICES"
        :key="item.value"
        type="button"
        role="radio"
        :aria-checked="choice === item.value"
        :class="[
          'rounded-md px-1 py-1.5 text-[11px] font-bold whitespace-nowrap transition',
          choice === item.value
            ? 'bg-teal-500 text-white'
            : 'bg-white/10 text-white/90 hover:bg-white/20'
        ]"
        :data-testid="`cath-explore-dominance-${item.value}`"
        @click="emit('dominance', item.value)"
      >
        {{ t(item.label) }}
      </button>
    </div>
    <p class="font-num text-[11px] text-white/70" data-testid="cath-explore-course">
      {{ t('走行 {seed}', { seed }) }} · {{ t(NAMES[dominance]) }}
    </p>
  </div>
</template>
