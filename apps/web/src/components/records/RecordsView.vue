<script setup lang="ts">
/** ログインした人の練習の記録(症例ごとの成績と、新しい順の履歴)。記録を消せる */
import { computed, onMounted, ref, shallowRef } from 'vue'
import { loginAvailable } from '@/auth/oidc'
import { useT } from '@/i18n'
import type { Attempt } from '@/records/attempts'
import { summarizeByCase } from '@/records/summary'

const t = useT()

type State = 'loading' | 'signedOut' | 'ready' | 'failed'
const state = ref<State>('loading')
const attempts = shallowRef<Attempt[]>([])
const cases = shallowRef<Record<string, { diagnosis: string; mode: string }>>({})
const uid = ref('')
const deleting = ref(false)
const canLogin = loginAvailable()
/** 結果の画面からログインして来たとき(callback が預けた結果を記録した: 1・記録できなかった: 0) */
const savedFromResult = new URLSearchParams(location.search).get('saved')

const byCase = computed(() => summarizeByCase(attempts.value))
const label = (id: string) => cases.value[id]?.diagnosis ?? id
const date = (value: Date | null) =>
  value ? value.toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' }) : '—'

async function load(): Promise<void> {
  try {
    const [{ currentUser }, { listAttempts }] = await Promise.all([
      import('@/auth/session'),
      import('@/records/attempts')
    ])
    const user = await currentUser()
    if (!user) {
      state.value = 'signedOut'
      return
    }
    uid.value = user.uid
    const [list, response] = await Promise.all([
      listAttempts(user.uid),
      fetch('/pacemaker/cases.json')
    ])
    attempts.value = list
    cases.value = response.ok ? ((await response.json()) as typeof cases.value) : {}
    state.value = 'ready'
  } catch {
    state.value = 'failed'
  }
}

async function login(): Promise<void> {
  const { startLogin } = await import('@/auth/oidc')
  await startLogin('/records/')
}

async function removeAll(): Promise<void> {
  if (!confirm(t('記録をすべて消します。元に戻せません。よろしいですか?'))) return
  deleting.value = true
  try {
    const { deleteAllAttempts } = await import('@/records/attempts')
    await deleteAllAttempts(uid.value)
    attempts.value = []
  } finally {
    deleting.value = false
  }
}

onMounted(load)
</script>

<template>
  <div>
    <p v-if="state === 'loading'" class="text-slate-500">{{ t('読み込んでいます…') }}</p>
    <div
      v-else-if="state === 'signedOut'"
      class="rounded-2xl border border-slate-200 p-6"
      data-testid="records-signed-out"
    >
      <p>{{ t('記録を見るには、MANAMED ID でログインしてください。') }}</p>
      <p v-if="!canLogin" class="mt-2 text-sm text-slate-500">{{ t('ログインは準備中です。') }}</p>
      <button
        v-else
        type="button"
        class="mt-4 rounded-xl bg-teal-700 px-5 py-2 font-bold text-white hover:bg-teal-800"
        @click="login"
      >
        {{ t('MANAMED ID でログイン') }}
      </button>
    </div>
    <p
      v-else-if="state === 'failed'"
      class="rounded-xl bg-red-50 px-4 py-3 text-red-800"
      role="alert"
    >
      {{ t('記録を読み込めませんでした。') }}
    </p>
    <template v-else>
      <p
        v-if="savedFromResult === '1'"
        class="mb-4 rounded-xl bg-teal-50 px-4 py-3 font-medium text-teal-900"
        role="status"
        data-testid="records-saved-from-result"
      >
        {{ t('ログインしました。さきほどの結果を記録しました。') }}
      </p>
      <p
        v-else-if="savedFromResult === '0'"
        class="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-amber-900"
        role="status"
      >
        {{ t('ログインしました。さきほどの結果は記録できませんでした。') }}
      </p>
      <p v-if="attempts.length === 0" class="text-slate-600" data-testid="records-empty">
        {{ t('まだ記録がありません。ログインしたまま症例を終えると、ここに残ります。') }}
      </p>
      <template v-else>
        <h2 class="text-lg font-bold">{{ t('症例ごとの成績') }}</h2>
        <ul class="mt-3 grid gap-2 md:grid-cols-2" data-testid="records-by-case">
          <li
            v-for="item in byCase"
            :key="item.scenarioId"
            class="rounded-xl border border-slate-200 p-4"
          >
            <a
              :href="`/pacemaker/${item.scenarioId}/`"
              class="font-medium text-teal-800 hover:underline"
              >{{ label(item.scenarioId) }}</a
            >
            <p class="mt-1 text-sm text-slate-600">
              {{
                t('{count} 回・最高 {best}・前回 {last}', {
                  count: item.count,
                  best: item.best,
                  last: item.last
                })
              }}
            </p>
          </li>
        </ul>

        <h2 class="mt-10 text-lg font-bold">{{ t('履歴') }}</h2>
        <table class="mt-3 w-full text-left text-sm" data-testid="records-history">
          <thead class="border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th class="py-2 pr-3 font-medium">{{ t('日時') }}</th>
              <th class="py-2 pr-3 font-medium">{{ t('症例') }}</th>
              <th class="py-2 pr-3 font-medium">{{ t('出題') }}</th>
              <th class="py-2 font-medium">{{ t('結果') }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="attempt in attempts" :key="attempt.id">
              <td class="py-2 pr-3 whitespace-nowrap text-slate-500">
                {{ date(attempt.createdAt) }}
              </td>
              <td class="py-2 pr-3">{{ label(attempt.scenarioId) }}</td>
              <td class="py-2 pr-3 whitespace-nowrap">
                {{ attempt.mode === 'random' ? t('ランダム') : t('選んだ') }}
              </td>
              <td class="py-2 whitespace-nowrap">{{ attempt.ok }} / {{ attempt.total }}</td>
            </tr>
          </tbody>
        </table>
      </template>
      <button
        type="button"
        class="mt-10 rounded-lg border border-red-300 px-4 py-2 text-sm text-red-700 hover:bg-red-50 disabled:opacity-50"
        :disabled="deleting || attempts.length === 0"
        data-testid="records-delete"
        @click="removeAll"
      >
        {{ t('記録をすべて消す') }}
      </button>
    </template>
  </div>
</template>
