<script setup lang="ts">
import { ref } from 'vue'
import { mdiArrowRight, mdiAccountCircleOutline } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import TermsNote from '@/components/ui/TermsNote.vue'
import { loginAvailable, startLogin } from '@/auth/oidc'
import { t } from '@/i18n'

const props = defineProps<{ rush?: boolean; standings?: boolean }>()
const _available = loginAvailable() && import.meta.env.PUBLIC_CLEANING_BROWSER_ONLY !== '1'
const _loading = ref(false)
const _error = ref(false)

async function _login() {
  if (_loading.value) return
  _loading.value = true
  _error.value = false
  try {
    await startLogin(props.standings ? '/cleaning/#ranking' : '/cleaning/')
  } catch {
    _error.value = true
    _loading.value = false
  }
}
</script>
<template>
  <section
    v-if="_available"
    :data-testid="standings ? 'ranking-login' : 'result-login'"
    class="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-center text-ink-950 group-data-offline/site:hidden"
  >
    <h3 class="text-sm font-bold">
      {{
        t(
          standings
            ? 'ログインして週間・歴代ランキングを見る'
            : rush
              ? '自己ベストと直近5回の成績を残そう'
              : 'ピカピカ図鑑と清拭記録を残そう'
        )
      }}
    </h3>
    <p class="mt-1 text-xs text-slate-700" id="cleaning-login-note">
      {{
        t(
          standings
            ? 'ランキングに参加しなくても、上位10人の記録を確認できます。'
            : rush
              ? 'ログインすると、次のプレイから保存してランキングに参加できます。'
              : 'ログインすると、次のプレイから保存できます。'
        )
      }}
    </p>
    <button
      type="button"
      aria-describedby="cleaning-login-note"
      class="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-300 px-2 text-sm font-bold text-amber-950 hover:bg-amber-200 disabled:opacity-60"
      :disabled="_loading"
      @click="_login"
    >
      <SvgIcon :path="mdiAccountCircleOutline" :size="20" />
      {{ t(_loading ? 'ログインしています…' : 'MANAMED ID でログイン') }}
      <SvgIcon :path="mdiArrowRight" :size="18" />
    </button>
    <TermsNote class="mt-2 text-slate-700" />
    <p v-if="_error" role="alert" class="mt-2 text-rose-800">
      {{ t('ログインできませんでした。') }}
    </p>
  </section>
</template>
