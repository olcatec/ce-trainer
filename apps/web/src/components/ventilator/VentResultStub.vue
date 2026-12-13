<script setup lang="ts">
/**
 * 結果の画面(仮)。終えた後なので診断を出してよい。採点・解説・記録は手順 6 で作る。いまは生の指標を出すだけ
 */
import { useT } from '@/i18n'
import type { VentScenarioDoc } from '@/sim/ventilator/scenarioDoc'
import type { Metrics } from '@/sim/ventilator/types'

defineProps<{ doc: VentScenarioDoc; metrics: Metrics; random: boolean }>()
const emit = defineEmits<{ retry: []; next: [] }>()
const t = useT()
</script>

<template>
  <section class="rounded-2xl border border-slate-200 p-6" data-testid="vent-result">
    <p class="text-sm text-slate-500">
      {{ doc.kind === 'drill' ? t('基礎の課題') : t('症例') }}・{{ doc.id }}
    </p>
    <h2 class="mt-1 text-lg font-bold">{{ doc.diagnosis }}</h2>
    <p class="mt-3 text-sm text-slate-600">
      {{ t('採点と解説は手順 6 で作ります。いまはコアの指標をそのまま出しています。') }}
    </p>
    <pre
      class="mt-3 max-h-96 overflow-auto rounded-lg bg-slate-50 p-3 text-xs leading-snug"
      data-testid="vent-metrics"
      >{{ JSON.stringify(metrics, null, 2) }}</pre>
    <div class="mt-4 flex justify-end gap-2">
      <button
        type="button"
        class="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
        data-testid="vent-retry"
        @click="emit('retry')"
      >
        {{ t('もう一度') }}
      </button>
      <button
        v-if="random"
        type="button"
        class="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800"
        data-testid="vent-next"
        @click="emit('next')"
      >
        {{ t('次の症例') }}
      </button>
    </div>
  </section>
</template>
