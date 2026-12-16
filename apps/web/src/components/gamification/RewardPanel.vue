<script setup lang="ts">
/**
 * 記録した後に、この回で増えた XP・レベル・連続日数・新しいバッジを出す(ログインした人だけ。docs/specs/gamification.md)
 */
import { mdiFire, mdiPartyPopper } from '@mdi/js'
import { computed } from 'vue'
import SvgIcon from '@/components/ui/SvgIcon.vue'
import { useT } from '@/i18n'
import { badgeLabel, findBadge } from '@/gamification/badgeCatalog'
import { titleOf } from '@/gamification/level'
import type { ProgressOutcome } from '@/gamification/progress'
import LevelBar from './LevelBar.vue'

const props = defineProps<{ outcome: ProgressOutcome }>()
const t = useT()

const badges = computed(() =>
  props.outcome.newBadges.flatMap(id => {
    const def = findBadge(id)
    return def ? [{ id, icon: def.icon, label: badgeLabel(def, t) }] : []
  })
)
const levelUp = computed(() => props.outcome.levelAfter > props.outcome.levelBefore)
</script>

<template>
  <section
    class="rounded-2xl border border-teal-200 bg-teal-50/50 p-4"
    data-testid="reward-panel"
    :data-xp="outcome.xp.total"
  >
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <span class="font-num text-2xl font-bold text-teal-800 tabular-nums"
        >+{{ outcome.xp.total }} XP</span
      >
      <span class="flex flex-wrap gap-1.5 text-xs">
        <span
          v-if="outcome.xp.daily"
          class="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-900"
          >{{ t('今日の症例 ×1.5') }}</span
        >
        <span
          v-if="outcome.xp.repeat"
          class="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600"
          >{{ t('同じ日の 3 回目から ×0.5') }}</span
        >
        <span
          v-if="outcome.xp.starBonus > 0"
          class="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-900"
          >{{ t('新しい星 +{xp}', { xp: outcome.xp.starBonus }) }}</span
        >
      </span>
      <span
        class="ml-auto inline-flex items-center gap-1 text-sm font-bold text-orange-700"
        data-testid="reward-streak"
      >
        <SvgIcon :path="mdiFire" :size="18" />
        {{ t('{days} 日連続', { days: outcome.streak }) }}
      </span>
    </div>
    <p
      v-if="levelUp"
      class="mt-3 flex items-center gap-2 rounded-xl bg-white px-3 py-2 font-bold text-teal-800"
      role="status"
      data-testid="reward-level-up"
    >
      <SvgIcon :path="mdiPartyPopper" :size="20" class="text-amber-500" />
      {{
        t('レベルアップ! Lv {level}「{title}」', {
          level: outcome.levelAfter,
          title: t(titleOf(outcome.levelAfter))
        })
      }}
    </p>
    <LevelBar :xp="outcome.user.xp" class="mt-3" />
    <div v-if="badges.length" class="mt-3" data-testid="reward-badges">
      <p class="text-xs font-bold text-slate-600">{{ t('新しいバッジ') }}</p>
      <ul class="mt-1 flex flex-wrap gap-2">
        <li
          v-for="badge in badges"
          :key="badge.id"
          class="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3 py-1 text-sm font-medium text-slate-800"
        >
          <SvgIcon :path="badge.icon" :size="16" class="text-amber-500" />
          {{ badge.label }}
        </li>
      </ul>
    </div>
    <a href="/mypage/" class="mt-3 inline-block text-sm text-teal-700 hover:underline">{{
      t('マイページで記録とバッジを見る')
    }}</a>
  </section>
</template>
