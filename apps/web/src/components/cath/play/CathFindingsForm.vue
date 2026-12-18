<script setup lang="ts">
/**
 * 造影を見終えた後に、所見を入れるページ(実機には無いので、画面の外に出す)。
 * 責任病変の区域(AHA)・狭窄度・病変の所見(複数。無ければ「特になし」)。記録すると結果へ。造影に戻ることもできる
 */
import { computed, ref } from 'vue'
import { useT } from '@/i18n'
import { SEVERITIES, type Severity } from '@/sim/cath/quiz/caseDoc'
import {
  FINDING_KEYS,
  FINDING_LABELS,
  SEGMENT_GROUPS,
  type FindingKey
} from '@/sim/cath/quiz/findings'
import type { CathAnswer } from '@/sim/cath/quiz/judge'

const emit = defineEmits<{ submit: [answer: CathAnswer[]]; skip: []; back: [] }>()
const t = useT()

interface Draft {
  id: number
  segment: string | null
  severity: Severity | null
  findings: FindingKey[]
  none: boolean
}

let _nextId = 0
function _empty(): Draft {
  return { id: _nextId++, segment: null, severity: null, findings: [], none: false }
}
const rows = ref<Draft[]>([_empty()])
const noLesion = ref(false)
const duplicate = computed(() => {
  const segments = rows.value.flatMap(row => (row.segment ? [row.segment] : []))
  return segments.length !== new Set(segments).size
})
const complete = computed(
  () =>
    noLesion.value ||
    (!duplicate.value &&
      rows.value.every(row => row.segment && row.severity && (row.none || row.findings.length)))
)
const prefix = (index: number) => (index ? index + 1 + '-' : '')

function toggle(row: Draft, key: FindingKey): void {
  row.none = false
  row.findings = row.findings.includes(key)
    ? row.findings.filter(item => item !== key)
    : [...row.findings, key]
}
function chooseNone(row: Draft) {
  row.none = !row.none
  if (row.none) row.findings = []
}
function submit(): void {
  if (!complete.value) return
  const answers: CathAnswer[] = []
  if (!noLesion.value)
    for (const row of rows.value) {
      if (!row.segment || !row.severity) return
      answers.push({ segment: row.segment, severity: row.severity, findings: row.findings })
    }
  emit('submit', answers)
}

const OPTION = 'cursor-pointer rounded-xl border px-3 py-2 text-sm'
const on = (selected: boolean) =>
  selected
    ? 'border-teal-600 bg-teal-50 font-medium text-teal-900'
    : 'border-slate-300 text-slate-700 hover:border-teal-500'
</script>

