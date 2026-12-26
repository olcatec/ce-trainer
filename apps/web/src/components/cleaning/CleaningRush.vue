<script setup lang="ts">
import { mdiLightningBolt, mdiArrowRight } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import type { RushReport } from '@/sim/cleaning/rush'
defineProps<{
  report?: RushReport
  best: number
  active?: boolean
  queued?: boolean
  started: boolean
}>()
defineEmits<{ start: [] }>()
</script>
<template>
  <section class="rounded-2xl bg-linear-to-br from-ink-950 to-indigo-900 p-4 text-white">
    <h3 class="flex items-center gap-1.5 text-base font-bold">
      <SvgIcon :path="mdiLightningBolt" :size="21" class="text-amber-300" />{{
        t('60秒の返却ラッシュ')
      }}
    </h3>
    <p class="mt-2 font-bold text-sim-200">
      {{ t('正面の指定区画を拭こう。100%で次の機器へ。') }}
    </p>
    <p class="mt-1 text-xs leading-5">
      {{
        t(
          '最初のひと拭きでスタート。途中で時計は止まりません。1台100点、最後の1台は拭いた割合が得点になります。'
        )
      }}
    </p>
    <p class="text-xs leading-5 text-slate-200">
      {{ t('大判クロスで挑戦。60秒の終了時に、100%拭いた機器がピカピカ図鑑に登録されます。') }}
    </p>
    <div
      v-if="report || best"
      class="mt-3 flex flex-wrap justify-between gap-1 text-xs font-bold tabular-nums"
      data-testid="rush-report"
    >
      <span v-if="report">{{
        t('前回 {n}台・{points}点', { n: report.completed, points: report.points })
      }}</span>
      <span class="text-amber-300">{{ t('自己ベスト {n}点', { n: best }) }}</span>
    </div>
    <template v-if="!active && !queued">
      <p v-if="started" class="mt-2 text-xs text-sim-200">
        {{ t('いまの台はラッシュ後に続きから拭けます。') }}
      </p>
      <button
        class="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-300 p-3 font-bold text-amber-950 hover:bg-amber-200"
        data-testid="start-rush"
        @click="$emit('start')"
      >
        {{ t('返却ラッシュを開始') }}<SvgIcon :path="mdiArrowRight" :size="18" />
      </button>
    </template>
  </section>
</template>
