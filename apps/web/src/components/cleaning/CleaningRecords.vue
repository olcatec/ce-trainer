<script setup lang="ts">
import { computed, ref } from 'vue'
import { mdiCloudCheckOutline, mdiHistory } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import CleaningLogin from '@/components/cleaning/CleaningLogin.vue'
import { t } from '@/i18n'
import { recapPoints, type Recap } from '@/sim/cleaning/recaps'
import { RUSH_VERSION, rushPoints } from '@/sim/cleaning/rush'

const props = defineProps<{
  account: boolean
  failed: boolean
  saving: boolean
  rush: boolean
  normalRecords: Recap[]
  rushRecords: Recap[]
  hasResult: boolean
}>()
const showRush = ref(props.rush)
const records = computed(() => (showRush.value ? props.rushRecords : props.normalRecords))
const date = new Intl.DateTimeFormat('ja-JP', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})
</script>
<template>
  <div class="my-3 text-xs" data-testid="save-status">
    <CleaningLogin v-if="!account && hasResult" :rush="rush" />
    <div v-if="account || failed" role="status">
      <p v-if="failed" class="text-amber-800">
        {{
          t(
            account
              ? 'ログイン記録を同期できませんでした。'
              : 'このブラウザに成績を保存できませんでした。'
          )
        }}
      </p>
      <p v-else-if="saving" class="text-sim-800">{{ t('アカウントに保存中…') }}</p>
      <p v-else-if="hasResult" class="flex items-center gap-1 font-bold text-sim-800">
        <SvgIcon :path="mdiCloudCheckOutline" :size="17" />{{ t('アカウントに結果を保存しました') }}
      </p>
    </div>
  </div>
  <section
    v-if="account && (normalRecords.length || rushRecords.length)"
    class="my-3 rounded-xl border border-slate-200 p-3 text-xs"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="flex items-center gap-1 font-bold">
        <SvgIcon :path="mdiHistory" :size="17" />{{ t('最近の記録') }}
      </h3>
      <div class="flex rounded-lg bg-slate-100 p-0.5">
        <button
          v-for="mode in [false, true]"
          :key="Number(mode)"
          :aria-pressed="showRush === mode"
          class="rounded-md px-2 py-2 aria-pressed:bg-white aria-pressed:font-bold aria-pressed:text-sim-800 aria-pressed:shadow-sm"
          @click="showRush = mode"
        >
          {{ t(mode ? '返却ラッシュ' : 'じっくりモード') }}
        </button>
      </div>
    </div>
    <ul class="mt-1 divide-y divide-slate-100 tabular-nums">
      <li
        v-for="item in records"
        :key="item.at"
        class="flex flex-wrap items-center justify-between gap-1 py-2"
      >
        <span class="text-slate-500">{{ date.format(item.at) }}</span>
        <b>{{ t('{n}台', { n: item.count }) }}</b>
        <template v-if="showRush">
          <b>{{ t(item.ms === 30000 ? '30秒' : '60秒') }}</b>
          <span>{{ t('最後の1台') }} {{ (item.rate / 10).toFixed(1) }}%</span>
          <b v-if="item.version === RUSH_VERSION" class="text-indigo-800">{{
            t('{n}点', { n: rushPoints(item.count, item.rate) })
          }}</b>
        </template>
        <template v-else>
          <b v-if="recapPoints(item) !== undefined" class="text-sim-800"
            >{{ recapPoints(item) }} pt</b
          >
          <span>{{ t('100%達成 {n} 台', { n: item.perfect }) }}</span>
          <span>{{ (item.ms / 1000).toFixed(1) }}{{ t('秒') }}</span>
        </template>
      </li>
    </ul>
    <p v-if="!records.length" class="mt-2 text-slate-500">{{ t('まだ記録がありません') }}</p>
  </section>
</template>
