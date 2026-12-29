<script setup lang="ts">
import { computed } from 'vue'
import { mdiTrophy, mdiCheckCircle, mdiLockOutline, mdiLayersTriple, mdiMedal } from '@mdi/js'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { t } from '@/i18n'
import { GEAR } from '@/sim/cleaning/devices'
import { RANKS, rankAt } from '@/sim/cleaning/collection'
const props = defineProps<{ count: number; longest: number }>()
const rank = computed(() => rankAt(props.count))
const colors = [
  'text-sim-500',
  'text-sky-500',
  'text-amber-500',
  'text-purple-400',
  'text-rose-400'
]
</script>
<template>
  <div
    class="rounded-2xl bg-linear-to-br from-ink-950 via-ink-900 to-sim-900 mb-3 p-3.5 text-white sm:p-5"
  >
    <div class="flex items-center gap-3">
      <span
        class="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-200/30 bg-amber-200/10 text-amber-300 sm:size-12"
        ><SvgIcon :path="mdiTrophy" :size="26"
      /></span>
      <div class="flex-1">
        <b data-testid="rank" class="text-sm sm:text-lg">{{
          t('Lv.{level} {title}', { level: rank.level, title: t(rank.title) })
        }}</b>
        <p class="mt-0.5 text-[11px] text-sim-200">
          {{ rank.next ? t('あと{n}台で昇格', { n: rank.next - count }) : t('最高レベル') }}
        </p>
      </div>
      <div class="text-right">
        <p class="text-[10px] text-slate-300">{{ t('じっくりモードの累計') }}</p>
        <strong class="text-lg tabular-nums sm:text-xl" data-testid="total-finished">{{
          t('{n}台', { n: count })
        }}</strong>
      </div>
    </div>
    <svg
      viewBox="0 0 100 4"
      preserveAspectRatio="none"
      aria-hidden="true"
      class="my-3 block h-1.5 w-full rounded-full bg-white/15"
    >
      <rect :width="rank.progress" height="4" class="fill-sim-300" />
    </svg>
    <div class="flex items-center gap-2 text-[11px] text-slate-200 sm:text-xs">
      <span class="ml-auto">{{ t('最長連続') }}</span><strong>{{
        t('{n}台', { n: longest })
      }}</strong>
    </div>
  </div>

  <div class="grid gap-4 sm:grid-cols-2">
    <section>
      <h3 class="mb-2 text-sm font-bold">{{ t('道具') }}</h3>
      <ul class="divide-y divide-slate-100 rounded-xl border border-slate-200 p-2">
        <li
          v-for="(gear, i) in GEAR"
          :key="gear.name"
          class="flex items-center gap-2 px-1 py-2.5 text-xs"
          :data-unlocked="gear.at <= count"
        >
          <SvgIcon
            :path="mdiLayersTriple"
            :size="23"
            :class="gear.at <= count ? colors[i] : 'text-slate-300'"
          />
          <div class="flex-1">
            <div class="flex justify-between gap-2">
              <b>{{ t(gear.name) }}</b>
              <span
                class="text-[11px]"
                :class="gear.at <= count ? 'text-sim-700' : 'text-slate-500'"
                >{{
                  gear.at <= count ? t('獲得済み') : t('あと{n}台', { n: gear.at - count })
                }}</span
              >
            </div>
            <p class="mt-1 text-[11px] text-slate-600">{{ t(gear.detail) }}</p>
          </div>
        </li>
      </ul>
    </section>
    <section>
      <h3 class="mb-2 text-sm font-bold">{{ t('称号一覧') }}</h3>
      <ol class="space-y-1 text-xs">
        <li
          v-for="([at, name], i) of RANKS"
          :key="name"
          class="flex items-center gap-2 rounded-lg p-2"
          :class="at <= count ? 'bg-sim-50 text-sim-900' : 'bg-slate-50 text-slate-600'"
        >
          <SvgIcon :path="at <= count ? mdiMedal : mdiLockOutline" :size="16" />
          <b>{{ t('Lv.{level} {title}', { level: i + 1, title: t(name) }) }}</b>
          <SvgIcon v-if="at <= count" :path="mdiCheckCircle" :size="16" class="ml-auto" />
          <span v-else class="ml-auto text-[10px]">{{ t('{n}台で解放', { n: at }) }}</span>
        </li>
      </ol>
    </section>
  </div>
</template>
