<script setup lang="ts">
/**
 * 症例の所見の 3 問(docs/models/ventilator.md「所見」。実機に無い操作なので機器の画面の外)。
 * 問 1 は 1 つ・問 2 は 1〜2 個・問 3 はあるものを全部(「なし」はほかと一緒に選べない)。正解は結果でだけ出す
 */
import { computed, ref } from 'vue'
import { useT } from '@/i18n'
import {
  ASYNCHRONY_OPTIONS,
  LOCATION_OPTIONS,
  MAX_PROBLEMS,
  PROBLEM_OPTIONS,
  type FindingsAnswer
} from '@/sim/ventilator/findingsOptions'

defineProps<{ busy: boolean }>()
const emit = defineEmits<{ submit: [answer: FindingsAnswer]; skip: []; back: [] }>()

const t = useT()
const location = ref('')
const problems = ref<string[]>([])
const asynchrony = ref<string[]>([])

const complete = computed(
  () =>
    location.value !== '' &&
    problems.value.length >= 1 &&
    problems.value.length <= MAX_PROBLEMS &&
    asynchrony.value.length >= 1
)

function toggleProblem(id: string): void {
  if (problems.value.includes(id)) problems.value = problems.value.filter(item => item !== id)
  else if (problems.value.length < MAX_PROBLEMS) problems.value = [...problems.value, id]
}

function toggleAsynchrony(id: string): void {
  const picked = asynchrony.value
  if (picked.includes(id)) asynchrony.value = picked.filter(item => item !== id)
  else if (id === 'none') asynchrony.value = ['none']
  else asynchrony.value = [...picked.filter(item => item !== 'none'), id]
}

function submit(): void {
  if (!complete.value) return
  emit('submit', {
    location: location.value,
    problems: [...problems.value],
    asynchrony: [...asynchrony.value]
  })
}

const chip = (on: boolean, disabled = false) => [
  // 選択肢の input は見えないので、キーボードで移ったときはラベルに枠を出す
  'cursor-pointer rounded-xl border px-3 py-2 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-teal-600',
  on
    ? 'border-teal-600 bg-teal-50 font-medium text-teal-900'
    : disabled
      ? 'cursor-not-allowed border-slate-200 text-slate-400'
      : 'border-slate-300 text-slate-700 hover:border-teal-500'
]
</script>

<template>
  <section
    class="mx-2 mt-2 max-w-3xl rounded-2xl border border-slate-200 p-4 sm:p-6"
    data-testid="vent-findings"
  >
    <h2 class="text-xl font-bold">{{ t('所見を選ぶ') }}</h2>
    <p class="mt-1 text-sm text-slate-600">
      {{ t('見つけた問題を 3 つの問いで答えてください。正解は結果で出します。') }}
    </p>
    <form class="mt-5 space-y-6" @submit.prevent="submit">
      <fieldset>
        <legend class="font-medium">
          {{ t('問 1 いちばんの問題はどこにありましたか(1 つ)') }}
        </legend>
        <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label
            v-for="option in LOCATION_OPTIONS"
            :key="option.id"
            :class="chip(location === option.id)"
          >
            <input
              v-model="location"
              type="radio"
              name="vent-location"
              :value="option.id"
              class="sr-only"
              :data-testid="`vent-findings-location-${option.id}`"
            />
            {{ t(option.label) }}
          </label>
        </div>
      </fieldset>
      <fieldset>
        <legend class="font-medium">{{ t('問 2 何が起きていましたか(1〜2 個)') }}</legend>
        <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label
            v-for="option in PROBLEM_OPTIONS"
            :key="option.id"
            :class="
              chip(
                problems.includes(option.id),
                !problems.includes(option.id) && problems.length >= MAX_PROBLEMS
              )
            "
          >
            <input
              type="checkbox"
              class="sr-only"
              :checked="problems.includes(option.id)"
              :disabled="!problems.includes(option.id) && problems.length >= MAX_PROBLEMS"
              :data-testid="`vent-findings-problem-${option.id}`"
              @change="toggleProblem(option.id)"
            />
            {{ t(option.label) }}
          </label>
        </div>
      </fieldset>
      <fieldset>
        <legend class="font-medium">
          {{ t('問 3 患者と呼吸器の同調の問題(あるものを全部)') }}
        </legend>
        <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label
            v-for="option in ASYNCHRONY_OPTIONS"
            :key="option.id"
            :class="chip(asynchrony.includes(option.id))"
          >
            <input
              type="checkbox"
              class="sr-only"
              :checked="asynchrony.includes(option.id)"
              :data-testid="`vent-findings-asynchrony-${option.id}`"
              @change="toggleAsynchrony(option.id)"
            />
            {{ t(option.label) }}
          </label>
        </div>
      </fieldset>
      <div class="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
        <button
          type="submit"
          class="rounded-xl bg-teal-700 px-6 py-2.5 font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          :disabled="!complete || busy"
          data-testid="vent-findings-submit"
        >
          {{ t('答えて結果を見る') }}
        </button>
        <button
          type="button"
          class="rounded-xl px-4 py-2.5 text-sm text-slate-600 hover:bg-slate-100"
          :disabled="busy"
          data-testid="vent-findings-skip"
          @click="emit('skip')"
        >
          {{ t('所見を答えずに結果を見る') }}
        </button>
        <button
          type="button"
          class="ml-auto rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50"
          :disabled="busy"
          data-testid="vent-back"
          @click="emit('back')"
        >
          {{ t('プレイに戻る') }}
        </button>
      </div>
    </form>
  </section>
</template>
