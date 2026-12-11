/**
 * ポイント・星の共通の型(シミュレータの名前を知らない)。
 * シミュレータごとに `SimGamification` を 1 つ実装し、`registry.ts` に足す(docs/specs/gamification.md)
 */
import type { MessageKey } from '@/i18n'
import type { SimulatorId } from '@/simulators'

export type SimId = SimulatorId

/** 項目のまとまり。結果の画面の内訳はこの順に並べる */
export const SCORE_GROUPS = ['findings', 'measure', 'safety', 'bonus'] as const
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
  /** 1 回の結果から、項目ごとの点・星を出す。速さは使わない(オーナー決定) */
  score(input: Input): ScoreResult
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

/** 項目と星の条件から、結果をまとめる */
export function scoreResult(
  items: ScoreItem[],
  starsMet: [boolean, boolean, boolean]
): ScoreResult {
  return {
    items,
    points: items.reduce((sum, item) => sum + item.points, 0),
    stars: starsMet.filter(Boolean).length as Stars,
    starsMet
  }
}

/** 対象外(null)は満たしたとみなす */
export const allOk = (items: readonly ScoreItem[]) => items.every(item => item.ok !== false)
