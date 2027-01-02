<script setup lang="ts">
/** 練習の終わりのアンケート(任意・匿名)。結果の画面の下に出す。Firestore に直接書く(App Check つき) */
import { onMounted, reactive, ref } from 'vue'
import { SURVEY_LIMITS, type Scale, type SurveyRole } from '@/feedback/limits'
import {
  hasAnswer,
  validateSurvey,
  type SurveyAnswers,
  type SurveyContext
} from '@/feedback/validate'
import TermsNote from '@/components/ui/TermsNote.vue'
import { useT, type MessageKey } from '@/i18n'
import { track } from '@/scripts/analytics'

const props = defineProps<{ context: SurveyContext }>()

const t = useT()

type ScaleKey = 'usefulness' | 'difficulty' | 'realism'
const SCALES: readonly { key: ScaleKey; label: MessageKey; low: MessageKey; high: MessageKey }[] = [
  {
    key: 'usefulness',
    label: 'この練習は役に立ちましたか',
    low: '立たなかった',
    high: 'とても役に立った'
  },
  { key: 'difficulty', label: '難しさはどうでしたか', low: 'とても易しい', high: 'とても難しい' },
  { key: 'realism', label: '実機の操作に近いと感じましたか', low: '近くない', high: 'とても近い' }
]
const ROLES: readonly { value: SurveyRole; label: MessageKey }[] = [
  { value: 'student', label: '学生' },
  { value: 'ce_under_1', label: '臨床工学技士(1 年未満)' },
  { value: 'ce_1_4', label: '臨床工学技士(1〜4 年)' },
  { value: 'ce_5_9', label: '臨床工学技士(5〜9 年)' },
  { value: 'ce_10_plus', label: '臨床工学技士(10 年以上)' },
  { value: 'other', label: 'その他の職種' }
]
const POINTS: readonly Scale[] = [1, 2, 3, 4, 5]

const answers = reactive<SurveyAnswers>({
  usefulness: null,
  difficulty: null,
  realism: null,
  role: null,
  comment: ''
})
const state = ref<'idle' | 'sending' | 'sent' | 'failed'>('idle')

// 結果を開いたときに App Check(reCAPTCHA)を始めておく
onMounted(() => {
  if (navigator.onLine)
    void import('@/firebase/client').then(module => module.getDb()).catch(() => {})
})

async function send(): Promise<void> {
  if (state.value === 'sending' || !validateSurvey(answers, props.context)) return
  state.value = 'sending'
  try {
    const { submitSurvey } = await import('@/feedback/survey')
    await submitSurvey(answers, props.context)
    state.value = 'sent'
    track('survey_submit', { sim: props.context.sim, scenario_id: props.context.scenarioId })
  } catch {
    state.value = 'failed'
  }
}
</script>

<template>
  <section
    :aria-busy="state === 'sending'"
    class="rounded-2xl border border-slate-200 p-6 group-data-offline/site:hidden"
    data-testid="pm-survey"
  >
    <h2 class="text-lg font-bold">{{ t('アンケート(任意・匿名)') }}</h2>
    <p
      v-if="state === 'sent'"
      class="mt-3 text-sm text-sim-800"
      role="status"
      data-testid="pm-survey-sent"
    >
      {{ t('ご回答ありがとうございました。改善に役立てます。') }}
    </p>
    <form v-else class="mt-4 space-y-5" @submit.prevent="send">
      <fieldset v-for="scale in SCALES" :key="scale.key" class="min-w-0">
        <legend class="text-sm font-medium">{{ t(scale.label) }}</legend>
        <div
          class="mt-2 flex items-center gap-1.5 text-xs text-slate-500 max-[380px]:gap-1 sm:gap-2"
        >
          <span class="w-14 text-right text-[11px] sm:w-20 sm:text-xs">{{ t(scale.low) }}</span>
          <label
            v-for="point in POINTS"
            :key="point"
            :class="[
              'grid size-9 cursor-pointer place-items-center rounded-full border text-sm font-medium max-[380px]:size-8',
              answers[scale.key] === point
                ? 'border-sim-600 bg-sim-600 text-white'
                : 'border-slate-300 text-slate-700 hover:border-sim-500'
            ]"
          >
            <input v-model="answers[scale.key]" type="radio" :value="point" class="sr-only" />
            {{ point }}
          </label>
          <span class="w-14 text-[11px] sm:w-20 sm:text-xs">{{ t(scale.high) }}</span>
        </div>
      </fieldset>

      <label class="block text-sm font-medium">
        {{ t('あなたについて') }}
        <select
          v-model="answers.role"
          class="mt-1 block w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2"
          data-testid="pm-survey-role"
        >
          <option :value="null">{{ t('選ばない') }}</option>
          <option v-for="role in ROLES" :key="role.value" :value="role.value">
            {{ t(role.label) }}
          </option>
        </select>
      </label>

      <label class="block text-sm font-medium">
        {{ t('ご意見・ご要望(自由記述)') }}
        <textarea
          v-model="answers.comment"
          rows="3"
          :maxlength="SURVEY_LIMITS.comment"
          class="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
          data-testid="pm-survey-comment"
        />
      </label>

      <p
        v-if="state === 'failed'"
        class="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
        role="alert"
      >
        {{ t('送れませんでした。時間をおいてもう一度お試しください。') }}
      </p>
      <TermsNote class="text-slate-500" />
      <div class="flex items-center gap-4">
        <button
          type="submit"
          class="rounded-xl bg-sim-700 px-5 py-2 font-bold text-white hover:bg-sim-800 disabled:opacity-50"
          :disabled="!hasAnswer(answers) || state === 'sending'"
          data-testid="pm-survey-submit"
        >
          {{ state === 'sending' ? t('送っています…') : t('アンケートを送る') }}
        </button>
        <span class="text-xs text-slate-500">{{ t('reCAPTCHA で保護されています。') }}</span>
      </div>
    </form>
  </section>
</template>
