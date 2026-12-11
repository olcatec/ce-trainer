<script setup lang="ts">
/**
 * 結果の画面で、ログインしていない人にログインを促す(2026-12-11 オーナー依頼)。
 * 押すと、この結果を預けてから MANAMED ID のログインへ。戻ったら記録に残し、練習の記録のページを開く
 */
import { mdiChartLine, mdiHistory, mdiShieldAccountOutline } from '@mdi/js'
import { ref } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import type { AttemptSummary } from '@/records/attempts'
import { stashPendingAttempt } from '@/records/pendingAttempt'
import { track } from '@/scripts/analytics'

const props = defineProps<{
  summary: () => AttemptSummary
  /** 小さなリンクだけ出す(画面の下) */
  compact?: boolean
}>()
const t = useT()
const loading = ref(false)

async function login(): Promise<void> {
  loading.value = true
  stashPendingAttempt(props.summary())
  track('login_prompt_click', { placement: props.compact ? 'result_bottom' : 'result_top' })
  try {
    const { startLogin } = await import('@/auth/oidc')
    await startLogin('/records/?saved=1')
  } catch {
    loading.value = false
  }
}

const BENEFITS = [
  { icon: mdiHistory, text: 'この結果と、これからの練習の記録が残る' },
  { icon: mdiChartLine, text: '症例ごとの成績で、苦手な症例が分かる' },
  { icon: mdiShieldAccountOutline, text: '無料。受け取るのは ID だけ(氏名・メールは受け取らない)' }
] as const
</script>

<template>
  <button
    v-if="compact"
    type="button"
    class="rounded-xl px-4 py-2 font-medium text-teal-700 underline-offset-2 hover:underline disabled:opacity-60"
    :disabled="loading"
    data-testid="pm-login-prompt-link"
    @click="login"
  >
    {{ t('ログインしてこの結果を記録する') }}
  </button>
  <div
    v-else
    class="mx-6 mt-4 rounded-2xl border border-teal-200 bg-teal-50 p-5"
    data-testid="pm-login-prompt"
  >
    <p class="text-base font-bold text-teal-900">{{ t('この結果を記録に残しませんか?') }}</p>
    <ul class="mt-3 space-y-1.5">
      <li
        v-for="item in BENEFITS"
        :key="item.text"
        class="flex items-start gap-2 text-sm text-teal-900"
      >
        <SvgIcon :path="item.icon" :size="18" class="mt-0.5 shrink-0 text-teal-700" />
        {{ t(item.text) }}
      </li>
    </ul>
    <button
      type="button"
      class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 font-bold text-white shadow-sm hover:bg-teal-800 disabled:opacity-70 sm:w-auto"
      :disabled="loading"
      data-testid="pm-login-prompt-button"
      @click="login"
    >
      <span
        v-if="loading"
        class="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
        aria-hidden="true"
      ></span>
      {{ loading ? t('ログインのページへ移っています…') : t('MANAMED ID でログインして記録する') }}
    </button>
    <p class="mt-2 text-xs text-teal-800/80">
      {{ t('ログインすると、この結果を記録してから練習の記録のページを開きます。') }}
    </p>
  </div>
</template>
