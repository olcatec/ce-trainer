<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useT } from '@/i18n'
import type { LungHistory } from '@/sim/ventilator/explore/lungHistory'
import { drawWaves, waveAxes } from '@/sim/ventilator/explore/wavePlot'
import { clock, cmH2O, litersPerMin } from '@/sim/ventilator/screen/format'
import LungFigure from './LungFigure.vue'

const props = defineProps<{ history: LungHistory; label: string }>()
const paused = defineModel<boolean>('paused', { required: true })
const t = useT()
const canvas = ref<HTMLCanvasElement>()
const seconds = ref(12)
const offset = ref(0)
let observer: ResizeObserver | undefined
const wave = computed(() => props.history.window(seconds.value))
const measure = computed(() => props.history.view.last_breath)
const cursor = computed(() => wave.value.lungMl.length - 1 + offset.value)
const flow = computed(() => wave.value.samples[cursor.value * wave.value.stride + 1] ?? 0)
const volume = computed(() => wave.value.lungMl[cursor.value] ?? 0)
const since = computed(() => ((offset.value * props.history.intervalMs) / 1000).toFixed(2))
const elapsed = computed(() => props.history.tick - props.history.startTick)
const marker = computed(
  () => wave.value.changeAgeMs !== null && wave.value.changeAgeMs <= wave.value.durationMs
)

function paint(): void {
  if (canvas.value) drawWaves(canvas.value, wave.value, cursor.value, waveAxes(wave.value))
}

watch([paused, seconds, () => props.history], () => {
  offset.value = 0
})
watch([wave, cursor], paint, { flush: 'post' })
onMounted(() => {
  observer = new ResizeObserver(paint)
  if (canvas.value) observer.observe(canvas.value)
  paint()
})
onUnmounted(() => observer?.disconnect())
</script>

