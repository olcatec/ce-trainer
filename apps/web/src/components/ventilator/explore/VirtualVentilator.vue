<script setup lang="ts">
import { computed, ref } from 'vue'
import { useT } from '@/i18n'
import { EXPLORE_PAW_HIGH_CCM } from '@/sim/ventilator/explore/breath'
import { isEdited } from '@/sim/ventilator/explore/presets'
import { displayUnit, fieldLabel, formatField, optionLabel } from '@/sim/ventilator/screen/fields'
import { cmH2O } from '@/sim/ventilator/screen/format'
import LungPanel from './LungPanel.vue'
import BreathView from './BreathView.vue'
import VentSettingsPanel from './VentSettingsPanel.vue'
import { useLungSimulation } from './useLungSimulation'

const t = useT()
const { selection, panel, confirmedFields, history, paused, busy, failed, applying, start, reset } =
  useLungSimulation()
const showLung = ref(false)
const label = computed(
  () => t(selection.value.preset.label) + (isEdited(selection.value) ? t('（調整後）') : '')
)
const summary = computed(() => {
  const current = history.value
  if (!current) return []
  return confirmedFields.value.flatMap(spec => {
    const value = current.settings[spec.field]
    if (
      ![
        'pinsp_ccm',
        'vt_ml',
        'rate_bpm',
        'ti_ms',
        'peep_ccm',
        'ps_ccm',
        'aprv_high_ccm',
        'aprv_low_ccm',
        'aprv_high_ms',
        'aprv_low_ms'
      ].includes(spec.field) ||
      typeof value !== 'number'
    )
      return []
    return [
      fieldLabel(spec.field, t) + ' ' + formatField(spec, value, t) + ' ' + displayUnit(spec).unit
    ]
  })
})
</script>

<template>
  <div
    v-if="history"
    class="mb-2 flex items-center gap-2 text-xs text-slate-700 sm:text-sm"
    data-testid="vent-settings-summary"
  >
    <strong class="shrink-0 rounded-lg bg-sim-800 px-3 py-2 text-sm text-white">{{
      optionLabel('mode', history.settings.mode, t)
    }}</strong>
    <div class="flex flex-wrap gap-x-3 gap-y-0.5 font-semibold">
      <span v-for="entry in summary" :key="entry">{{ entry }}</span>
      <span data-testid="lung-pressure-limit">
        {{ t('気道内圧 上限') }} {{ cmH2O(EXPLORE_PAW_HIGH_CCM) }} cmH₂O
      </span>
    </div>
  </div>
  <div class="relative" :aria-busy="busy">
    <BreathView v-if="history" :history="history" v-model:paused="paused" :label="label" />
    <div v-else class="min-h-72 rounded-2xl bg-slate-950" />
    <div
      v-if="busy || failed"
      class="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-2xl bg-slate-950/85 text-sm font-bold text-white"
      role="status"
    >
      <template v-if="failed">
        {{ t('波形を計算できませんでした。') }}
        <button type="button" class="rounded-lg bg-white px-3 py-2 text-slate-900" @click="start">
          {{ t('再試行') }}
        </button>
      </template>
      <template v-else>{{ t('波形を計算中…') }}</template>
    </div>
  </div>
  <p v-if="history" class="mt-2 text-xs text-slate-600">
    {{ t('波形の右端が現在です。一時停止すると、スライダーで肺の動きを見返せます。') }}
  </p>
  <div
    v-if="panel && history"
    class="mt-3 grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,1.65fr)_minmax(360px,1fr)] lg:gap-5"
  >
    <div class="flex rounded-xl bg-slate-100 p-1 text-sm font-bold lg:hidden">
      <button
        v-for="lung in [false, true]"
        :key="String(lung)"
        type="button"
        :aria-pressed="showLung === lung"
        :data-testid="lung ? 'tab-lung' : 'tab-vent'"
        class="min-h-11 flex-1 rounded-lg"
        :class="showLung === lung ? 'bg-white text-sim-800 shadow-sm' : 'text-slate-600'"
        @click="showLung = lung"
      >
        {{ lung ? t('肺の状態') : t('人工呼吸器の設定') }}
      </button>
    </div>
    <VentSettingsPanel
      :class="{ 'hidden lg:block': showLung }"
      :panel="panel"
      :actual="busy ? {} : history.actual"
      :inert="applying || busy || failed"
      @reset="reset"
    />
    <LungPanel :class="{ 'hidden lg:block': !showLung }" :inert="applying" v-model="selection" />
  </div>
</template>
