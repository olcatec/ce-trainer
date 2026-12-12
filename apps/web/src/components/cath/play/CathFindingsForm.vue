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

const emit = defineEmits<{ submit: [answer: CathAnswer]; skip: []; back: [] }>()
const t = useT()

const segment = ref<string | null>(null)
const severity = ref<Severity | null>(null)
const findings = ref<FindingKey[]>([])
/** 「特になし」を選んだ(所見を 1 つも選ばないことを、答えとしてはっきりさせる) */
const none = ref(false)

const complete = computed(
  () =>
    segment.value !== null && severity.value !== null && (none.value || findings.value.length > 0)
)

function toggle(key: FindingKey): void {
  none.value = false
  findings.value = findings.value.includes(key)
    ? findings.value.filter(item => item !== key)
    : [...findings.value, key]
}

function chooseNone(): void {
  none.value = !none.value
  if (none.value) findings.value = []
}

function submit(): void {
  if (!complete.value || segment.value === null || severity.value === null) return
  emit('submit', { segment: segment.value, severity: severity.value, findings: findings.value })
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
      {{ t('責任病変の区域・狭窄度・病変の所見を選んでください。正解は結果で出します。') }}
    </p>
    <form class="mt-6 space-y-7" @submit.prevent="submit">
      <fieldset>
        <legend class="font-medium">{{ t('責任病変の区域(AHA の分類)') }}</legend>
        <div v-for="group in SEGMENT_GROUPS" :key="group.vessel" class="mt-3">
          <p class="text-xs text-slate-500">{{ t(group.label) }}</p>
          <div class="mt-1 flex flex-wrap gap-2">
            <label
              v-for="item in group.segments"
              :key="item"
              :class="[OPTION, 'font-num min-w-14 text-center', on(segment === item)]"
            >
              <input
                v-model="segment"
                type="radio"
                name="segment"
                :value="item"
                class="sr-only"
                :data-testid="`cath-findings-segment-${item}`"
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
            :class="[OPTION, 'font-num text-center', on(severity === item)]"
          >
            <input
              v-model="severity"
              type="radio"
              name="severity"
              :value="item"
              class="sr-only"
              :data-testid="`cath-findings-severity-${item}`"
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
            :aria-checked="findings.includes(key)"
            :class="[OPTION, 'text-left', on(findings.includes(key))]"
            :data-testid="`cath-findings-lesion-${key}`"
            @click="toggle(key)"
          >
            {{ t(FINDING_LABELS[key]) }}
          </button>
          <button
            type="button"
            role="checkbox"
            :aria-checked="none"
            :class="[OPTION, 'text-left', on(none)]"
            data-testid="cath-findings-lesion-none"
            @click="chooseNone"
          >
            {{ t('特になし') }}
          </button>
        </div>
      </fieldset>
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
