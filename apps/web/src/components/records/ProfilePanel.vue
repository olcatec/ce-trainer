<script setup lang="ts">
/** 記録のページの上: レベル・連続日数・今日の症例(docs/specs/gamification.md) */
import { mdiCalendarStar, mdiCheckCircle, mdiFire } from '@mdi/js'
import { computed } from 'vue'
import LevelBar from '@/components/gamification/LevelBar.vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import { jstDay, previousDay } from '@/gamification/day'
import type { SimProfile, UserProfile } from '@/gamification/profileTypes'

const props = defineProps<{
  user: UserProfile
  simProfile: SimProfile
  /** 今日の症例(分からなければ null) */
  dailyCaseId: string | null
  /** 今日の症例を遊ぶページ */
  dailyHref: string | null
}>()
const t = useT()

const today = jstDay(new Date())
/** 昨日までに途切れていれば 0(今日まだ遊んでいなくても、昨日遊んでいれば続いている) */
const streak = computed(() =>
  [today, previousDay(today)].includes(props.user.streak.lastDay) ? props.user.streak.count : 0
)
const dailyDone = computed(() => props.simProfile.dailyDay === today)
</script>

<template>
  <section class="grid grid-cols-2 gap-3 md:grid-cols-[2fr_1fr_1fr]" data-testid="records-profile">
    <div class="col-span-2 rounded-2xl border border-slate-200 p-4 md:col-span-1">
      <LevelBar :xp="user.xp" />
      <p class="font-num mt-2 text-xs text-slate-500 tabular-nums">
        {{ t('合計 {xp} XP', { xp: user.xp.toLocaleString('ja-JP') }) }}
      </p>
    </div>
    <div class="rounded-2xl border border-slate-200 p-4" data-testid="records-streak">
      <p class="text-xs font-bold text-slate-500">{{ t('連続日数') }}</p>
      <p class="mt-1 flex items-center gap-1.5 text-2xl font-bold text-orange-700">
        <SvgIcon :path="mdiFire" :size="26" />
        <span class="font-num tabular-nums">{{ streak }}</span>
        <span class="text-sm">{{ t('日') }}</span>
      </p>
      <p class="mt-1 text-xs text-slate-500">
        {{ t('1 日 1 回、どれかの症例を終えると続きます') }}
      </p>
    </div>
    <div class="rounded-2xl border border-slate-200 p-4" data-testid="records-daily">
      <p class="flex items-center gap-1 text-xs font-bold text-slate-500">
        <SvgIcon :path="mdiCalendarStar" :size="16" class="text-amber-500" />
        {{ t('今日の症例') }}
      </p>
      <template v-if="dailyCaseId && dailyHref">
        <p class="font-num mt-1 text-2xl font-bold text-slate-900">{{ dailyCaseId }}</p>
        <p v-if="dailyDone" class="mt-1 flex items-center gap-1 text-xs font-bold text-brand-700">
          <SvgIcon :path="mdiCheckCircle" :size="16" />
          {{ t('今日は済みました') }}
        </p>
        <a
          v-else
          :href="dailyHref"
          class="mt-1 inline-block text-sm font-bold text-brand-700 hover:underline"
          >{{ t('挑戦する(XP ×1.5)') }}</a
        >
      </template>
      <p v-else class="mt-1 text-sm text-slate-500">—</p>
    </div>
  </section>
</template>
