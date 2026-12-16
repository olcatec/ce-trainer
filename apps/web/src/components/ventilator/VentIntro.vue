<script setup lang="ts">
/** 始める前の説明。題(症例の番号・診断)は出さない。症例と基礎の課題で文を変える */
import { computed } from 'vue'
import DifficultyBadge from '@/components/gamification/DifficultyBadge.vue'
import RandomRangePicker from '@/components/gamification/RandomRangePicker.vue'
import type { Difficulty } from '@/gamification/difficulty'
import { useT } from '@/i18n'
import type { VentScenarioDoc } from '@/sim/ventilator/scenarioDoc'
import VentPatientCard from './VentPatientCard.vue'

const props = defineProps<{
  doc: VentScenarioDoc
  /** 症例(課題)の難易度 */
  difficulty: Difficulty
  /** ランダムの出題の範囲(ランダムのときだけ。範囲の切替を出す) */
  range?: Difficulty
  /** 範囲を変えて引き直している間(始めるを押せない) */
  busy?: boolean
}>()
const emit = defineEmits<{ start: []; range: [range: Difficulty] }>()
const t = useT()
const minutes = computed(() =>
  props.doc.timeLimitMs === null ? null : Math.round(props.doc.timeLimitMs / 60000)
)
</script>

<template>
  <section
    class="mx-2 mt-2 max-w-2xl rounded-2xl border border-slate-200 p-6"
    data-testid="vent-intro"
  >
    <RandomRangePicker
      v-if="range !== undefined"
      class="mb-4 border-b border-slate-100 pb-4"
      :range="range"
      :difficulty="difficulty"
      @change="next => emit('range', next)"
    />
    <p v-else class="mb-3"><DifficultyBadge :difficulty="difficulty" /></p>
    <p class="text-sm leading-relaxed">
      {{
        doc.kind === 'drill'
          ? t('基礎の課題です。問いに沿って呼吸器を操作し、画面の値を読んで答えてください。')
          : t(
              '人工呼吸器を付けた患者です。生体情報モニタ・呼吸器の画面・患者の様子・検査から問題を見つけ、設定と回路を直してください。'
            )
      }}
    </p>
    <VentPatientCard v-if="doc.patient" class="mt-4" :patient="doc.patient" full />
    <p v-if="minutes !== null" class="mt-3 text-sm text-slate-600">
      {{
        t('目安の時間は {minutes} 分です(採点だけに使います。終える時刻は自由です)。', { minutes })
      }}
    </p>
    <div class="mt-6 flex justify-end">
      <button
        type="button"
        class="rounded-xl bg-teal-700 px-6 py-2.5 font-bold text-white hover:bg-teal-800 disabled:cursor-wait disabled:opacity-60"
        :disabled="busy"
        data-testid="vent-start"
        @click="emit('start')"
      >
        {{ t('始める') }}
      </button>
    </div>
  </section>
</template>