<template>
  <section
    class="mx-auto mt-2 max-w-3xl rounded-2xl border border-slate-200 p-6"
    data-testid="cath-findings"
  >
    <h2 class="text-xl font-bold">{{ t('所見を入力') }}</h2>
    <p class="mt-1 text-sm text-slate-600">
      {{
        t(
          '病変があれば区域ごとに記録してください。左右ともに病変がなければ「対象病変なし」を選んでください。'
        )
      }}
    </p>
    <form class="mt-6 space-y-7" @submit.prevent="submit">
      <label
        class="flex w-fit cursor-pointer items-center gap-2 rounded-xl border px-4 py-2 font-medium"
        :class="on(noLesion)"
      >
        <input
          type="checkbox"
          v-model="noLesion"
          class="size-4 accent-teal-700"
          data-testid="cath-findings-normal"
        />
        {{ t('対象病変なし') }}
      </label>
      <template v-if="!noLesion">
        <div
          v-for="(row, index) in rows"
          :key="row.id"
          class="space-y-5 border-t border-slate-200 pt-4"
        >
          <div v-if="rows.length > 1" class="flex items-center justify-between">
            <h3 class="font-bold text-teal-800">{{ t('病変 {number}', { number: index + 1 }) }}</h3>
            <button
              type="button"
              class="rounded px-2 py-1 text-sm text-slate-600 hover:bg-slate-100"
              @click="rows.splice(index, 1)"
            >
              {{ t('この病変を削除') }}
            </button>
          </div>
          <fieldset>
            <legend class="font-medium">{{ t('病変の区域(AHA の分類)') }}</legend>
            <div v-for="group in SEGMENT_GROUPS" :key="group.vessel" class="mt-3">
              <p class="text-xs text-slate-500">{{ t(group.label) }}</p>
              <div class="mt-1 flex flex-wrap gap-2">
                <label
                  v-for="item in group.segments"
                  :key="item"
                  :class="[OPTION, 'font-num min-w-14 text-center', on(row.segment === item)]"
                >
                  <input
                    v-model="row.segment"
                    type="radio"
                    :name="'segment-' + row.id"
                    :value="item"
                    class="sr-only"
                    :data-testid="`cath-findings-${prefix(index)}segment-${item}`"
                  />
                  #{{ item }}
                </label>
              </div>
            </div>
          </fieldset>
          <fieldset>
            <legend class="font-medium">{{ t('狭窄度') }}</legend>
            <div class="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
              <label
                v-for="item in SEVERITIES"
                :key="item"
                :class="[OPTION, 'font-num text-center', on(row.severity === item)]"
              >
                <input
                  v-model="row.severity"
                  type="radio"
                  :name="'severity-' + row.id"
                  :value="item"
                  class="sr-only"
                  :data-testid="`cath-findings-${prefix(index)}severity-${item}`"
                />
                {{ item }} %
              </label>
            </div>
          </fieldset>
          <fieldset>
            <legend class="font-medium">{{ t('病変の所見(あてはまるものをすべて)') }}</legend>
            <div class="mt-2 grid gap-2 sm:grid-cols-3">
              <button
                v-for="key in FINDING_KEYS"
                :key="key"
                type="button"
                role="checkbox"
                :aria-checked="row.findings.includes(key)"
                :class="[OPTION, 'text-left', on(row.findings.includes(key))]"
                :data-testid="`cath-findings-${prefix(index)}lesion-${key}`"
                @click="toggle(row, key)"
              >
                {{ t(FINDING_LABELS[key]) }}
              </button>
              <button
                type="button"
                role="checkbox"
                :aria-checked="row.none"
                :class="[OPTION, 'text-left', on(row.none)]"
                :data-testid="`cath-findings-${prefix(index)}lesion-none`"
                @click="chooseNone(row)"
              >
                {{ t('特になし') }}
              </button>
            </div>
          </fieldset>
        </div>
        <p v-if="duplicate" role="alert" class="text-sm text-red-700">
          {{ t('同じ区域を複数回選んでいます。') }}
        </p>
        <button
          v-if="rows.length < 4"
          type="button"
          data-testid="cath-findings-add"
          class="rounded-xl border border-teal-700 px-4 py-2 text-sm font-bold text-teal-700 hover:bg-teal-50"
          @click="rows.push(_empty())"
        >
          {{ t('病変を追加') }}
        </button>
      </template>
      <div class="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
        <button
          type="submit"
          class="rounded-xl bg-teal-700 px-6 py-2.5 font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          :disabled="!complete"
          data-testid="cath-findings-submit"
        >
          {{ t('記録して結果を見る') }}
        </button>
        <button
          type="button"
          class="rounded-xl px-4 py-2.5 text-sm text-slate-600 hover:bg-slate-100"
          data-testid="cath-findings-skip"
          @click="emit('skip')"
        >
          {{ t('所見を記録せずに結果を見る') }}
        </button>
        <button
          type="button"
          class="ml-auto rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50"
          data-testid="cath-findings-back"
          @click="emit('back')"
        >
          {{ t('造影に戻る') }}
        </button>
      </div>
    </form>
  </section>
</template>
