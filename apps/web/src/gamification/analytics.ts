/** レベル・バッジ・今日の症例の GA4 のイベント(点・XP の値は送らない。docs/operations/release.md) */
import { track } from '@/scripts/analytics'
import type { ProgressOutcome } from './progress'

export function trackProgress(sim: string, caseId: string, outcome: ProgressOutcome): void {
  if (outcome.xp.daily) track('daily_case_play', { sim, scenario_id: caseId })
  if (outcome.levelAfter > outcome.levelBefore) track('level_up', { level: outcome.levelAfter })
  for (const badge of outcome.newBadges) track('badge_unlock', { badge_id: badge })
}
