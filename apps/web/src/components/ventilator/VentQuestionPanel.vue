<script setup lang="ts">
/**
 * 基礎の課題の問い(docs/models/ventilator.md「基礎の課題と問い」)。プレイ中にゲームの帯の下へ置き、PC でもスマホでも
 * 呼吸器を操作しながら読めるようにする(たためる)。問いは順に 1 つずつ出す。
 * 計算は「選択肢を出す」で ask_question(その刻みの表示の値で正解が決まる。測定が足りなければ「先に測ってください」)。
 * 読み取り・操作は、その問いになったら出す。答えた後の正誤はプレイ中は出さない(結果の画面で)
 */
import { computed, ref, watch } from 'vue'
import { useT } from '@/i18n'
import { NEED_LABELS } from '@/sim/ventilator/findingsOptions'
import type { QuestionView } from '@/sim/ventilator/questionTypes'
import { formatChoiceValue } from '@/sim/ventilator/resultFormat'

const props = defineProps<{ questions: QuestionView[]; busy: boolean }>()
const emit = defineEmits<{
  ask: [index: number]
  answer: [index: number, choice: string | string[] | undefined]
  finish: []
}>()

const t = useT()
const open = defineModel<boolean>('open', { default: true })
const picked = ref<string[]>([])

const current = computed(() => props.questions.find(q => q.status.state !== 'answered') ?? null)
const answeredCount = computed(
  () => props.questions.filter(q => q.status.state === 'answered').length
)
const needs = computed(() => {
  const status = current.value?.status
  return status?.state === 'needs_measurement' ? status.needs.map(need => t(NEED_LABELS[need])) : []
})

// 読み取り・操作の問いは、その問いになったら出す(計算は測ってから押す)
watch(
  () => current.value?.index,
  () => {
    picked.value = []
    const question = current.value
    if (question && question.kind !== 'calc' && question.status.state === 'not_asked') {
      emit('ask', question.index)
    }
  },
  { immediate: true }
)

function toggle(id: string): void {
  if (!current.value?.multiple) picked.value = [id]
  else if (picked.value.includes(id)) picked.value = picked.value.filter(item => item !== id)
  else picked.value = [...picked.value, id]
}

function answer(): void {
  const question = current.value
  if (!question) return
  if (question.kind === 'action') emit('answer', question.index, undefined)
  else if (picked.value.length > 0) {
    emit('answer', question.index, question.multiple ? [...picked.value] : picked.value[0])
  }
}

const choiceText = (question: QuestionView, choice: QuestionView['choices'][number]) =>
  choice.value === undefined
    ? (choice.text ?? choice.id)
    : formatChoiceValue(choice.value, question.scale ?? null, question.unit)
</script>

<template>
  <section
    class="mt-1 rounded-lg border border-teal-200 bg-white px-3 py-2 text-slate-900"
    data-testid="vent-questions"
  >
    <div class="flex items-center gap-2">
      <p class="text-sm font-bold text-teal-800" data-testid="vent-question-progress">
        {{
          current
            ? t('問 {n} / {total}', { n: current.index + 1, total: questions.length })
            : t('すべての問いに答えました')
        }}
      </p>
      <span class="text-xs text-slate-500">
        {{ t('答えた問い {count} / {total}', { count: answeredCount, total: questions.length }) }}
      </span>
      <button
        type="button"
        class="ml-auto rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
        :aria-expanded="open"
        data-testid="vent-question-toggle"
        @click="open = !open"
      >
        {{ open ? t('たたむ') : t('問いを開く') }}
      </button>
    </div>
    <div v-if="open" class="mt-1">
      <template v-if="current">
        <p class="text-sm leading-relaxed" data-testid="vent-question-text">{{ current.text }}</p>
        <template v-if="current.kind === 'calc' && current.status.state !== 'asked'">
          <p
            v-if="needs.length"
            class="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-sm text-amber-900"
            role="status"
            data-testid="vent-question-needs"
          >
            {{ t('先に次を測ってください: {needs}', { needs: needs.join('・') }) }}
          </p>
          <p v-else class="mt-1 text-xs text-slate-500">
            {{ t('画面の値を読んで計算します。要る値を測ってから選択肢を出してください。') }}
          </p>
          <button
            type="button"
            class="mt-2 rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            :disabled="busy"
            data-testid="vent-question-ask"
            @click="emit('ask', current.index)"
          >
            {{ needs.length ? t('測ったので、もう一度出す') : t('選択肢を出す') }}
          </button>
        </template>
        <button
          v-else-if="current.status.state === 'not_asked'"
          type="button"
          class="mt-2 rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
          :disabled="busy"
          data-testid="vent-question-ask"
          @click="emit('ask', current.index)"
        >
          {{ t('問いを出す') }}
        </button>
        <template v-else-if="current.kind === 'action'">
          <p class="mt-1 text-xs text-slate-500">
            {{
              t('行った操作と、その結果で確かめます。操作をしてから「できた」を押してください。')
            }}
          </p>
          <button
            type="button"
            class="mt-2 rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            :disabled="busy || current.status.state !== 'asked'"
            data-testid="vent-question-done"
            @click="answer"
          >
            {{ t('できた') }}
          </button>
        </template>
        <template v-else-if="current.status.state === 'asked'">
          <p v-if="current.multiple" class="mt-1 text-xs text-slate-500">
            {{ t('当てはまるものを全部選んでください。') }}
          </p>
          <div
            class="mt-2 grid gap-1.5"
            :class="current.kind === 'calc' ? 'grid-cols-3 sm:grid-cols-5' : 'sm:grid-cols-2'"
          >
            <button
              v-for="choice in current.choices"
              :key="choice.id"
              type="button"
              class="rounded-lg border px-3 py-1.5 text-left text-sm"
              :class="
                picked.includes(choice.id)
                  ? 'border-teal-600 bg-teal-50 font-medium text-teal-900'
                  : 'border-slate-300 hover:border-teal-500'
              "
              :aria-pressed="picked.includes(choice.id)"
              :data-testid="`vent-question-choice-${choice.id}`"
              @click="toggle(choice.id)"
            >
              {{ choiceText(current, choice) }}
            </button>
          </div>
          <button
            type="button"
            class="mt-2 rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50"
            :disabled="busy || picked.length === 0"
            data-testid="vent-question-answer"
            @click="answer"
          >
            {{ t('答える') }}
          </button>
        </template>
        <p class="mt-2 text-xs text-slate-500">{{ t('正誤は結果の画面で出します。') }}</p>
      </template>
      <div v-else class="flex flex-wrap items-center gap-2">
        <p class="text-sm">{{ t('正誤は結果の画面で出します。') }}</p>
        <button
          type="button"
          class="ml-auto rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-bold text-white hover:bg-teal-800"
          data-testid="vent-question-finish"
          @click="emit('finish')"
        >
          {{ t('終えて結果へ') }}
        </button>
      </div>
    </div>
  </section>
</template>
