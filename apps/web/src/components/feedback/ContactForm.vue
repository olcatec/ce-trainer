<script setup lang="ts">
/** お問い合わせのフォーム。Firestore に直接書く(App Check つき)。送ると運営の Google Chat に知らせが届く */
import { onMounted, reactive, ref, watch } from 'vue'
import { validateInquiry, type InquiryError, type InquiryInput } from '@/feedback/validate'
import { INQUIRY_LIMITS, type InquiryCategory } from '@/feedback/limits'
import { useT, type MessageKey } from '@/i18n'
import { track } from '@/scripts/analytics'

const props = defineProps<{ appRequest?: boolean }>()
const t = useT()
const _requiredBadge =
  'ml-2 inline-block rounded bg-red-700 px-2 py-0.5 align-middle text-xs font-bold text-white'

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

watch(
  () => form.name,
  () => {
    if (props.appRequest) agreed.value = false
  }
)

// 開いたときに App Check(reCAPTCHA)を始めておく(ページでの操作を見てボットかを判定するため)
onMounted(() => void import('@/firebase/client').then(module => module.getDb()).catch(() => {}))

async function send(): Promise<void> {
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

const invalid = (field: InquiryError) => errors.value.includes(field)
const inputClass =
  'mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20'
</script>

<template>
  <div
    v-if="state === 'sent'"
    class="rounded-2xl border border-teal-200 bg-teal-50 p-6"
    role="status"
    data-testid="contact-sent"
  >
    <p class="font-bold text-teal-900">
      {{ appRequest ? t('リクエストを受け付けました。') : t('お問い合わせを受け付けました。') }}
    </p>
    <p class="mt-2 text-sm text-teal-900">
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

    <label :id="appRequest ? 'credit' : undefined" class="block text-sm font-medium">
      {{ appRequest ? t('発案者として掲載する名前(任意)') : t('お名前(任意)') }}
      <span
        v-if="appRequest"
        class="my-2 block rounded-lg border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-sm leading-6 font-normal text-amber-950"
      >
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
    </label>

    <label class="block text-sm font-medium">
      {{ appRequest ? t('メールアドレス') : t('メールアドレス(お返事の宛先)') }}
      <span v-if="appRequest" :class="_requiredBadge">{{ t('必須') }}</span>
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
    </label>

    <label class="block text-sm font-medium">
      {{ appRequest ? t('希望するアプリや機能') : t('内容') }}
      <span v-if="appRequest" :class="_requiredBadge">{{ t('必須') }}</span>
      <span v-if="appRequest" class="mt-1 block text-xs font-normal leading-5 text-slate-600">
        {{
          t(
            '例：医療機器の貸出先を探すのに時間がかかります。管理番号を入力すると、貸出先の病棟と返却予定日がわかるアプリがほしいです。'
          )
        }}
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
    </label>

    <label class="sr-only" aria-hidden="true">
      website
      <input v-model="trap" type="text" tabindex="-1" autocomplete="off" />
    </label>

    <label class="flex items-start gap-2 text-sm">
      <input v-model="agreed" type="checkbox" class="mt-1" data-testid="contact-agree" />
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
          class="text-teal-700 underline"
          target="_blank"
          >{{ t('個人情報の取り扱い') }}</a
        >
      </span>
    </label>

    <p
      v-if="state === 'failed'"
      class="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
      role="alert"
    >
      {{ t('送れませんでした。時間をおいてもう一度お試しください。') }}
    </p>

    <button
      type="submit"
      :class="{ 'w-full sm:py-3.5': appRequest }"
      class="rounded-xl bg-teal-700 px-6 py-2.5 font-bold text-white hover:bg-teal-800 disabled:opacity-50"
      :disabled="!agreed || state === 'sending'"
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
