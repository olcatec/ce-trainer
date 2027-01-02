<script setup lang="ts">
import { computed, ref } from 'vue'
import { mdiTrophyOutline, mdiChevronDown } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import TermsNote from '@/components/ui/TermsNote.vue'
import { t } from '@/i18n'
import type { Ranking } from '@/sim/cleaning/useRanking'

const props = defineProps<{ ranking: Ranking }>()
const { name, busy, failed, saving, configure } = props.ranking
const expanded = ref(false),
  quitting = ref(false),
  draft = ref('')
const normalized = computed(() => draft.value.normalize('NFKC').trim())
const valid = computed(
  () =>
    /^[ぁ-ゖァ-ヺー々\p{Script=Han}a-zA-Z0-9_-]{2,12}$/u.test(normalized.value) &&
    /[^0-9_-]/.test(normalized.value)
)
const score = computed(() => (!name.value ? props.ranking.offer.value?.report.points : undefined))
const checking = computed(() => !name.value && props.ranking.status.value === 'sending')
const headline = computed(() => {
  if (checking.value) return t('今回の得点を確認中…')
  if (busy.value) return t('参加設定を確認中…')
  if (failed.value) return t('ランキング設定を再確認')
  if (score.value) return t('今回の{n}点でランキングに参加', { n: score.value })
  if (!name.value) return t('返却ラッシュのランキングに参加')
  return t('ランキング参加中・{name}', { name: name.value })
})
function toggle() {
  draft.value = name.value
  quitting.value = false
  expanded.value = !expanded.value
}
async function save() {
  if (!quitting.value && !valid.value) return
  const action = quitting.value ? 'leave' : score.value ? 'joinResult' : 'join'
  if (await configure(action, normalized.value)) toggle()
}
</script>
<template>
  <section
    class="my-3 rounded-2xl border border-indigo-100 bg-indigo-50 text-sm text-indigo-950"
    data-testid="rank-settings"
  >
    <button
      type="button"
      class="flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left font-bold"
      :disabled="checking"
      :aria-label="headline"
      :aria-expanded="expanded"
      @click="toggle"
    >
      <SvgIcon :path="mdiTrophyOutline" :size="20" class="shrink-0 text-indigo-700" />
      <span role="status" class="grow">{{ headline }}</span>
      <SvgIcon :path="mdiChevronDown" :size="20" :class="expanded && 'rotate-180'" />
    </button>
    <form v-if="expanded" class="space-y-3 px-4 pb-4" @submit.prevent="save">
      <p v-if="failed" role="alert" class="text-sm text-red-800">
        {{ t(failed) }}
        <button
          type="button"
          class="p-2 font-bold underline"
          :disabled="busy"
          @click="configure('read')"
        >
          {{ t('再読み込み') }}
        </button>
      </p>
      <template v-if="quitting">
        <p>{{ t('ランキング用の名前と得点を削除します。図鑑と個人の記録は残ります。') }}</p>
        <button type="button" class="min-h-11 w-full font-bold" @click="quitting = false">
          {{ t('キャンセル') }}
        </button>
      </template>
      <template v-else>
        <p class="text-xs leading-5">
          {{
            t(
              score
                ? '今回と今後のラッシュで、拭いた位置と時刻を送って得点を検証します。操作の履歴は保存しません。今回の登録は終了後10分以内です。'
                : '参加後の60秒ラッシュから、拭いた位置と時刻を送って得点を検証します。操作の履歴は保存しません。'
            )
          }}
        </p>
        <p class="text-xs leading-5">
          {{
            t(
              '参加すると、ログインした人にニックネームと得点が表示されます。いつでも参加をやめられます。'
            )
          }}
        </p>
        <label class="block font-bold"
          >{{ t('ランキング用ニックネーム') }}
          <input
            v-model="draft"
            maxlength="24"
            autocomplete="off"
            class="mt-1 block min-h-11 w-full rounded-lg border border-indigo-200 bg-white px-3 text-base"
            aria-describedby="rank-guide"
            required
          />
        </label>
        <p id="rank-guide" class="text-xs leading-5">
          {{
            t(
              '日本語・英数字・ハイフン・下線で2〜12文字。文字を1つ以上含め、実名や所属は避けてください。'
            )
          }}
        </p>
        <p v-if="draft && !valid" class="text-xs font-bold text-red-800" role="alert">
          {{ t('使用できる文字と長さを確認してください。') }}
        </p>
        <TermsNote v-if="!name" />
      </template>
      <button
        class="min-h-11 w-full rounded-xl bg-indigo-700 p-2 font-bold text-white disabled:opacity-50"
        :disabled="busy || !!saving || (!quitting && (!valid || name === normalized))"
      >
        {{
          t(
            quitting
              ? '削除して参加をやめる'
              : name
                ? 'ニックネームを変更'
                : score
                  ? '同意して今回の得点を登録'
                  : '同意して次のプレイから参加'
          )
        }}
      </button>
      <button
        v-if="name && !quitting"
        type="button"
        class="min-h-11 w-full text-xs underline"
        :disabled="busy || !!saving"
        @click="quitting = true"
      >
        {{ t('ランキングへの参加をやめる') }}
      </button>
    </form>
  </section>
</template>
