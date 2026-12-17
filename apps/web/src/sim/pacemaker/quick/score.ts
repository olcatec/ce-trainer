/**
 * ペースメーカークイック判定の点と星(2026-12-17)。現象 30 点+対処 10 点に、難易度の倍率をかける(上級で最大 80)。
 * 記録・レベル・バッジはペースメーカーマスターと共通(sim は pacemaker・mode は quick)
 */
import type { Difficulty } from '@/gamification/difficulty'
import { scoreItem, scoreResult, type ScoreResult } from '@/gamification/types'
import type { MessageKey } from '@/i18n'
import type { ActionId, PhenomenonId, QuickAnswer } from './phenomena'

export const QUICK_POINTS = { phenomenon: 30, action: 10 } as const

export interface QuickReport {
  phenomenon: PhenomenonId | null
  action: ActionId | null
}

/** 星の意味(結果の画面と共有の画像) */
export const PACEMAKER_QUICK_STAR_LABELS: [MessageKey, MessageKey, MessageKey] = [
  '現象が正解',
  '対処が正解',
  '現象と対処がどちらも正解'
]

export function scorePacemakerQuick(
  report: QuickReport,
  answer: QuickAnswer,
  difficulty: Difficulty
): ScoreResult {
  const phenomenonOk = report.phenomenon === answer.phenomenon
  const actionOk = report.action === answer.action
  return scoreResult(
    [
      scoreItem({
        key: 'quick.phenomenon',
        group: 'findings',
        label: '現象',
        max: QUICK_POINTS.phenomenon,
        ok: phenomenonOk
      }),
      scoreItem({
        key: 'quick.action',
        group: 'findings',
        label: '対処',
        max: QUICK_POINTS.action,
        ok: actionOk
      })
    ],
    [phenomenonOk, actionOk, phenomenonOk && actionOk],
    difficulty
  )
}
