/**
 * ペースメーカーマスターの、項目ごとの点と星(docs/specs/gamification.md)。
 * 速さは点に入れない。丁寧さ(すべてのリードを確かめる)と安全を評価する(2026-12-11 オーナー決定)
 */
import type { Difficulty } from '@/gamification/difficulty'
import type { MessageKey } from '@/i18n'
import { PACEMAKER_BADGES, updatePacemakerCounters } from './badges'
import { loadPacemakerCases, PACEMAKER_CATEGORIES } from './caseCategories'
import {
  allOk,
  scoreItem,
  scoreResult,
  type ScoreItem,
  type ScoreResult,
  type SimGamification
} from '@/gamification/types'
import { judge, RHYTHM_KEYS, type ChamberJudgment, type RhythmJudgment, type Rubric } from './judge'
import { RHYTHM_QUESTIONS } from './rhythmOptions'
import type { Chamber, ChamberMetrics, Metrics } from './types'

export interface PacemakerScoreInput {
  metrics: Metrics
  rubric: Rubric
  /** 症例の難易度(点の倍率。scenarios/caseDifficulty.ts の difficultyOf) */
  difficulty: Difficulty
}

export const POINTS = {
  finding: 10,
  threshold: 20,
  margin: 10,
  sensing: 10,
  pause: 10,
  allThresholdTests: 10,
  allSensingTests: 5
} as const

const _CHAMBER_LABEL: Record<Chamber, MessageKey> = { a: '心房', v: '心室' }

function _findingItems(result: RhythmJudgment): ScoreItem[] {
  return RHYTHM_KEYS.map(key =>
    scoreItem({
      key: `finding.${key}`,
      group: 'findings',
      label: RHYTHM_QUESTIONS.find(question => question.key === key)!.label,
      max: POINTS.finding,
      // 記録しなかった所見は、答えていないので点にならない
      ok: result.items ? result.items[key] : false
    })
  )
}

function _chamberItems(chamber: Chamber, result: ChamberJudgment, named: boolean): ScoreItem[] {
  const prefix = named ? _CHAMBER_LABEL[chamber] : undefined
  const sensing = result.sensing
  return [
    scoreItem({
      key: `${chamber}.threshold`,
      group: 'measure',
      label: '閾値',
      prefix,
      max: POINTS.threshold,
      ok: result.threshold === 'skipped' ? null : result.threshold === 'correct'
    }),
    scoreItem({
      key: `${chamber}.sensing`,
      group: 'measure',
      label: '感度',
      prefix,
      max: POINTS.sensing,
      // 波高テストをしていない・自己の拍が出ず測れなかったときは対象外
      ok: sensing === null || sensing.measuredUv === null ? null : sensing.ok
    }),
    scoreItem({
      key: `${chamber}.margin`,
      group: 'safety',
      label: '最終の出力(安全域)',
      prefix,
      max: POINTS.margin,
      ok: result.margin === 'unknown' ? null : result.margin === 'ok'
    })
  ]
}

function _score(input: PacemakerScoreInput): ScoreResult {
  const { metrics, rubric, difficulty } = input
  const judgment = judge(metrics, rubric)
  type Entry = [Chamber, ChamberMetrics, ChamberJudgment]
  const chambers: Entry[] = [
    ...(metrics.a && judgment.a ? [['a', metrics.a, judgment.a] satisfies Entry] : []),
    ['v', metrics.v, judgment.v]
  ]
  const named = metrics.a !== null
  const chamberItems = chambers.flatMap(([chamber, , result]) =>
    _chamberItems(chamber, result, named)
  )
  const findings = _findingItems(judgment.rhythm)
  const pause = scoreItem({
    key: 'pause',
    group: 'safety',
    label: '心停止を作らない',
    max: POINTS.pause,
    ok: judgment.pauseOk
  })
  const bonus = [
    scoreItem({
      key: 'bonus.threshold_all',
      group: 'bonus',
      label: 'すべてのリードで閾値テスト',
      max: POINTS.allThresholdTests,
      // 閾値を採点しない症例では、テストを勧めないので対象外
      ok: rubric.score_threshold === false ? null : chambers.every(([, m]) => m.tests_run > 0)
    }),
    scoreItem({
      key: 'bonus.sensing_all',
      group: 'bonus',
      label: 'すべてのリードで波高テスト',
      max: POINTS.allSensingTests,
      ok: chambers.every(([, m]) => m.sensing_tests_run > 0)
    })
  ]
  const measure = chamberItems.filter(item => item.group === 'measure')
  const safety = [...chamberItems.filter(item => item.group === 'safety'), pause]
  // ★2 は測ったうえで正しいこと。閾値を採点しない症例でテストを 1 つもしなければ、★2 にしない
  const measured = chambers.some(([, m]) => m.tests_run > 0 || m.sensing_tests_run > 0)
  return scoreResult(
    [...findings, ...measure, ...safety, ...bonus],
    [findings.every(item => item.ok === true), measured && allOk(measure), allOk(safety)],
    difficulty
  )
}

/** 記録の項目の名前(弱いところの棒)。部屋の前置きは外したキー */
const _ITEM_LABELS: Record<string, MessageKey> = {
  ...Object.fromEntries(
    RHYTHM_QUESTIONS.map(question => [`finding.${question.key}`, question.label])
  ),
  threshold: '閾値',
  sensing: '感度',
  margin: '最終の出力(安全域)',
  pause: '心停止を作らない',
  // ペースメーカークイック判定(sim/pacemaker/quick/score.ts)
  'quick.phenomenon': '現象',
  'quick.action': '対処'
}

export const pacemakerGamification: SimGamification<PacemakerScoreInput> = {
  sim: 'pacemaker',
  label: 'ペースメーカーマスター',
  // 2: 難易度の倍率をかけた(2026-12-16)
  scoringVersion: 2,
  starLabels: ['所見がすべて正解', '閾値・感度が正しい', '安全な出力・心停止なし'],
  hashtag: 'ペースメーカーマスター',
  casePath: caseId => `/pacemaker/${caseId}/`,
  shareImage: '/images/pacemaker/programmer.jpg',
  itemLabel: key => _ITEM_LABELS[key.replace(/^[av]\./, '')] ?? null,
  categories: PACEMAKER_CATEGORIES,
  cases: loadPacemakerCases,
  badges: PACEMAKER_BADGES,
  updateCounters: updatePacemakerCounters,
  score: _score
}
