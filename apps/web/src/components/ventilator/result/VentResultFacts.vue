<script setup lang="ts">
/**
 * 終えたときの主な指標(PaCO2・pH・SpO2 は落ち着いた先読みの値)と、終えた後の胸部の状態(chest_view)。
 * 胸部はレントゲンの画像(プレイの画面を閉じる前に描いたもの。描けなかったときは無い)と、文の要約の両方を出す
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import type { ChestView } from '@/sim/ventilator/questionTypes'
import { chestLines, metricRows } from '@/sim/ventilator/resultFormat'
import type { Metrics } from '@/sim/ventilator/types'
import VentXrayCredit from '../VentXrayCredit.vue'

const props = defineProps<{ metrics: Metrics; chest: ChestView | null; image: string | null }>()
const t = useT()

const rows = computed(() => metricRows(props.metrics, t))
const lines = computed(() => (props.chest ? chestLines(props.chest, t) : []))
</script>

<template>
  <div class="grid gap-4 sm:grid-cols-2">
    <section data-testid="vent-result-metrics">
      <h3 class="text-sm font-bold text-slate-700">{{ t('終えたときの値') }}</h3>
      <p class="mt-0.5 text-xs text-slate-500">
        {{ t('PaCO2・pH・SpO2 は、同じ設定のまま落ち着いたときの値です。') }}
      </p>
      <dl class="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
        <div v-for="row in rows" :key="row.label" class="flex justify-between gap-3 px-3 py-1.5">
          <dt class="text-slate-600">{{ row.label }}</dt>
          <dd class="font-num font-medium tabular-nums">{{ row.value }}</dd>
        </div>
      </dl>
    </section>
    <section data-testid="vent-result-chest">
      <h3 class="text-sm font-bold text-slate-700">{{ t('終えたときの胸部の状態') }}</h3>
      <p class="mt-0.5 text-xs text-slate-500">
        {{ t('撮らなくても分かる、終えた時点の肺とチューブの状態です。') }}
      </p>
      <figure v-if="image" class="mt-2" data-testid="vent-result-xray">
        <img
          :src="image"
          :alt="t('終えたときの胸部のレントゲン(正面・臥位)')"
          class="aspect-square w-full max-w-sm rounded-lg bg-black"
        />
        <figcaption class="mt-0.5 text-xs text-slate-500">
          {{ t('終えたときの胸部のレントゲン(正面・臥位)') }}
        </figcaption>
      </figure>
      <ul
        v-if="lines.length"
        class="mt-2 list-disc space-y-1 rounded-xl border border-slate-200 py-2 pr-3 pl-7 text-sm"
      >
        <li v-for="line in lines" :key="line">{{ line }}</li>
      </ul>
      <p v-else class="mt-2 text-sm text-slate-500">{{ t('胸部の状態を読めませんでした。') }}</p>
      <VentXrayCredit v-if="image" class="mt-2" />
    </section>
  </div>
</template>
