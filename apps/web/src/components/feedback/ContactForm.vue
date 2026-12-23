<script setup lang="ts">
/** お問い合わせのフォーム。Firestore に直接書く(App Check つき)。送ると運営の Google Chat に知らせが届く */
import { onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { validateInquiry, type InquiryError, type InquiryInput } from '@/feedback/validate'
import { INQUIRY_LIMITS, type InquiryCategory } from '@/feedback/limits'
import { useT, type MessageKey } from '@/i18n'
import { track } from '@/scripts/analytics'

const props = defineProps<{ appRequest?: boolean }>()
const t = useT()
const _requiredBadge =
  'ml-2 inline-block rounded bg-red-700 px-2 py-0.5 align-middle text-xs font-bold text-white'
const _optionalBadge =
  'ml-2 inline-block rounded border border-slate-400 px-2 py-px align-middle text-xs font-bold text-slate-600'
/** リクエストの入力欄は、項目の境目が分かるように、項目名の帯を付けた枠で囲む */
const _label = props.appRequest
  ? 'block overflow-hidden rounded-xl border border-blue-300 bg-white'
  : 'block text-sm font-medium'
const _head = props.appRequest
  ? 'block bg-blue-100 px-4 py-3 font-bold text-blue-950 sm:px-5 lg:text-lg'
  : ''
const _body = props.appRequest ? 'block px-4 pt-3 pb-5 sm:px-5' : 'block'
const _hint = 'mb-2 block text-sm leading-6 font-normal text-slate-600'
/** 入力欄の並び。リクエストでは、いちばん聞きたい「希望するアプリ」を先に置く */
const _fields = props.appRequest
  ? (['message', 'email', 'name'] as const)
  : (['name', 'email', 'message'] as const)

const CATEGORIES: readonly { value: InquiryCategory; label: MessageKey }[] = [
  { value: 'bug', label: '不具合' },
  { value: 'model', label: 'モデル・症例の誤り' },
  { value: 'request', label: 'ご要望' },
  { value: 'other', label: 'その他' }
]

const form = reactive<InquiryInput>({
  category: props.appRequest ? 'request' : 'bug',
  name: '',
  email: '',
  message: '',
  page: ''
})
const agreed = ref(false)
/** ボット避けの隠し欄。人には見えない。埋まっていたら送らない */
const trap = ref('')
const errors = ref<InquiryError[]>([])
const state = ref<'idle' | 'sending' | 'sent' | 'failed'>('idle')
const online = ref(true)

watch(
  () => form.name,
  () => {
    if (props.appRequest) agreed.value = false
  }
)

function _updateConnection(): void {
  online.value = navigator.onLine
  // 通信できるようになったら App Check(reCAPTCHA)を始めておく(ページでの操作を見てボットかを判定するため)
  if (online.value) void import('@/firebase/client').then(module => module.getDb()).catch(() => {})
}

async function send(): Promise<void> {
  if (!online.value) return
  form.page = props.appRequest
    ? '/request/'
    : (new URLSearchParams(location.search)
        .get('from')
        ?.split('#')[0]
        ?.slice(0, INQUIRY_LIMITS.page) ?? '')
  const input = { ...form }
  if (props.appRequest && input.name.trim()) input.page = '/request/#credit'
  errors.value = validateInquiry(input)
  if (errors.value.length > 0 || !agreed.value || state.value === 'sending') return
  if (trap.value) {
    state.value = 'sent'
    return
  }
  state.value = 'sending'
  try {
    const { submitInquiry } = await import('@/feedback/inquiry')
    await submitInquiry(input)
    state.value = 'sent'
    track('inquiry_submit', { category: form.category })
  } catch {
    state.value = 'failed'
  }
}

onMounted(() => {
  _updateConnection()
  window.addEventListener('online', _updateConnection)
  window.addEventListener('offline', _updateConnection)
})
onBeforeUnmount(() => {
  window.removeEventListener('online', _updateConnection)
  window.removeEventListener('offline', _updateConnection)
})

const invalid = (field: InquiryError) => errors.value.includes(field)
const inputClass = [
  'mt-1 block w-full rounded-lg border px-3 py-2 focus:outline-none focus:ring-2',
  props.appRequest
    ? 'border-slate-400 text-base focus:border-blue-700 focus:ring-blue-700/20'
    : 'border-slate-300 focus:border-teal-600 focus:ring-teal-600/20'
]
</script>

<template>
  <div
    v-if="state === 'sent'"
    :class="
      appRequest
        ? 'border-blue-200 bg-blue-50 text-blue-950'
        : 'border-teal-200 bg-teal-50 text-teal-900'
    "
    class="rounded-2xl border p-6"
    role="status"
    data-testid="contact-sent"
  >
    <p class="font-bold">
      {{ appRequest ? t('リクエストを受け付けました。') : t('お問い合わせを受け付けました。') }}
    </p>
    <p class="mt-2 text-sm">
      {{ t('内容を確かめて、必要に応じてメールでお返事します。') }}
    </p>
  </div>

  <form v-else class="space-y-5" novalidate data-testid="contact-form" @submit.prevent="send">
    <fieldset v-if="!appRequest">
      <legend class="text-sm font-medium">{{ t('種類') }}</legend>
      <div class="mt-2 flex flex-wrap gap-2">
        <label
          v-for="item in CATEGORIES"
          :key="item.value"
          :class="[
            'cursor-pointer rounded-full border px-3 py-1.5 text-sm',
            form.category === item.value
              ? 'border-teal-600 bg-teal-50 text-teal-900'
              : 'border-slate-300 text-slate-700'
          ]"
        >
          <input v-model="form.category" type="radio" :value="item.value" class="sr-only" />
          {{ t(item.label) }}
        </label>
      </div>
    </fieldset>

    <template v-for="field in _fields" :key="field">
      <label v-if="field === 'name'" :id="appRequest ? 'credit' : undefined" :class="_label">
        <span :class="_head">
          {{ appRequest ? t('発案者として掲載する名前') : t('お名前(任意)') }}
          <span v-if="appRequest" :class="_optionalBadge">{{ t('任意') }}</span>
        </span>
        <span :class="_body">
          <span v-if="appRequest" :class="_hint">
            {{
              t(
                '採用された場合、ここに入力した名前を発案者として公開します。ニックネームでも構いません。匿名を希望する場合は空欄にしてください。'
              )
            }}
          </span>
          <input
            v-model="form.name"
            type="text"
            :autocomplete="appRequest ? 'off' : 'name'"
            :maxlength="INQUIRY_LIMITS.name"
            :class="inputClass"
            data-testid="contact-name"
          />
        </span>
      </label>
      <label v-else-if="field === 'email'" :class="_label">
        <span :class="_head">
          {{ appRequest ? t('メールアドレス') : t('メールアドレス(お返事の宛先)') }}
          <span v-if="appRequest" :class="_requiredBadge">{{ t('必須') }}</span>
        </span>
        <span :class="_body">
          <span v-if="appRequest" :class="_hint">
            {{ t('アドレスは公開されません。こちらからの連絡が必要な場合にのみ使用します。') }}
          </span>
          <input
            v-model="form.email"
            type="email"
            autocomplete="email"
            required
            :maxlength="INQUIRY_LIMITS.email"
            :class="[inputClass, invalid('email') ? 'border-red-500' : '']"
            :aria-invalid="invalid('email')"
            data-testid="contact-email"
          />
          <span v-if="invalid('email')" class="mt-1 block text-xs text-red-700">
            {{ t('メールアドレスを確かめてください。') }}
          </span>
        </span>
      </label>
      <label v-else :class="_label">
        <span :class="_head">
          {{ appRequest ? t('希望するアプリや機能') : t('内容') }}
          <span v-if="appRequest" :class="_requiredBadge">{{ t('必須') }}</span>
        </span>
        <span :class="_body">
          <span v-if="appRequest" :class="_hint">
            {{
              t(
                '例：医療機器の貸出先を探すのに時間がかかります。管理番号を入力すると、貸出先の病棟と返却予定日がわかるアプリがほしい。'
              )
            }}
            <br />
            {{ t('例：人工心肺の操作手順を、スマホで繰り返し練習できるアプリがほしい。') }}
          </span>
          <textarea
            v-model="form.message"
            :rows="appRequest ? 5 : 7"
            required
            :maxlength="INQUIRY_LIMITS.message"
            :class="[inputClass, invalid('message') ? 'border-red-500' : '']"
            :aria-invalid="invalid('message')"
            data-testid="contact-message"
          />
          <span v-if="invalid('message')" class="mt-1 block text-xs text-red-700">
            {{ t('内容を入力してください。') }}
          </span>
        </span>
      </label>
    </template>

    <label class="sr-only" aria-hidden="true">
      website
      <input v-model="trap" type="text" tabindex="-1" autocomplete="off" />
    </label>

    <label class="flex items-start gap-2 text-sm">
      <input
        v-model="agreed"
        type="checkbox"
        :class="{ 'accent-blue-950': appRequest }"
        class="mt-1"
        data-testid="contact-agree"
      />
      <span>
        {{
          appRequest && form.name.trim()
            ? t('個人情報の取り扱いと、採用時に入力した発案者名が公開されることに同意します。')
            : appRequest
              ? t('プライバシーポリシーに同意して送ります。')
              : t('「このサイトについて」の個人情報の取り扱いに同意して送ります。')
        }}
        <a
          :href="appRequest ? '/privacy/' : '/about/#privacy'"
          :class="appRequest ? 'text-blue-700' : 'text-teal-700'"
          class="underline"
          target="_blank"
          >{{ t('個人情報の取り扱い') }}</a
        >
      </span>
    </label>

    <p
      v-if="!online"
      class="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950"
      role="status"
      data-testid="contact-offline"
    >
      {{
        t('オフラインのため送れません。この画面を開いたまま通信が戻ると、入力した内容を送れます。')
      }}
    </p>
    <p
      v-else-if="state === 'failed'"
      class="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
      role="alert"
    >
      {{ t('送れませんでした。時間をおいてもう一度お試しください。') }}
    </p>

    <button
      type="submit"
      :class="
        appRequest
          ? 'w-full bg-blue-950 py-3.5 hover:bg-blue-900'
          : 'bg-teal-700 py-2.5 hover:bg-teal-800'
      "
      class="rounded-xl px-6 font-bold text-white disabled:opacity-50"
      :disabled="!online || !agreed || state === 'sending'"
      data-testid="contact-submit"
    >
      {{
        state === 'sending' ? t('送っています…') : appRequest ? t('リクエストを送る') : t('送る')
      }}
    </button>
    <p class="text-xs text-slate-500">
      {{
        t(
          'このフォームは reCAPTCHA で保護されています(Google のプライバシーポリシーと利用規約が適用されます)。'
        )
      }}
    </p>
  </form>
</template>
