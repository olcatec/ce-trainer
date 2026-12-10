<script setup lang="ts">
/**
 * チェックを終えた後に、見分けた所見を選ぶページ(実機のプログラマには無いので、機器の画面の外に出す)。
 * 記録すると結果へ。記録せずに結果へ進むことも、チェックに戻ることもできる
 */
import { computed, reactive } from 'vue'
import { useT } from '@/i18n'
import { RHYTHM_QUESTIONS } from '@/sim/pacemaker/rhythmOptions'
import type { Rhythm } from '@/sim/pacemaker/types'

const emit = defineEmits<{ submit: [rhythm: Rhythm]; skip: []; back: [] }>()

const t = useT()
const answers = reactive<Partial<Rhythm>>({})

const complete = computed(() =>
  RHYTHM_QUESTIONS.every(question => answers[question.key] !== undefined)
)

function submit(): void {
  const { sinus, av_conduction, intrinsic_ventricular, problem } = answers
  if (sinus && av_conduction && intrinsic_ventricular && problem) {
    emit('submit', { sinus, av_conduction, intrinsic_ventricular, problem })
  }
}
</script>

<template>
  <section
    class="mx-2 mt-2 max-w-3xl rounded-2xl border border-slate-200 p-6"
    data-testid="pm-findings"
  >
    <h2 class="text-xl font-bold">{{ t('所見を選ぶ') }}</h2>
    <p class="mt-1 text-sm text-slate-600">
      {{
        t('チェックで見分けた調律と、機器・リードの問題を選んでください。正解は結果で出します。')
      }}
    </p>
    <form class="mt-6 space-y-6" @submit.prevent="submit">
      <fieldset v-for="question in RHYTHM_QUESTIONS" :key="question.key">
        <legend class="font-medium">{{ t(question.label) }}</legend>
        <div class="mt-2 grid gap-2 sm:grid-cols-3">
          <label
            v-for="option in question.options"
            :key="option.value"
            :class="[
              'cursor-pointer rounded-xl border px-3 py-2 text-sm',
              answers[question.key] === option.value
                ? 'border-teal-600 bg-teal-50 font-medium text-teal-900'
                : 'border-slate-300 text-slate-700 hover:border-teal-500'
            ]"
          >
            <input
              v-model="answers[question.key]"
              type="radio"
              :name="question.key"
              :value="option.value"
              class="sr-only"
              :data-testid="`pm-findings-${question.key}-${option.value}`"
            />
            {{ t(option.label) }}
          </label>
        </div>
      </fieldset>
      <div class="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-5">
        <button
          type="submit"
          class="rounded-xl bg-teal-700 px-6 py-2.5 font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          :disabled="!complete"
          data-testid="pm-findings-submit"
        >
          {{ t('記録して結果を見る') }}
        </button>
        <button
          type="button"
          class="rounded-xl px-4 py-2.5 text-sm text-slate-600 hover:bg-slate-100"
          data-testid="pm-findings-skip"
          @click="emit('skip')"
        >
          {{ t('所見を記録せずに結果を見る') }}
        </button>
        <button
          type="button"
          class="ml-auto rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50"
          data-testid="pm-findings-back"
          @click="emit('back')"
        >
          {{ t('チェックに戻る') }}
        </button>
      </div>
    </form>
  </section>
</template>
