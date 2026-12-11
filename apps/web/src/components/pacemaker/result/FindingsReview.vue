<script setup lang="ts">
/**
 * 所見の答え合わせ(2026-12-11 オーナー依頼: 何が間違いで何が正しいかを図で)。問いごとに選択肢を並べ、
 * 選んだ答え(○ か ×)と正解の選択肢を印で示す。問いごとに「見るところ」を添える
 */
import { mdiCheckBold, mdiCloseThick } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT, type MessageKey } from '@/i18n'
import { RHYTHM_QUESTIONS } from '@/sim/pacemaker/rhythmOptions'
import type { Rhythm } from '@/sim/pacemaker/types'

const props = defineProps<{
  /** 記録した所見。所見を飛ばしたときは null */
  reported: Rhythm | null
  truth: Rhythm
}>()
const t = useT()

/** 問いごとの、答えの手がかりになる所(固定の文) */
const HINTS: Record<keyof Rhythm, MessageKey> = {
  sinus: '見るところ: 心房の心内心電図の P 波の間隔と、AS・AP の並び',
  av_conduction: '見るところ: AS・AP から VS までの間隔と、伝わらない P 波',
  intrinsic_ventricular: '見るところ: 刺激が止まったとき(閾値テストで捕捉が切れたとき)の補充収縮',
  problem: '見るところ: リードの測定値の推移・イベント・マーカーと波形のずれ'
}

const _rows = RHYTHM_QUESTIONS.map(question => {
  const yours = props.reported?.[question.key]
  const truth = props.truth[question.key]
  return {
    key: question.key,
    label: question.label,
    answered: yours !== undefined,
    correct: yours === truth,
    options: question.options.map(option => ({
      label: option.label,
      chosen: option.value === yours,
      truth: option.value === truth
    }))
  }
})
</script>

<template>
  <ol class="space-y-3">
    <li
      v-for="row in _rows"
      :key="row.key"
      class="rounded-xl border p-3"
      :class="
        !row.answered
          ? 'border-slate-200'
          : row.correct
            ? 'border-teal-200 bg-teal-50/40'
            : 'border-orange-200 bg-orange-50/40'
      "
      :data-testid="`pm-finding-${row.key}`"
      :data-ok="row.answered ? String(row.correct) : 'neutral'"
    >
      <p class="flex items-center gap-2 text-sm font-bold text-slate-800">
        <span
          class="grid size-6 shrink-0 place-items-center rounded-full text-white"
          :class="!row.answered ? 'bg-slate-400' : row.correct ? 'bg-teal-600' : 'bg-orange-600'"
          aria-hidden="true"
        >
          <SvgIcon :path="row.correct ? mdiCheckBold : mdiCloseThick" :size="16" />
        </span>
        {{ t(row.label) }}
        <span
          class="ml-auto text-xs font-medium"
          :class="
            !row.answered ? 'text-slate-500' : row.correct ? 'text-teal-700' : 'text-orange-700'
          "
        >
          {{ !row.answered ? t('未回答') : row.correct ? t('正解') : t('不正解') }}
        </span>
      </p>
      <ul class="mt-2 flex flex-wrap gap-1.5">
        <li
          v-for="option in row.options"
          :key="option.label"
          class="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs"
          :class="[
            option.truth
              ? 'border-teal-600 bg-white font-bold text-teal-900 ring-1 ring-teal-600'
              : 'border-slate-200 text-slate-500',
            option.chosen && !option.truth
              ? 'border-orange-500 bg-white text-orange-800 line-through decoration-2'
              : ''
          ]"
        >
          <SvgIcon
            v-if="option.chosen"
            :path="option.truth ? mdiCheckBold : mdiCloseThick"
            :size="14"
            :class="option.truth ? 'text-teal-600' : 'text-orange-600'"
          />
          {{ t(option.label) }}
          <span
            v-if="option.chosen"
            class="rounded bg-slate-800 px-1 text-[10px] font-bold text-white no-underline"
            >{{ t('あなた') }}</span
          >
          <span
            v-if="option.truth"
            class="rounded bg-teal-600 px-1 text-[10px] font-bold text-white no-underline"
            >{{ t('正解') }}</span
          >
        </li>
      </ul>
      <p class="mt-2 text-xs text-slate-500">{{ t(HINTS[row.key]) }}</p>
    </li>
  </ol>
</template>
