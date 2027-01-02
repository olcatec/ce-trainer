<script setup lang="ts">
/**
 * 結果の画面で、ログインしていない人にログインを促す(2026-12-11 オーナー依頼)。
 * 押すと、この結果を預けてから MANAMED ID のログインへ。戻ったら記録に残し、練習の記録のページを開く
 */
import { mdiChartLine, mdiHistory } from '@mdi/js'
import { onMounted, ref } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import TermsNote from '@/components/ui/TermsNote.vue'
import { useT } from '@/i18n'
import type { AttemptSummary } from '@/records/attempts'
import { stashPendingAttempt } from '@/records/pendingAttempt'
import { track } from '@/scripts/analytics'
import { testLoginAvailable } from '@/auth/testLogin'

const props = defineProps<{
  summary: () => AttemptSummary
  /** 小さなリンクだけ出す(画面の下) */
  compact?: boolean
}>()
const t = useT()
const loading = ref(false)

/** テスト系だけ: MANAMED ID を使わずに匿名でログインして、この結果を記録する(auth/testLogin.ts) */
const testLogin = testLoginAvailable()
async function loginForTesting(): Promise<void> {
  loading.value = true
  stashPendingAttempt(props.summary())
  try {
    const [{ signInForTesting }, { savePendingAttempt }] = await Promise.all([
      import('@/auth/session'),
      import('@/records/savePending')
    ])
    const user = await signInForTesting()
    const saved = await savePendingAttempt(user.uid)
    location.assign(saved === false ? '/mypage/?saved=0' : '/mypage/?saved=1')
  } catch {
    loading.value = false
  }
}

async function login(): Promise<void> {
  loading.value = true
  stashPendingAttempt(props.summary())
  track('login_prompt_click', { placement: props.compact ? 'result_bottom' : 'result_top' })
  try {
    const { startLogin } = await import('@/auth/oidc')
    await startLogin('/mypage/?saved=1')
  } catch {
    loading.value = false
  }
}

// ログインして戻ったページは、この結果を記録するのに App Check(reCAPTCHA)のトークンが要る。
// 準備に数秒かかるので、この欄を出している間に取っておく(トークンは次のページでも使える。firebase/app.ts)
onMounted(() => {
  if (props.compact || !navigator.onLine) return
  const warm = () =>
    void import('@/firebase/app').then(module => module.warmAppCheck()).catch(() => {})
  if ('requestIdleCallback' in window) requestIdleCallback(warm, { timeout: 3000 })
  else setTimeout(warm, 1500)
})

const BENEFITS = [
  { icon: mdiHistory, text: 'この結果と、これからの練習の記録が残る' },
  { icon: mdiChartLine, text: '症例ごとの成績で、苦手な症例が分かる' }
] as const
</script>

<template>
  <button
    v-if="compact"
    type="button"
    class="rounded-xl px-4 py-2 font-medium text-sim-700 underline-offset-2 hover:underline disabled:opacity-60 group-data-offline/site:hidden"
    :disabled="loading"
    data-testid="pm-login-prompt-link"
    @click="login"
  >
    {{ t('ログインしてこの結果を記録する') }}
  </button>
  <div
    v-else
    class="mx-6 mt-4 rounded-2xl border border-sim-200 bg-sim-50 p-5 group-data-offline/site:hidden"
    data-testid="pm-login-prompt"
  >
    <ul class="space-y-1.5">
      <li
        v-for="item in BENEFITS"
        :key="item.text"
        class="flex items-start gap-2 text-sm text-sim-900"
      >
        <SvgIcon :path="item.icon" :size="18" class="mt-0.5 shrink-0 text-sim-700" />
        {{ t(item.text) }}
      </li>
    </ul>
    <button
      type="button"
      class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sim-700 px-5 py-3 font-bold text-white shadow-sm hover:bg-sim-800 disabled:opacity-70 sm:w-auto"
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
    <button
      v-if="testLogin"
      type="button"
      class="mt-2 ml-0 rounded-xl border border-dashed border-amber-500 px-4 py-2 text-sm font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-70 sm:ml-2"
      :disabled="loading"
      data-testid="pm-test-login-button"
      @click="loginForTesting"
    >
      {{ t('テスト用ログインで記録する(テスト系だけ)') }}
    </button>
    <p class="mt-2 text-xs text-sim-800/80">
      {{ t('ログインすると、この結果を記録してからマイページを開きます。') }}
    </p>
    <TermsNote class="mt-1 text-sim-800/80" />
  </div>
</template>
