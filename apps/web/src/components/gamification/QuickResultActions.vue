<script setup lang="ts">
/** 次の問題の条件と開始をひとまとめにし、別ページへの移動はその下に分ける。 */
import { mdiArrowRight, mdiRefresh } from '@mdi/js'
import { computed } from 'vue'
import ExploreQuickLink from '@/components/ui/ExploreQuickLink.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { DIFFICULTIES, RANGE_LABEL, type Difficulty } from '@/gamification/difficulty'
import { useT } from '@/i18n'
import DifficultyBadge from './DifficultyBadge.vue'
import { DIFFICULTY_THEME } from './difficultyTheme'

const props = defineProps<{
  sim: 'cath' | 'pacemaker'
  range: Difficulty
  difficulty: Difficulty
}>()
const emit = defineEmits<{ change: [range: Difficulty]; next: []; retry: [] }>()
const t = useT()
const nextRange = computed({
  get: () => props.range,
  set: (level: Difficulty) => emit('change', level)
})
</script>

<template>
  <div class="mx-auto max-w-2xl px-4 pt-5 pb-3 sm:px-6">
    <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
      <span class="inline-flex items-center gap-2" data-testid="random-difficulty">
        {{ t('この症例') }}
        <DifficultyBadge :difficulty="difficulty" />
      </span>
      <label class="flex items-center gap-2">
        {{ t('次の出題範囲') }}
        <select
          v-model="nextRange"
          class="min-h-10 rounded-lg px-2 text-sm font-bold ring-1 ring-inset focus-visible:outline-sim-600"
          :class="DIFFICULTY_THEME[nextRange].badge"
          data-testid="quick-range"
        >
          <option
            v-for="level in DIFFICULTIES"
            :key="level"
            :value="level"
            class="bg-white text-slate-900"
          >
            {{ t(RANGE_LABEL[level]) }}
          </option>
        </select>
      </label>
    </div>
    <div class="mt-3 flex gap-3">
      <button
        v-if="sim === 'cath'"
        type="button"
        class="inline-flex min-h-12 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"
        data-testid="cath-retry"
        @click="emit('retry')"
      >
        <SvgIcon :path="mdiRefresh" :size="18" />
        {{ t('もう一度') }}
      </button>
      <button
        type="button"
        class="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-sim-700 px-3 font-bold text-white hover:bg-sim-800 focus-visible:outline-offset-2"
        :data-testid="sim === 'cath' ? 'cath-next' : 'pmq-next'"
        @click="emit('next')"
      >
        {{ t('次の問題') }}
        <SvgIcon :path="mdiArrowRight" :size="20" />
      </button>
    </div>
    <div
      class="mt-3 flex flex-wrap items-center justify-center gap-x-6 border-t border-slate-100 pt-2"
    >
      <ExploreQuickLink :sim="sim" placement="result" />
      <a
        :href="sim === 'cath' ? '/cath-quick/' : '/pacemaker/'"
        class="inline-flex min-h-10 items-center text-xs font-medium text-slate-600 underline-offset-4 hover:underline"
      >
        {{ sim === 'cath' ? t('クイック判定のトップへ') : t('ペースメーカのトップへ') }}
      </a>
    </div>
  </div>
</template>
