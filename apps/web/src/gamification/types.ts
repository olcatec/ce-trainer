/**
 * ポイント・星の共通の型(シミュレータの名前を知らない)。
 * シミュレータごとに `SimGamification` を 1 つ実装し、`registry.ts` に足す(docs/specs/gamification.md)
 */
import type { MessageKey } from '@/i18n'
import type { SimulatorId } from '@/simulators'
import { applyDifficulty, DIFFICULTY_MULTIPLIER, type Difficulty } from './difficulty'
import type { BadgeDef, CaseInfo, CategoryDef, PlayResult } from './profileTypes'

export type SimId = SimulatorId

/** 項目のまとまり。結果の画面の内訳はこの順に並べる(answers・goals・actions・time は人工呼吸器マスター) */
export const SCORE_GROUPS = [
  'findings',
  'answers',
  'goals',
  'measure',
  'actions',
  'safety',
  'bonus',
  'time'
] as const
export type ScoreGroup = (typeof SCORE_GROUPS)[number]

/** 採点の 1 項目 */
export interface ScoreItem {
  /** 記録に残す名前(例: 'finding.sinus'・'v.threshold')。英数字と . _ だけ */
  key: string
  group: ScoreGroup
  label: MessageKey
  /** 部屋・リードなどの前置き(例: '心房') */
  prefix?: MessageKey
  /** 取った点(ok が true なら max、それ以外は 0) */
  points: number
  max: number
  /** null: この回は対象外(採点しない・テストをしていない) */
  ok: boolean | null
}

export type Stars = 0 | 1 | 2 | 3

export interface ScoreResult {
  items: ScoreItem[]
  /** 項目の点の合計(倍率の前) */
  basePoints: number
  difficulty: Difficulty
  multiplier: number
  /** 1 回の点(素点 × 難易度の倍率。四捨五入した整数) */
  points: number
  stars: Stars
  /** 星ごとに満たしたか(星の札に使う。順は starLabels と同じ) */
  starsMet: [boolean, boolean, boolean]
}

export interface SimGamification<Input = unknown> {
  sim: SimId
  label: MessageKey
  /** 採点の規則を変えたら上げる(記録に残し、古い回は生の指標から計算し直せるように) */
  scoringVersion: number
  /** 3 つの星の意味(★1・★2・★3) */
  starLabels: [MessageKey, MessageKey, MessageKey]
  /** 共有の文に付けるハッシュタグ(# は付けない。空白・記号を入れない) */
  hashtag: string
  /** 同じ症例(課題)を遊ぶページのパス(共有のリンク。題・診断を出さないページ) */
  casePath(caseId: string): string
  /** 共有の画像の右に置く、機器の画面の絵(public の下のパス) */
  shareImage?: string
  /** 1 回の結果から、項目ごとの点・星を出す。速さは使わない(オーナー決定)。点には症例の難易度の倍率をかける */
  score(input: Input): ScoreResult
  /**
   * 記録の項目(`items` のキー)の名前。部屋・リードの前置き(`a.`・`v.` など)を外したキーで引く。
   * 記録のページの「弱いところ」が、項目ごとの正答率を出すのに使う。出さない項目は null
   */
  itemLabel(key: string): MessageKey | null
  /** 症例(課題)の分類(記録のページの星の地図・制覇のバッジ) */
  categories: readonly CategoryDef[]
  /** 症例(課題)の一覧(今日の症例・制覇のバッジ・星の地図) */
  cases(): Promise<CaseInfo[]>
  /** このシミュレータのバッジ(ID は `{sim}:名前`) */
  badges: readonly BadgeDef[]
  /** バッジの条件に使う数を、1 回の結果で更新する(新しい表を返す) */
  updateCounters(
    counters: Readonly<Record<string, number>>,
    result: PlayResult,
    info: CaseInfo | undefined
  ): Record<string, number>
}

/** 記録に残す、項目ごとの ○/×(対象外の項目は残さない) */
export function itemOutcomes(items: readonly ScoreItem[]): Record<string, boolean> {
  return Object.fromEntries(
    items.filter(item => item.ok !== null).map(item => [item.key, item.ok === true])
  )
}

/** 項目を作る(ok が true のときだけ点が入る) */
export function scoreItem(item: Omit<ScoreItem, 'points'>): ScoreItem {
  return { ...item, points: item.ok === true ? item.max : 0 }
}

/** 項目と星の条件から、結果をまとめる。点は難易度の倍率をかけた合計 */
export function scoreResult(
  items: ScoreItem[],
  starsMet: [boolean, boolean, boolean],
  difficulty: Difficulty
): ScoreResult {
  const basePoints = items.reduce((sum, item) => sum + item.points, 0)
  return {
    items,
    basePoints,
    difficulty,
    multiplier: DIFFICULTY_MULTIPLIER[difficulty],
    points: applyDifficulty(basePoints, difficulty),
    stars: starsMet.filter(Boolean).length as Stars,
    starsMet
  }
}

/** 対象外(null)は満たしたとみなす */
export const allOk = (items: readonly ScoreItem[]) => items.every(item => item.ok !== false)