<template>
  <section
    class="grid min-w-0 gap-2 rounded-2xl bg-[#0a1120] p-3 text-white sm:p-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)] lg:gap-x-6"
    data-testid="lung-observation"
  >
    <div
      class="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:flex-col lg:justify-center lg:border-l lg:border-slate-700 lg:pl-4"
    >
      <div class="flex items-center justify-between gap-1">
        <h2 class="text-sm font-bold sm:text-lg" data-testid="lung-displayed">{{ label }}</h2>
        <span
          class="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-slate-800 px-2.5 py-1 text-xs tabular-nums"
          :class="paused ? 'text-slate-200' : 'text-teal-200'"
          data-testid="lung-status"
        >
          <span class="size-2 rounded-full" :class="paused ? 'bg-slate-400' : 'bg-teal-300'" />
          {{ paused ? t('一時停止中') : t('リアルタイム') }}
          <span data-testid="lung-elapsed">{{ clock(elapsed) }}</span>
        </span>
      </div>
      <div class="mt-2 grid grid-cols-[39%_1fr] items-center gap-3">
        <div class="h-28 sm:h-40"><LungFigure :volume-ml="volume" :flow-lpm="flow" /></div>
        <div class="text-xs tabular-nums sm:text-sm">
          <div
            class="mb-1 text-xs font-bold"
            :class="history.updating ? 'text-orange-300' : 'text-slate-400'"
            data-testid="lung-measure-status"
            :title="
              history.updating
                ? t('設定の変更後に始まった呼吸が終わると、測定値に反映されます。')
                : undefined
            "
          >
            {{ history.updating ? t('設定反映中') : t('直近の呼吸') }}
          </div>
          <div class="text-slate-300">{{ t('呼気一回換気量') }} (VTe)</div>
          <div class="mb-1 font-bold text-violet-300">
            <span class="text-3xl sm:text-4xl" data-testid="lung-vte">{{
              measure?.vte_ml ?? '--'
            }}</span>
            mL
          </div>
          <p class="flex justify-between gap-1">
            <span>{{ t('吸気一回換気量') }}</span><span
              ><b class="text-violet-300" data-testid="lung-vti">{{ measure?.vti_ml ?? '--' }}</b>
              mL</span
            >
          </p>
          <p class="mt-1 flex justify-between gap-1">
            <span>{{ t('ピーク圧') }}</span><span
              ><b class="text-yellow-300" data-testid="lung-peak">{{ cmH2O(measure?.peak_ccm) }}</b>
              cmH₂O</span
            >
          </p>
          <p
            class="mt-1 flex justify-between gap-1"
            :title="
              t('分時換気量は直近の複数呼吸から計算します。変更直後は前の設定での呼吸も含みます。')
            "
          >
            <span>{{ t('分時換気量') }}</span><span
              ><b class="text-violet-300" data-testid="lung-mve">{{
                litersPerMin(history.view.trend?.minute_volume_mlpm)
              }}</b>
              L/min</span
            >
          </p>
        </div>
      </div>
      <p class="mt-1 text-center text-[11px] text-slate-300 sm:text-xs">
        <span v-if="!offset" class="mr-1 font-bold text-teal-200" data-testid="lung-phase">{{
          history.view.phase === 'insp' ? t('吸気') : t('呼気')
        }}</span>
        <span v-else class="mr-1 font-bold text-teal-200">{{ since }} s</span>
        {{ t('肺容積の変化（弛緩位から）') }}
        <b
          class="ml-1 inline-block min-w-16 text-right text-teal-200 tabular-nums"
          data-testid="lung-volume"
          >{{ Math.round(volume) }} mL</b
        >
      </p>
      <p v-if="history.limited" class="mt-1 text-center text-xs text-amber-300">
        {{ t('圧上限で吸気を終了') }}
      </p>
      <p v-if="history.view.backup" class="mt-1 text-center text-xs text-amber-300">
        {{ t('自発呼吸がないためバックアップ換気中です。') }}
      </p>
    </div>
    <div class="min-w-0 lg:col-start-1 lg:row-start-1">
      <canvas
        ref="canvas"
        class="block h-40 w-full sm:h-56"
        data-testid="lung-waves"
        role="img"
        :aria-label="t('気道内圧・流量・換気量の連続波形')"
      />
    </div>
    <div class="flex min-w-0 flex-wrap items-center gap-2 lg:col-start-1 lg:row-start-2">
      <button
        type="button"
        data-testid="lung-play"
        class="min-h-10 min-w-20 rounded-lg bg-teal-200 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-teal-100"
        @click="paused = !paused"
      >
        {{ paused ? t('再開') : t('一時停止') }}
      </button>
      <div
        class="flex items-center rounded-lg bg-slate-800 p-0.5"
        role="group"
        :aria-label="t('波形の表示時間')"
      >
        <button
          v-for="duration in [12, 24]"
          :key="duration"
          type="button"
          :aria-pressed="seconds === duration"
          :data-testid="`lung-window-${duration}`"
          class="min-h-9 rounded-md px-2 text-xs font-bold sm:px-3"
          :class="seconds === duration ? 'bg-slate-600 text-white' : 'text-slate-300'"
          @click="seconds = duration"
        >
          {{ duration }} s
        </button>
      </div>
      <span
        v-if="marker"
        class="ml-auto flex items-center gap-1 text-xs text-orange-300"
        data-testid="lung-marker"
      >
        <span class="w-3 border-t-2 border-dashed border-orange-400" />{{ t('設定変更') }}
      </span>
      <div v-if="paused" class="flex w-full items-center gap-2">
        <input
          v-model.number="offset"
          type="range"
          data-testid="lung-time"
          :min="1 - wave.lungMl.length"
          max="0"
          step="1"
          :aria-label="t('停止位置からの時間')"
          :aria-valuetext="`${since} s`"
          class="h-8 min-w-0 flex-1 accent-teal-300"
        />
        <span class="w-16 text-right text-sm text-teal-100 tabular-nums">{{ since }} s</span>
      </div>
    </div>
  </section>
</template>
