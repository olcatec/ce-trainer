<script setup lang="ts">
/**
 * 検査の区画(HTML。WebGL は使わない)。骨組みの仮: 「血液ガスを採る」「レントゲンを撮る」のボタンと、
 * 最新の血液ガスの表・レントゲンの記録の数だけ出す。トレンドのグラフ・レントゲンの画像は手順 4
 */
import { computed } from 'vue'
import { useT } from '@/i18n'
import type { View } from '@/sim/ventilator/types'

const props = defineProps<{ view: View | null; skipping: boolean }>()
const emit = defineEmits<{ drawAbg: []; xray: [] }>()

const t = useT()
const latest = computed(() => props.view?.blood_gases.at(-1) ?? null)
const rows = computed(() => {
  const gas = latest.value
  if (!gas) return []
  return [
    ['pH', (gas.ph_milli / 1000).toFixed(3)],
    ['PaCO2', (gas.paco2_dmmhg / 10).toFixed(1)],
    ['PaO2', (gas.pao2_dmmhg / 10).toFixed(1)],
    ['HCO3', (gas.hco3_dmmol / 10).toFixed(1)],
    ['BE', (gas.be_dmmol / 10).toFixed(1)],
    ['SaO2', (gas.sao2_permil / 10).toFixed(1)],
    ['P/F', String(gas.pf_ratio)]
  ]
})
const abgWaiting = computed(() => props.view?.abg_done_tick !== null)
const xrayWaiting = computed(() => props.view?.xray_done_tick !== null)
</script>

<template>
  <section
    class="rounded-lg border border-slate-200 bg-white p-3 text-sm"
    data-testid="vent-exam"
    :aria-label="t('検査')"
  >
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        class="rounded-lg bg-teal-700 px-3 py-1.5 font-bold text-white hover:bg-teal-800 disabled:bg-slate-300"
        :disabled="!view || abgWaiting || skipping"
        data-testid="vent-draw-abg"
        @click="emit('drawAbg')"
      >
        {{ t('血液ガスを採る') }}
      </button>
      <button
        type="button"
        class="rounded-lg bg-teal-700 px-3 py-1.5 font-bold text-white hover:bg-teal-800 disabled:bg-slate-300"
        :disabled="!view || xrayWaiting || skipping"
        data-testid="vent-xray"
        @click="emit('xray')"
      >
        {{ t('レントゲンを撮る') }}
      </button>
    </div>
    <h3 class="mt-3 font-bold">
      {{ t('最新の血液ガス') }}
      <span v-if="latest" class="ml-1 font-normal text-slate-500">
        {{ t('{min} 分', { min: latest.at_min }) }}・FiO2 {{ latest.fio2_pct }}
      </span>
    </h3>
    <table v-if="rows.length > 0" class="mt-1 w-full text-left tabular-nums">
      <tbody>
        <tr v-for="[name, value] in rows" :key="name" class="border-t border-slate-100">
          <th class="py-0.5 pr-2 font-normal text-slate-500">{{ name }}</th>
          <td class="py-0.5">{{ value }}</td>
        </tr>
      </tbody>
    </table>
    <p class="mt-2 text-slate-500">
      {{
        t('レントゲン: {count} 枚(画像は手順 4 で出します)', {
          count: view?.chest_xrays.length ?? 0
        })
      }}
    </p>
  </section>
</template>
