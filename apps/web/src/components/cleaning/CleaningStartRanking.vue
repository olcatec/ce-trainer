<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { mdiChevronRight, mdiClose, mdiTrophy } from '@mdi/js'
import { getAuthInstance, maybeSignedIn } from '@/auth/session'
import CleaningLogin from '@/components/cleaning/CleaningLogin.vue'
import CleaningStandings from '@/components/cleaning/CleaningStandings.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { useStandings } from '@/sim/cleaning/useStandings'

defineProps<{ disabled: boolean }>()
const _dialog = ref<HTMLDialogElement>()
const _phase = ref<'loading' | 'guest' | 'offline' | 'error' | 'ready'>('loading')
const _session = shallowRef<{ uid: string; standings: ReturnType<typeof useStandings> }>()
let _unsubscribe: (() => void) | undefined
let _revision = 0

function _clear() {
  _revision++
  _unsubscribe?.()
  _unsubscribe = undefined
  _session.value = undefined
  _phase.value = 'loading'
}

async function _check() {
  if (!_dialog.value?.open) return
  _clear()
  if (!navigator.onLine) {
    _phase.value = 'offline'
    return
  }
  if (!maybeSignedIn() && location.hash !== '#ranking') {
    _phase.value = 'guest'
    return
  }
  const revision = _revision
  try {
    const auth = await getAuthInstance()
    if (revision !== _revision) return
    _unsubscribe = auth.onAuthStateChanged(user => {
      if (revision !== _revision) return
      if (!user?.providerData.some(provider => provider.providerId === 'oidc.manamed')) {
        _session.value = undefined
        _phase.value = 'guest'
        return
      }
      const standings = useStandings(async request => {
        const { rankCall } = await import('@/sim/cleaning/rankClient')
        return rankCall(user.uid, request)
      })
      _session.value = { uid: user.uid, standings }
      _phase.value = 'ready'
    })
  } catch {
    if (revision === _revision) _phase.value = 'error'
  }
}

function _connectionChanged() {
  void _check()
}

function _open() {
  _dialog.value?.showModal()
  void _check()
}

onMounted(() => {
  window.addEventListener('online', _connectionChanged)
  window.addEventListener('offline', _connectionChanged)
  if (location.hash === '#ranking') {
    _open()
    history.replaceState(history.state, '', location.pathname + location.search)
  }
})
onUnmounted(() => {
  _clear()
  window.removeEventListener('online', _connectionChanged)
  window.removeEventListener('offline', _connectionChanged)
})
</script>

<template>
  <button
    type="button"
    data-testid="start-ranking"
    aria-haspopup="dialog"
    :disabled="disabled"
    class="col-span-full flex min-h-11 items-center justify-center gap-2 justify-self-center rounded-full border-2 border-yellow-200 bg-ink-800 px-4 text-sm font-bold text-white shadow-[0_4px_0_#073684] transition-transform enabled:hover:-translate-y-1 focus-visible:outline-4 focus-visible:outline-offset-4 enabled:active:translate-y-1 sm:px-6 md:text-base"
    @click="_open"
  >
    <SvgIcon :path="mdiTrophy" :size="20" class="text-yellow-300" />
    {{ t('週間・歴代ランキングを見る') }}
    <SvgIcon :path="mdiChevronRight" :size="20" />
  </button>
  <dialog
    ref="_dialog"
    aria-labelledby="start-ranking-title"
    class="m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-3xl bg-white text-left text-ink-950 shadow-2xl backdrop:bg-ink-950/60 backdrop:backdrop-blur-sm open:flex open:flex-col"
    @click.self="_dialog?.close()"
    @close="_clear"
  >
    <header class="flex shrink-0 items-center gap-2 bg-ink-800 px-3 py-2 text-white sm:px-5">
      <SvgIcon :path="mdiTrophy" class="text-yellow-300" />
      <h2 id="start-ranking-title" class="grow font-bold sm:text-lg">
        {{ t('返却ラッシュランキング') }}
      </h2>
      <button
        type="button"
        :aria-label="t('閉じる')"
        class="grid size-11 shrink-0 place-items-center rounded-full hover:bg-white/15"
        @click="_dialog?.close()"
      >
        <SvgIcon :path="mdiClose" />
      </button>
    </header>
    <div class="min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5">
      <CleaningStandings
        v-if="_session"
        :key="_session.uid"
        :standings="_session.standings"
        initial="weekly"
      />
      <CleaningLogin v-else-if="_phase === 'guest'" standings />
      <div v-else-if="_phase === 'error'" role="alert" class="p-3 text-center text-sm">
        {{ t('ログイン状態を確認できませんでした。') }}
        <button
          class="mt-3 min-h-11 w-full rounded-xl bg-sim-700 font-bold text-white"
          @click="_check"
        >
          {{ t('再読み込み') }}
        </button>
      </div>
      <p v-else role="status" class="py-5 text-center text-sm">
        {{
          t(
            _phase === 'offline'
              ? 'オフラインです。接続するとランキングを確認できます。'
              : '読み込み中…'
          )
        }}
      </p>
    </div>
  </dialog>
</template>
