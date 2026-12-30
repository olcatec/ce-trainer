<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import CleaningPodium from '@/components/cleaning/CleaningPodium.vue'
import CleaningWeeklyTitle from '@/components/cleaning/CleaningWeeklyTitle.vue'
import { mdiRefresh } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import CleaningRanking from '@/components/cleaning/CleaningRanking.vue'
import type { Ranking } from '@/sim/cleaning/useRanking'
import { PERIODS, weekRange, type Period } from '@/sim/cleaning/useStandings'
import { t } from '@/i18n'

const props = defineProps<{ standings: Ranking['standings']; ranking?: Ranking; initial: Period }>()
const { states, load } = props.standings
const name = computed(() => props.ranking?.name.value)
const period = ref(props.initial)
const state = computed(() => states[period.value])
const board = computed(() => (state.value.phase === 'ready' ? state.value.board : null))
const rest = computed(() => board.value?.rows.filter(row => row.rank > 3) ?? [])
const goal = computed(() => {
  const b = board.value
  if (!b?.mine || b.mine.rank <= 10) return 0
  return b.rows[9]!.points - b.mine.points
})
watch(
  [period, () => state.value.phase],
  ([key, phase], prev) => {
    if (phase === 'idle' || prev?.[0] !== key) void load(key)
  },
  { immediate: true }
)
</script>
<template>
  <section data-testid="rank-board" class="space-y-3 text-sm text-slate-800">
    <div class="flex items-center gap-2">
      <div
        class="grid grow grid-cols-2 rounded-xl bg-slate-100 p-1"
        role="group"
        :aria-label="t('ランキングの期間')"
      >
        <button
          v-for="key in PERIODS"
          :key="key"
          class="min-h-10 rounded-lg font-bold"
          :aria-pressed="period === key"
          :class="
            period === key
              ? 'bg-white text-indigo-800 shadow-sm'
              : 'text-slate-600 hover:bg-white/60'
          "
          @click="period = key"
        >
          {{ t(key === 'weekly' ? '週間' : '歴代') }}
        </button>
      </div>
      <button
        :aria-label="t('ランキングを更新')"
        class="grid size-11 shrink-0 place-items-center rounded-xl bg-slate-100 hover:bg-indigo-100 disabled:opacity-50"
        :disabled="state.phase === 'loading'"
        @click="load(period, true)"
      >
        <SvgIcon :path="mdiRefresh" :size="21" />
      </button>
    </div>
    <div
      v-if="state.phase === 'error'"
      role="alert"
      class="rounded-2xl bg-amber-50 p-5 text-center text-amber-950"
    >
      <p>{{ t('順位を取得できませんでした。通信環境を確認してください。') }}</p>
      <button
        class="mt-2 min-h-11 rounded-xl bg-white px-4 font-bold shadow-sm"
        @click="load(period, true)"
      >
        {{ t('再読み込み') }}
      </button>
    </div>
    <template v-else-if="board">
      <div
        class="flex flex-wrap items-center justify-between gap-1 text-xs font-medium text-slate-600"
      >
        <span>{{
          board.week
            ? t('{range}（月曜0時更新・日本時間）', { range: weekRange(board.week) })
            : t('歴代の最高得点')
        }}</span>
        <span>{{ t('参加者 {n}人', { n: board.total }) }}</span>
      </div>
      <div
        v-if="board.mine"
        class="rounded-2xl bg-linear-to-br from-ink-950 to-indigo-900 px-4 py-3 text-white"
        data-testid="my-rank"
      >
        <p class="text-xs font-bold text-indigo-100">{{ t('あなたの順位') }}</p>
        <div
          class="mt-1 flex flex-wrap items-baseline justify-between gap-2 font-bold tabular-nums"
        >
          <div>
            <strong class="text-3xl text-amber-300">{{
              t('{n}位', { n: board.mine.rank })
            }}</strong>
            <span class="ml-1 text-xs text-indigo-100">{{ t('/ {n}人', { n: board.total }) }}</span>
          </div>
          <span class="text-xl">{{ t('{n}点', { n: board.mine.points }) }}</span>
        </div>
        <p v-if="goal > 0" class="mt-1 text-xs text-amber-200">
          {{ t('10位以内まであと{n}点', { n: goal }) }}
        </p>
        <CleaningWeeklyTitle v-if="board.week" :board="board" />
      </div>
      <p
        v-else-if="ranking"
        class="rounded-xl bg-indigo-50 px-3 py-3 text-xs font-bold leading-5 text-indigo-950"
      >
        {{
          t(
            name
              ? 'この期間の記録はありません。返却ラッシュに挑戦しよう！'
              : '参加すると、次の返却ラッシュから順位がつきます。'
          )
        }}
      </p>
      <CleaningRanking v-if="ranking && !name" :ranking="ranking" />
      <CleaningPodium v-if="board.rows.length" :rows="board.rows" />
      <table v-if="rest.length" class="w-full text-left tabular-nums" data-testid="rank-table">
        <caption class="sr-only">
          {{
            t('返却ラッシュの上位10人')
          }}
        </caption>
        <thead class="text-xs text-slate-500">
          <tr>
            <th class="w-14 px-2 pb-2">{{ t('順位') }}</th>
            <th class="pb-2">{{ t('ニックネーム') }}</th>
            <th class="pr-2 pb-2 text-right">{{ t('得点') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr
            v-for="(row, i) in rest"
            :key="i"
            :class="row.me ? 'bg-indigo-50 font-bold text-indigo-900' : ''"
          >
            <td class="px-2 py-3 font-bold">
              {{ row.rank }}
            </td>
            <td class="break-all py-2">
              {{ row.nickname
              }}<span
                v-if="row.me"
                class="ml-1 inline-block rounded-full bg-indigo-700 px-1.5 py-0.5 text-[10px] text-white"
                >{{ t('あなた') }}</span
              >
            </td>
            <td class="pr-2 text-right font-bold whitespace-nowrap">
              {{ t('{n}点', { n: row.points }) }}
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="!board.rows.length" class="py-5 text-center text-slate-600">
        {{ t('まだランキングに記録がありません。') }}
      </p>
      <p class="text-xs leading-5 text-slate-500">
        {{ t('検証済みの自己ベストで集計。上位10人を表示し、同点は同じ順位です。') }}
      </p>
    </template>
    <p v-else role="status" class="py-8 text-center">{{ t('順位を集計中…') }}</p>
    <CleaningRanking v-if="ranking && (name || !board)" :ranking="ranking" />
  </section>
</template>
