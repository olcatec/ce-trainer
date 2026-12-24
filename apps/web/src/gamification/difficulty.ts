/**
 * 症例の難易度(初級・中級・上級)。シミュレータの名前を知らない共通の部品。
 * 1 回の点数に倍率をかけ(初級 ×1・中級 ×1.5・上級 ×2)、ランダムは出題の範囲で絞る(2026-12-16 オーナー決定)。
 * 症例ごとの難易度は sim/{sim}/caseCategories.ts の表。引くのは scenarios/caseDifficulty.ts の difficultyOf
 */
import type { MessageKey } from '@/i18n'

export const DIFFICULTIES = [1, 2, 3] as const
export type Difficulty = (typeof DIFFICULTIES)[number]

export const DIFFICULTY_LABEL: Record<Difficulty, MessageKey> = {
  1: '初級',
  2: '中級',
  3: '上級'
}

/** 1 回の点数にかける倍率。変えるときは各シミュレータの scoringVersion と firestore.rules の maxPoints() も直す */
export const DIFFICULTY_MULTIPLIER: Record<Difficulty, number> = { 1: 1, 2: 1.5, 3: 2 }

/** 一番大きい倍率(1 回の点の上限 = 素点の上限 × これ) */
export const MAX_DIFFICULTY_MULTIPLIER = Math.max(...Object.values(DIFFICULTY_MULTIPLIER))

/** 素点に倍率をかける(四捨五入して整数。ルールは整数しか受けない) */
export function applyDifficulty(points: number, difficulty: Difficulty): number {
  return Math.round(points * DIFFICULTY_MULTIPLIER[difficulty])
}

/** 倍率の表記(×1.5 など) */
export const multiplierText = (difficulty: Difficulty) => `×${DIFFICULTY_MULTIPLIER[difficulty]}`

/** ランダムの範囲の選択肢の名前(上級までを選ぶと、中級・初級も出る) */
export const RANGE_LABEL: Record<Difficulty, MessageKey> = {
  1: '初級だけ',
  2: '中級まで',
  3: '上級まで'
}

/** 難易度が範囲(この難易度まで)に入るか */
export const withinRange = (difficulty: Difficulty, max: Difficulty) => difficulty <= max

/** GA4 のプレイのイベントに足す難易度(ランダムなら範囲も) */
export function levelParams(
  difficulty: Difficulty,
  range: Difficulty | null
): Record<string, number> {
  return range === null ? { difficulty } : { difficulty, range }
}

export function isDifficulty(value: unknown): value is Difficulty {
  return value === 1 || value === 2 || value === 3
}

const _rangeKey = (sim: string) => `cet:random-range:${sim}`

/** 端末に覚えたランダムの範囲。覚えていない・読めないときは上級まで(全部) */
export function loadRandomRange(sim: string): Difficulty {
  try {
    const value = Number(localStorage.getItem(_rangeKey(sim)))
    return isDifficulty(value) ? value : 3
  } catch {
    return 3
  }
}

export function saveRandomRange(sim: string, max: Difficulty): void {
  try {
    localStorage.setItem(_rangeKey(sim), String(max))
  } catch {
    // 保存できない端末(プライベートモードなど)では、その回だけ効く
  }
}
