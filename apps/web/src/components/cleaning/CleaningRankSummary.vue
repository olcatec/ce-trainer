<script setup lang="ts">
import CleaningRankPlace from '@/components/cleaning/CleaningRankPlace.vue'
import { weeklyTitle } from '@/sim/cleaning/rankAwards'
import { computed, watch } from 'vue'
import { mdiSealVariant, mdiTrophyOutline, mdiChevronRight } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { PERIODS, type Period } from '@/sim/cleaning/useStandings'
import type { Ranking } from '@/sim/cleaning/useRanking'

const props = defineProps<{ ranking: Ranking; result?: boolean }>()
defineEmits<{ open: [period: Period] }>()
const { name, status, standings } = props.ranking
const { states, load } = standings
const title = computed(() =>
  states.weekly.phase === 'ready' ? weeklyTitle(states.weekly.board) : undefined
)
watch(
  [status, name],
  () => {
    if (props.result && name.value && status.value === 'accepted')
      for (const key of PERIODS) void load(key)
  },
  { immediate: true }
)
</script>
<template>
  <section class="mt-3 text-sm" data-testid="rank-summary">
    <div
      v-if="result && name && status === 'accepted'"
      class="rounded-2xl bg-indigo-50 p-3 text-indigo-950"
    >
      <p role="status" class="mb-2 flex items-center gap-1.5 text-xs font-bold text-indigo-800">
        <SvgIcon :path="mdiTrophyOutline" :size="18" />{{ t('検証済み・順位はベスト得点で集計') }}
      </p>
      <div class="grid grid-cols-2 gap-2">
        <button
          v-for="key in PERIODS"
          :key="key"
          :data-testid="'rank-' + key"
          class="flex flex-col items-start rounded-xl border border-indigo-100 bg-white px-2.5 py-2 text-left tabular-nums hover:border-indigo-400"
          @click="$emit('open', key)"
        >
          <span class="flex w-full items-center justify-between text-xs font-bold"
            >{{ t(key === 'weekly' ? '週間ベスト' : '歴代ベスト')
            }}<SvgIcon :path="mdiChevronRight" :size="16"
          /></span>
          <template v-if="states[key].phase === 'ready'">
            <CleaningRankPlace
              :board="states[key].board"
              :period="key"
              :celebrate="standings.celebrate"
            />
          </template>
          <span v-else class="block py-2 text-xs">{{
            t(states[key].phase === 'error' ? '順位を再確認' : '順位を集計中…')
          }}</span>
        </button>
      </div>
      <p
        v-if="title"
        class="mt-2 flex flex-wrap items-center justify-center gap-x-1.5 text-xs font-bold text-indigo-800"
      >
        <SvgIcon :path="mdiSealVariant" :size="18" />{{ t('今週の称号')
        }}<span class="text-sm text-indigo-950">{{ t(title.label) }}</span>
      </p>
    </div>
    <template v-else>
      <p
        v-if="result && name && status === 'sending'"
        role="status"
        class="rounded-xl bg-indigo-50 p-3 text-center font-bold text-indigo-900"
      >
        {{ t('ランキングの得点を検証中…') }}
      </p>
      <template v-else>
        <p
          v-if="result && name && status === 'missed'"
          role="status"
          class="mb-2 text-xs text-amber-900"
        >
          {{ t('今回はランキング対象外です') }}
        </p>
        <button
          class="flex min-h-12 w-full items-center gap-2 rounded-xl border border-indigo-200 bg-white px-3 text-left font-bold text-indigo-900 hover:bg-indigo-50"
          @click="$emit('open', 'weekly')"
        >
          <SvgIcon :path="mdiTrophyOutline" :size="21" class="text-indigo-700" />
          <span class="grow">{{ t('週間・歴代ランキングを見る') }}</span><SvgIcon
            :path="mdiChevronRight"
            :size="18"
          />
        </button>
      </template>
    </template>
  </section>
</template>
