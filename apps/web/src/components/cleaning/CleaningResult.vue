<script setup lang="ts">
import CleaningRankSummary from '@/components/cleaning/CleaningRankSummary.vue'
import type { Period } from '@/sim/cleaning/useStandings'
import CleaningRanking from '@/components/cleaning/CleaningRanking.vue'
import type { Ranking } from '@/sim/cleaning/useRanking'
import { computed } from 'vue'
import CleaningSummary from '@/components/cleaning/CleaningSummary.vue'
import CleaningResultHero from '@/components/cleaning/CleaningResultHero.vue'
import { mdiChevronDown, mdiBookOpenPageVariant } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import CleaningRecords from '@/components/cleaning/CleaningRecords.vue'
import CleaningTipSource from '@/components/cleaning/CleaningTipSource.vue'
import type { Result } from '@/sim/cleaning/results'
import type { Recap } from '@/sim/cleaning/recaps'
import type { RushReport } from '@/sim/cleaning/rush'
import type { rushAwards } from '@/sim/cleaning/rushCollection'
import { categoryOf, progressOf } from '@/sim/cleaning/categories'
import { shelf, type Collection } from '@/sim/cleaning/collection'
import { DEVICES, NAMES, unitName } from '@/sim/cleaning/devices'
import { coverage } from '@/sim/cleaning/gamification'
import { t } from '@/i18n'
const props = defineProps<{
  ranking?: Ranking
  report?: RushReport
  book: Collection
  awards?: ReturnType<typeof rushAwards>
  best: number
  history: Result[]
  count: number
  partial?: number
  account: boolean
  saving: boolean
  failed: boolean
  normalRecords: Recap[]
  rushRecords: Recap[]
}>()
defineEmits<{ standings: [period: Period]; confirm: []; collection: [] }>()
const rows = computed(() =>
  props.report?.rows.filter((row, i) => i < props.report!.completed || row.remaining < row.total)
)
const closest = computed(
  () =>
    props.awards?.added
      .map(id => progressOf(props.book, categoryOf(id)))
      .filter(group => !group.complete)
      .sort((a, b) => a.missing.length - b.missing.length)[0]
)
const records = computed(() => ({
  account: props.account,
  saving: props.saving,
  failed: props.failed,
  normalRecords: props.normalRecords,
  rushRecords: props.rushRecords,
  rush: !!props.report,
  hasResult: !!props.report || !!props.history.length
}))
const stats = computed(() => {
  const r = props.report
  return r
    ? [
        { label: t('100%達成'), value: t('{n}台', { n: r.completed }) },
        ...(coverage(r.rows.at(-1)!)
          ? [{ label: t('最後の1台'), value: (coverage(r.rows.at(-1)!) / 10).toFixed(1) + '%' }]
          : []),
        { label: t('自己ベスト'), value: t('{n}点', { n: Math.max(props.best, r.best) }) }
      ]
    : []
})
function _showTip(event: Event) {
  const row = event.currentTarget
  if (row instanceof HTMLDetailsElement && row.open) row.scrollIntoView({ block: 'nearest' })
}
</script>
<template>
  <template v-if="report">
    <CleaningResultHero
      rush
      :points="report.points"
      :stats="stats"
      :title="t('60秒チャレンジ完了！')"
    />
    <CleaningRankSummary
      v-if="ranking"
      :ranking="ranking"
      result
      @open="$emit('standings', $event)"
    />
    <CleaningRanking v-if="ranking && !ranking.name.value" :ranking="ranking" />
    <button
      @click="$emit('collection')"
      v-if="awards?.added.length"
      data-testid="rush-collection"
      class="mt-3 w-full rounded-xl border border-sim-200 bg-sim-50 px-3 py-3 text-left text-sm text-sim-950 hover:bg-sim-100"
    >
      <p class="flex items-center gap-1 font-bold text-sim-800">
        <SvgIcon :path="mdiBookOpenPageVariant" :size="17" />
        {{ t('ピカピカ図鑑に{n}機種を新規登録！', { n: awards.added.length }) }}
      </p>
      <p class="mt-1 line-clamp-2 text-xs">{{ awards.added.map(id => t(NAMES[id])).join('、') }}</p>
      <p v-for="name in awards.medals" :key="name" class="mt-1 font-bold text-amber-900">
        {{ t('「{name}」コンプリート！ メダル獲得', { name: t(name) }) }}
      </p>
      <p v-if="closest && !awards.medals.length" class="mt-1 text-xs">
        {{ t('「{name}」あと{n}機種', { name: t(closest.name), n: closest.missing.length }) }}
      </p>
      <span
        class="mt-2 flex justify-between border-t border-sim-200 pt-2 text-xs font-bold text-sim-900"
        ><span>{{ t('登録済み') }} {{ shelf(book).length }} / {{ DEVICES.length }}</span
        ><span class="underline">{{ t('獲得した機器を見る') }}</span></span
      >
    </button>
    <CleaningRecords v-bind="records" />
    <ol class="divide-y divide-slate-200 text-xs sm:text-sm">
      <li v-for="(item, i) in rows" :key="i" class="tabular-nums">
        <component :is="item.tip ? 'details' : 'div'" class="group" @toggle="_showTip">
          <component
            :is="item.tip ? 'summary' : 'div'"
            class="flex items-center gap-2 py-3"
            :class="item.tip && 'cursor-pointer'"
          >
            <span class="text-slate-500">{{ i + 1 }}.</span>
            <b class="flex-1">{{ t(unitName(item.device, item.unit)) }}</b>
            <span class="font-bold text-sim-800">{{ (coverage(item) / 10).toFixed(1) }}%</span>
            <span>{{ (item.elapsedMs / 1000).toFixed(1) }}{{ t('秒') }}</span>
            <span v-if="item.tip" class="flex items-center text-xs text-sim-800">
              {{ t('Tips')
              }}<SvgIcon :path="mdiChevronDown" :size="16" class="group-open:rotate-180" />
            </span>
          </component>
          <div v-if="item.tip" class="mb-2 rounded-xl bg-sim-50 px-3 py-2">
            <CleaningTipSource :tip="item.tip" />
          </div>
        </component>
      </li>
    </ol>
  </template>
  <CleaningSummary v-else :history="history" :finished="count">
    <div
      v-if="partial !== undefined"
      class="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950"
    >
      <b>{{ t('清拭中の台は未確定です') }} · {{ (partial / 10).toFixed(1) }}%</b>
      <button
        class="rounded-lg bg-amber-200 px-3 py-2 font-bold hover:bg-amber-300"
        @click="$emit('confirm')"
      >
        {{ t('この台も記録する') }}
      </button>
    </div>
    <CleaningRecords v-bind="records" />
  </CleaningSummary>
</template>
