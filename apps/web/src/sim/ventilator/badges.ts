/**
 * 人工呼吸器マスターのバッジ(`ventilator:`)と、その条件に使う数(counters)。案(2026-12-14)。
 * 心カテと同じ並び(はじめての ★3・すべて・全部 ★3・分類の制覇・ランダムで 5 連続 ★3)
 */
import { mdiCheckAll, mdiCrown, mdiShuffleVariant, mdiStar, mdiTrophyOutline } from '@mdi/js'
import type { BadgeContext, BadgeDef, CaseInfo, PlayResult } from '@/gamification/profileTypes'
import { VENT_CATEGORIES } from './caseCategories'

export const VENT_COUNTERS = { randomStreak: 'random_star3_streak' } as const

export function updateVentCounters(
  counters: Readonly<Record<string, number>>,
  result: PlayResult
): Record<string, number> {
  const next = { ...counters }
  if (result.mode === 'random') {
    const streak = next[VENT_COUNTERS.randomStreak] ?? 0
    next[VENT_COUNTERS.randomStreak] = result.stars === 3 ? streak + 1 : 0
  }
  return next
}

const _best = (context: BadgeContext, id: string) => context.simProfile.cases[id]?.bestStars ?? -1
const _all = (context: BadgeContext, cases: readonly CaseInfo[], min: number) =>
  cases.length > 0 && cases.every(item => _best(context, item.id) >= min)

export const VENT_BADGES: readonly BadgeDef[] = [
  {
    id: 'ventilator:first_three_stars',
    label: 'はじめての ★3',
    hint: '1 つの症例で ★3 を取る',
    icon: mdiStar,
    earned: context => context.result.stars === 3
  },
  {
    id: 'ventilator:all_cases',
    label: 'すべての症例を練習',
    hint: 'すべての症例を 1 回以上終える',
    icon: mdiCheckAll,
    earned: context => _all(context, context.cases, 0)
  },
  {
    id: 'ventilator:all_three_stars',
    label: '全症例 ★3',
    hint: 'すべての症例で ★3 を取る',
    icon: mdiCrown,
    earned: context => _all(context, context.cases, 3)
  },
  ...VENT_CATEGORIES.map((category): BadgeDef => ({
    id: `ventilator:category_${category.id}`,
    label: '{category}を制覇',
    hint: '{category}の症例をすべて ★1 以上で終える',
    params: { category: category.label },
    icon: mdiTrophyOutline,
    earned: context =>
      _all(
        context,
        context.cases.filter(item => item.category === category.id),
        1
      )
  })),
  {
    id: 'ventilator:random_streak_5',
    label: 'ランダムで 5 連続 ★3',
    hint: 'ランダムの出題で、5 回続けて ★3 を取る',
    icon: mdiShuffleVariant,
    earned: context => (context.simProfile.counters[VENT_COUNTERS.randomStreak] ?? 0) >= 5
  }
]
