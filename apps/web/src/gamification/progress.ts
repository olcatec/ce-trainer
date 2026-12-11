/**
 * 1 回の結果で、プロフィール(XP・連続日数・症例ごとの星・数・バッジ)を進める(純粋な関数。保存は profileStore.ts)
 */
import { COMMON_BADGES, newlyEarned } from './badges'
import { jstDay, previousDay } from './day'
import { levelOf } from './level'
import type { CaseInfo, CaseProgress, PlayResult, SimProfile, UserProfile } from './profileTypes'
import type { SimGamification } from './types'
import { xpForPlay, type XpBreakdown } from './xp'

export const emptyUser = (): UserProfile => ({
  xp: 0,
  streak: { count: 0, lastDay: '' },
  badges: {},
  sims: {}
})

export const emptySim = (scoringVersion: number): SimProfile => ({
  xp: 0,
  cases: {},
  counters: {},
  dailyDay: '',
  scoringVersion
})

const _int = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 0 ? (value as number) : 0
const _text = (value: unknown) => (typeof value === 'string' ? value : '')
const _map = (value: unknown) =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** Firestore から読んだ値を、足りない項目を補って形にする(古い・壊れた値でも進められるように) */
export function normalizeUser(data: unknown): UserProfile {
  const raw = _map(data)
  const streak = _map(raw.streak)
  return {
    xp: _int(raw.xp),
    streak: { count: _int(streak.count), lastDay: _text(streak.lastDay) },
    badges: Object.fromEntries(Object.entries(_map(raw.badges)).map(([k, v]) => [k, _text(v)])),
    sims: Object.fromEntries(Object.keys(_map(raw.sims)).map(key => [key, true]))
  }
}

export function normalizeSim(data: unknown, scoringVersion: number): SimProfile {
  const raw = _map(data)
  const cases = Object.entries(_map(raw.cases)).map(([id, value]) => {
    const item = _map(value)
    const progress: CaseProgress = {
      bestStars: Math.min(3, _int(item.bestStars)),
      plays: _int(item.plays),
      lastDay: _text(item.lastDay),
      dayCount: _int(item.dayCount)
    }
    return [id, progress] as const
  })
  return {
    xp: _int(raw.xp),
    cases: Object.fromEntries(cases),
    counters: Object.fromEntries(Object.entries(_map(raw.counters)).map(([k, v]) => [k, _int(v)])),
    dailyDay: _text(raw.dailyDay),
    scoringVersion: _int(raw.scoringVersion) || scoringVersion
  }
}

export interface ProgressOutcome {
  user: UserProfile
  simProfile: SimProfile
  xp: XpBreakdown
  levelBefore: number
  levelAfter: number
  streak: number
  newBadges: string[]
}

export interface ProgressContext {
  now: Date
  /** 今日の症例(分からなければ null) */
  dailyCaseId: string | null
  cases: readonly CaseInfo[]
  gamification: SimGamification<never>
}

export function applyResult(
  before: { user: UserProfile; simProfile: SimProfile },
  result: PlayResult,
  context: ProgressContext
): ProgressOutcome {
  const day = jstDay(context.now)
  const previous = before.simProfile.cases[result.caseId]
  const playsTodayBefore = previous?.lastDay === day ? previous.dayCount : 0
  const daily = result.caseId === context.dailyCaseId && before.simProfile.dailyDay !== day
  const xp = xpForPlay({
    points: result.points,
    stars: result.stars,
    previousBestStars: previous?.bestStars ?? 0,
    daily,
    playsTodayBefore
  })
  const streakBefore = before.user.streak
  const streakCount =
    streakBefore.lastDay === day
      ? streakBefore.count
      : streakBefore.lastDay === previousDay(day)
        ? streakBefore.count + 1
        : 1
  const simProfile: SimProfile = {
    ...before.simProfile,
    xp: before.simProfile.xp + xp.total,
    cases: {
      ...before.simProfile.cases,
      [result.caseId]: {
        bestStars: Math.max(previous?.bestStars ?? 0, result.stars),
        plays: (previous?.plays ?? 0) + 1,
        lastDay: day,
        dayCount: playsTodayBefore + 1
      }
    },
    counters: context.gamification.updateCounters(
      before.simProfile.counters,
      result,
      context.cases.find(item => item.id === result.caseId)
    ),
    dailyDay: daily ? day : before.simProfile.dailyDay,
    scoringVersion: context.gamification.scoringVersion
  }
  const userWithoutBadges: UserProfile = {
    xp: before.user.xp + xp.total,
    streak: { count: streakCount, lastDay: day },
    badges: before.user.badges,
    sims: { ...before.user.sims, [result.sim]: true }
  }
  const levelAfter = levelOf(userWithoutBadges.xp)
  const newBadges = newlyEarned(
    [...COMMON_BADGES, ...context.gamification.badges],
    {
      sim: result.sim,
      user: userWithoutBadges,
      simProfile,
      result,
      cases: context.cases,
      level: levelAfter
    },
    before.user.badges
  )
  const user: UserProfile = {
    ...userWithoutBadges,
    badges: {
      ...before.user.badges,
      ...Object.fromEntries(newBadges.map(id => [id, day]))
    }
  }
  return {
    user,
    simProfile,
    xp,
    levelBefore: levelOf(before.user.xp),
    levelAfter,
    streak: streakCount,
    newBadges
  }
}
