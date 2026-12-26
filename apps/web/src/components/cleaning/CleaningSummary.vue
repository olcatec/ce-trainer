<script setup lang="ts">
import { computed } from 'vue'
import CleaningResultHero from '@/components/cleaning/CleaningResultHero.vue'
import { t } from '@/i18n'
import { unitName, REWARDS, RARE } from '@/sim/cleaning/devices'
import { coverage } from '@/sim/cleaning/gamification'
import CleaningTipSource from '@/components/cleaning/CleaningTipSource.vue'
import type { Result } from '@/sim/cleaning/results'
import { AGENTS, STAIN_LABELS } from '@/sim/cleaning/soil'
import { FACE_LABELS } from '@/sim/cleaning/faces'

const props = defineProps<{ history: Result[]; finished: number }>()
const rewards = computed(() => Object.entries(REWARDS).filter(([n]) => Number(n) <= props.finished))
const best = computed(() => props.history.reduce((n, item) => Math.max(n, item.combo), 0))
const perfect = computed(() => props.history.filter(item => !item.remaining).length)
const points = computed(() => props.history.reduce((total, r) => total + r.score.points, 0))
const average = computed(() =>
  Math.floor(
    props.history.reduce((sum, r) => sum + coverage(r), 0) / Math.max(1, props.history.length)
  )
)
const stats = computed(() => [
  { label: t('清拭台数'), value: t('{n}台', { n: props.history.length }) },
  { label: t('100%達成'), value: t('{n}台', { n: perfect.value }) },
  {
    label: t('作業時間'),
    value: (props.history.reduce((ms, item) => ms + item.elapsedMs, 0) / 1000).toFixed(1) + t('秒')
  }
])
</script>
<template>
  <CleaningResultHero
    v-if="history.length"
    :key="history.length"
    :points="points || average"
    :percent="!points"
    :stats="stats"
    :title="t(perfect === history.length ? '全台パーフェクト！' : '清拭おつかれさまでした！')"
  >
    <p class="mt-3 text-xs font-bold text-sim-100" data-testid="streak-best">
      {{ t('最長 {n} 台連続', { n: best }) }} ·
      {{
        points ? t('平均拭き取り率') + ' ' + (average / 10).toFixed(1) + '%' : t('合計') + ' 0 pt'
      }}
    </p>
  </CleaningResultHero>
  <p v-else class="rounded-xl bg-sim-50 p-4 text-sm text-sim-900">
    {{ t('今回はまだ確定した台がありません。') }}
  </p>
  <slot />
  <div v-if="history.length" class="mt-3">
    <div class="rounded-xl bg-sim-50 p-3 text-sim-900">
      <strong class="text-xs">{{ t('累計仕上げ') }} {{ t('{n}台', { n: finished }) }}</strong>
      <p class="mt-1 text-xs">{{ t('95%以上で重点箇所の縁も拭けた機器が対象です。') }}</p>
      <p class="mt-1 text-xs">
        {{ t('3台連続で仕上げるたびに、次の1台はクロスの拭ける範囲が広がります。') }}
      </p>
      <ul class="mt-2 space-y-1 text-xs">
        <li v-for="[n, label] in rewards" :key="n">{{ t(label) }}</li>
      </ul>
    </div>
    <details
      v-for="(item, i) in history"
      :key="i"
      class="border-b border-slate-200 py-3 text-xs sm:text-sm"
    >
      <summary class="cursor-pointer font-bold">
        {{ i + 1 }}. {{ t(unitName(item.device, item.unit)) }} ·
        {{ (coverage(item) / 10).toFixed(1) }}% · {{ (item.elapsedMs / 1000).toFixed(1)
        }}{{ t('秒') }} · {{ item.score.points }} pt
      </summary>
      <div class="mt-2 flex flex-wrap gap-1 text-[11px] font-bold">
        <span
          v-if="item.device === RARE"
          class="rounded-full bg-fuchsia-100 px-2 text-fuchsia-900"
          >{{ t('レア機器') }}</span
        >
        <span v-if="!item.remaining" class="rounded-full bg-amber-100 px-2 text-amber-900">{{
          t('パーフェクト！')
        }}</span>
        <span v-if="item.combo" class="rounded-full bg-sim-100 px-2 text-sim-900">{{
          t('{n}台連続', { n: item.combo })
        }}</span>
        <span v-if="item.boosted" class="rounded-full bg-amber-100 px-2 text-amber-900">{{
          t('ワイドボーナス')
        }}</span>
      </div>
      <span
        v-if="item.added || item.best"
        class="mt-1 inline-block text-xs font-bold text-sim-800"
        >{{ item.added ? t('図鑑に登録') : t('自己ベスト') }}</span
      >
      <dl
        :aria-label="t('面ごとの拭き取り率')"
        class="mt-3 grid grid-flow-col auto-cols-fr gap-1 text-center text-[11px] sm:text-xs"
      >
        <div v-for="side in item.faces" :key="side.face" class="rounded-lg bg-slate-50 py-2">
          <dt class="text-slate-600">{{ t(FACE_LABELS[side.face]) }}</dt>
          <dd class="mt-1 font-bold tabular-nums text-sim-800">
            {{ (side.rate / 10).toFixed(1) }}%
          </dd>
        </div>
      </dl>
      <p class="mt-3 text-xs font-bold">{{ t('使用した清掃剤') }}</p>
      <ul class="mt-1 divide-y divide-slate-100 text-xs text-slate-600">
        <li
          v-for="(entry, n) in item.treatments"
          :key="n"
          class="flex flex-wrap items-center justify-between gap-1 py-1"
        >
          <span>{{ t(entry.panel) }}</span><span
            >{{ t(STAIN_LABELS[entry.stain]) }} · {{ t(AGENTS[entry.agent]!) }}</span
          >
        </li>
      </ul>
      <CleaningTipSource :tip="item.tip" />
    </details>
  </div>
</template>
