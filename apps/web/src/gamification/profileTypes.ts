/**
 * レベル・連続日数・バッジ・今日の症例の型(シミュレータに依らない。docs/specs/gamification.md)。
 * Firestore の users/{uid}(UserProfile)と users/{uid}/sims/{sim}(SimProfile)の形
 */
import type { MessageKey } from '@/i18n'
import type { PlayMode } from '@/records/attempts'
import type { SimId } from './types'

/** 1 つの症例(課題)の進み具合 */
export interface CaseProgress {
  bestStars: number
  plays: number
  /** 最後に遊んだ日(日本時間 YYYY-MM-DD) */
  lastDay: string
  /** lastDay に遊んだ回数(同じ日の繰り返しで XP を減らす) */
  dayCount: number
}

/** シミュレータごとのプロフィール(users/{uid}/sims/{sim}) */
export interface SimProfile {
  xp: number
  cases: Record<string, CaseProgress>
  /** バッジの条件に使う数(シミュレータが決める。例: 閾値をぴたり当てた回数) */
  counters: Record<string, number>
  /** 今日の症例のボーナスを受け取った日 */
  dailyDay: string
  scoringVersion: number
}

/** アカウントのプロフィール(users/{uid})。XP とレベルはアカウントで 1 つ */
export interface UserProfile {
  xp: number
  streak: { count: number; lastDay: string }
  /** バッジの ID → 取った日 */
  badges: Record<string, string>
  /** 遊んだシミュレータ */
  sims: Record<string, boolean>
}

/** 1 回の結果のうち、進み具合に使うもの */
export interface PlayResult {
  /** シミュレータ固有の集計に使う生の指標（履歴のドキュメントには追加しない）。 */
  metrics?: Readonly<Record<string, number>>
  sim: SimId
  caseId: string
  mode: PlayMode
  points: number
  stars: number
  /** 項目ごとの ○/×(対象外は無い) */
  items: Record<string, boolean>
}

/** 症例(課題)の一覧の 1 つ */
export interface CaseInfo {
  id: string
  /** 分類の ID(categories のどれか) */
  category: string
  /** 機器・リードの問題など、見抜くバッジに使う答え(無ければ none) */
  problem: string
}

export interface CategoryDef {
  id: string
  label: MessageKey
}

export interface BadgeContext {
  sim: SimId
  user: UserProfile
  simProfile: SimProfile
  result: PlayResult
  cases: readonly CaseInfo[]
  level: number
}

export interface BadgeDef {
  /** `common:名前` か `{sim}:名前` */
  id: string
  label: MessageKey
  /** 取り方(まだ取っていないときに出す) */
  hint: MessageKey
  /** label と hint の {名前} に入れる文言 */
  params?: Record<string, MessageKey>
  /** @mdi/js のパス */
  icon: string
  /** この回を終えた後の状態で、取れたか */
  earned(context: BadgeContext): boolean
}
