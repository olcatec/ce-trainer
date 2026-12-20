/**
 * ペースメーカーマスターのバッジ(`pacemaker:`)と、その条件に使う数(counters)。docs/specs/gamification.md
 */
import {
  mdiCheckAll,
  mdiCrown,
  mdiMagnify,
  mdiShieldCheckOutline,
  mdiShuffleVariant,
  mdiStar,
  mdiTarget,
  mdiTrophyOutline
} from '@mdi/js'
import type { MessageKey } from '@/i18n'
import type { BadgeContext, BadgeDef, CaseInfo, PlayResult } from '@/gamification/profileTypes'
import { PACEMAKER_CATEGORIES } from './caseCategories'
import type { Problem } from './types'

/** 見抜くバッジの問題点(クロストークはオーバーセンシングに入る) */
const _PROBLEMS: readonly [Problem, MessageKey][] = [
  ['capture_failure', '捕捉不全'],
  ['undersensing', 'アンダーセンシング'],
  ['oversensing', 'オーバーセンシング'],
  ['lead_fracture', 'リード断線'],
  ['insulation_failure', 'リード絶縁不良'],
  ['battery_depletion', '電池の消耗'],
  ['pmt', 'PMT'],
  ['pacemaker_syndrome', 'ペースメーカー症候群'],
  ['rnrvas', 'RNRVAS']
]

export const COUNTERS = {
  thresholdExact: 'threshold_exact',
  safeTests: 'safe_threshold_tests',
  randomStreak: 'random_star3_streak',
  detect: (problem: string) => `detect_${problem}`
} as const

export function updatePacemakerCounters(
  counters: Readonly<Record<string, number>>,
  result: PlayResult,
  info: CaseInfo | undefined
): Record<string, number> {
  const next = { ...counters }
  const add = (key: string, value: number) => (next[key] = (next[key] ?? 0) + value)
  add(
    COUNTERS.thresholdExact,
    ['a.threshold', 'v.threshold'].filter(key => result.items[key] === true).length
  )
  if (result.items['bonus.threshold_all'] === true && result.items.pause === true) {
    add(COUNTERS.safeTests, 1)
  }
  if (result.mode === 'random') {
    next[COUNTERS.randomStreak] = result.stars === 3 ? (next[COUNTERS.randomStreak] ?? 0) + 1 : 0
  }
  // クイック判定は、現象が正解なら問題点を見抜いたとみなす(現象は問題点より細かい)
  const detected =
    result.items['finding.problem'] === true ||
    (result.mode === 'quick' && result.items['quick.phenomenon'] === true)
  if (info && info.problem !== 'none' && detected) {
    next[COUNTERS.detect(info.problem)] = 1
  }
  return next
}

const _count = (context: BadgeContext, key: string) => context.simProfile.counters[key] ?? 0
const _best = (context: BadgeContext, id: string) => context.simProfile.cases[id]?.bestStars ?? -1
const _all = (context: BadgeContext, cases: readonly CaseInfo[], min: number) =>
  cases.length > 0 && cases.every(item => _best(context, item.id) >= min)

export const PACEMAKER_BADGES: readonly BadgeDef[] = [
  {
    id: 'pacemaker:first_three_stars',
    label: 'はじめての ★3',
    hint: '1 つの症例で ★3 を取る',
    icon: mdiStar,
    earned: context => context.result.stars === 3
  },
  {
    id: 'pacemaker:all_cases',
    label: 'すべての症例を練習',
    hint: 'すべての症例を 1 回以上終える',
    icon: mdiCheckAll,
    earned: context => _all(context, context.cases, 0)
  },
  {
    id: 'pacemaker:all_three_stars',
    label: '全症例 ★3',
    hint: 'すべての症例で ★3 を取る',
    icon: mdiCrown,
    earned: context => _all(context, context.cases, 3)
  },
  ...PACEMAKER_CATEGORIES.map((category): BadgeDef => ({
    id: `pacemaker:category_${category.id}`,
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
  ..._PROBLEMS.map(([problem, label]): BadgeDef => ({
    id: `pacemaker:detect_${problem}`,
    label: '{problem}を見抜いた',
    hint: '{problem}の症例で、問題点を正しく答える',
    params: { problem: label },
    icon: mdiMagnify,
    earned: context => _count(context, COUNTERS.detect(problem)) > 0
  })),
  {
    id: 'pacemaker:threshold_exact_10',
    label: '閾値の名人',
    hint: '閾値を 10 回正しく測る',
    icon: mdiTarget,
    earned: context => _count(context, COUNTERS.thresholdExact) >= 10
  },
  {
    id: 'pacemaker:safe_tests_20',
    label: '安全第一',
    hint: '心停止を作らずに、すべてのリードの閾値テストを 20 回',
    icon: mdiShieldCheckOutline,
    earned: context => _count(context, COUNTERS.safeTests) >= 20
  },
  {
    id: 'pacemaker:random_streak_5',
    label: 'ランダムで 5 連続 ★3',
    hint: 'ランダムの出題で、5 回続けて ★3 を取る',
    icon: mdiShuffleVariant,
    earned: context => _count(context, COUNTERS.randomStreak) >= 5
  }
]
