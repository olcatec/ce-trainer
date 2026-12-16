<script setup lang="ts">
/**
 * 患者の札(2026-12-15 オーナー指示: 性別・年齢・身長・実体重・予測体重と簡単な経過を、開始前の画面とプレイ中に出す)。
 * 実機の画面に無い情報なのでキャンバスの外(DOM)に置く。full は開始前の画面(PC は経過をはじめから出し、
 * スマホは初めは閉じる)、そうでなければプレイ中の細い 1 行(PC もスマホも初めは閉じ、押すと経過を開く)
 */
import { mdiAccount } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import type { VentPatientDoc } from '@/sim/ventilator/scenarioDoc'

defineProps<{ patient: VentPatientDoc; full?: boolean }>()
const t = useT()
</script>

<template>
  <div
    v-if="full"
    class="rounded-xl border border-slate-200 bg-slate-50 p-4"
    data-testid="vent-patient-intro"
  >
    <p class="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-bold">
      <span class="inline-flex items-center gap-1 text-slate-600">
        <SvgIcon :path="mdiAccount" :size="18" />{{ t('患者') }}
      </span>
      <span>{{ patient.sex === 'male' ? t('男性') : t('女性') }}</span>
      <span v-if="patient.ageYears !== null">{{ t('{age} 歳', { age: patient.ageYears }) }}</span>
      <span>{{ patient.heightCm }} cm</span>
      <span v-if="patient.weightKg !== null">{{
        t('体重 {kg} kg', { kg: patient.weightKg })
      }}</span>
      <span class="text-teal-800">{{
        t('予測体重 {kg} kg', { kg: patient.pbwKg.toFixed(1) })
      }}</span>
    </p>
    <!-- 経過: PC ははじめから出す。スマホは初めは閉じ、押すと開く(2026-12-15 オーナー指示) -->
    <p v-if="patient.course" class="mt-2 hidden text-sm leading-relaxed text-slate-700 sm:block">
      {{ patient.course }}
    </p>
    <details v-if="patient.course" class="mt-2 text-sm sm:hidden" data-testid="vent-patient-course">
      <summary class="cursor-pointer text-teal-800 underline">{{ t('経過') }}</summary>
      <p class="mt-1 leading-relaxed text-slate-700">{{ patient.course }}</p>
    </details>
  </div>
  <details
    v-else
    class="rounded-lg bg-ink-900/90 px-2 py-1 text-xs text-white lg:bg-slate-700/60 lg:px-3 lg:open:bg-slate-800 lg:open:shadow-2xl"
    data-testid="vent-patient"
  >
    <summary
      class="flex min-h-9 cursor-pointer list-none flex-wrap items-center gap-x-1 gap-y-0.5 sm:gap-x-2"
    >
      <SvgIcon :path="mdiAccount" :size="16" class="text-teal-300" />
      <span class="font-bold">{{ patient.sex === 'male' ? t('男性') : t('女性') }}</span>
      <span v-if="patient.ageYears !== null">{{ t('{age} 歳', { age: patient.ageYears }) }}</span>
      <span>{{ patient.heightCm }} cm</span>
      <span v-if="patient.weightKg !== null">{{
        t('体重 {kg} kg', { kg: patient.weightKg })
      }}</span>
      <span class="font-bold text-teal-300">
        {{ t('予測体重 {kg} kg', { kg: patient.pbwKg.toFixed(1) }) }}
      </span>
      <span v-if="patient.course" class="ml-auto text-white/60 underline">{{ t('経過') }}</span>
    </summary>
    <p v-if="patient.course" class="pt-1 pb-1 leading-relaxed text-white/90">
      {{ patient.course }}
    </p>
  </details>
</template>
