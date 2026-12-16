<script setup lang="ts">
/**
 * 結果の画面の波形の比較: 始めたとき・終えたとき(このプレイの実際の波形)と、模範の操作の後(同じコアで模範の操作を流した波形)。
 * 3 枚は同じ目盛りで描く
 */
import { computed } from 'vue'
import { useT, type MessageKey } from '@/i18n'
import { clock } from '@/sim/ventilator/screen/format'
import type { WaveSnapshot } from '@/sim/ventilator/waveCapture'
import { type ResultWaves, sharedScales } from './resultWaves'
import VentWaveFigure from './VentWaveFigure.vue'

const props = defineProps<{ waves: ResultWaves }>()
const t = useT()

interface Panel {
  id: 'start' | 'end' | 'model'
  title: MessageKey
  note: MessageKey
  tone: string
  snapshot: WaveSnapshot | null
  loading: boolean
}

const panels = computed<Panel[]>(() => {
  const { start, end, model } = props.waves
  const list: Panel[] = []
  if (start)
    list.push({
      id: 'start',
      title: '始めたとき',
      note: 'あなたが操作する前の波形です。',
      tone: 'bg-slate-100 text-slate-700',
      snapshot: start,
      loading: false
    })
  if (end)
    list.push({
      id: 'end',
      title: 'あなたが終えたとき',
      note: '終えた時点の直前の波形です。',
      tone: 'bg-teal-50 text-teal-800',
      snapshot: end,
      loading: false
    })
  if (model !== 'none')
    list.push({
      id: 'model',
      title: '模範の操作の後',
      note: '模範の操作を同じ患者で行い、落ち着いたときの波形です。',
      tone: 'bg-amber-50 text-amber-800',
      snapshot: model === 'loading' ? null : model,
      loading: model === 'loading'
    })
  return list
})

const scales = computed(() =>
  sharedScales(panels.value.flatMap(panel => (panel.snapshot ? [panel.snapshot] : [])))
)
</script>

<template>
  <section v-if="panels.length" class="space-y-3" data-testid="vent-result-waves">
    <div>
      <h3 class="text-sm font-bold text-slate-700">{{ t('波形で見る') }}</h3>
      <p class="mt-0.5 text-xs text-slate-500">
        {{ t('どれも 10 秒ぶんで、同じ目盛りで描いています。') }}
      </p>
    </div>
    <figure v-for="panel in panels" :key="panel.id" :data-testid="`vent-result-wave-${panel.id}`">
      <figcaption class="mb-1 flex flex-wrap items-baseline gap-2">
        <span class="rounded-full px-2 py-0.5 text-xs font-bold" :class="panel.tone">{{
          t(panel.title)
        }}</span>
        <span v-if="panel.snapshot && panel.id !== 'model'" class="font-num text-xs text-slate-500"
          >{{ clock(panel.snapshot.atMs) }}
        </span>
        <span class="text-xs text-slate-500">{{ t(panel.note) }}</span>
      </figcaption>
      <VentWaveFigure v-if="panel.snapshot" :snapshot="panel.snapshot" :scales="scales" />
      <div
        v-else-if="panel.loading"
        class="flex h-40 items-center justify-center rounded-lg bg-[#0a1120] text-xs text-slate-400"
      >
        <span class="animate-pulse">{{ t('模範の操作を流しています…') }}</span>
      </div>
    </figure>
  </section>
</template>
