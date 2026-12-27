/**
 * 1 回の練習で増える XP(どのシミュレータでも同じ規則)。
 * 点 × 倍率 + 新しく取った星のボーナス。今日の症例はその日の 1 回目だけ ×1.5、同じ症例の同じ日の 3 回目からは ×0.5
 */
export const XP_RULES = {
  newStar: 50,
  daily: 1.5,
  repeat: 0.5,
  /** 同じ日の何回目から減らすか */
  repeatFrom: 3,
  /** 1 回で増える上限(Firestore のルールと同じ値)。難易度の倍率で 400 から上げた(2026-12-16 オーナー決定) */
  maxPerPlay: 600
} as const

export interface XpInput {
  points: number
  stars: number
  /** この回の前の、その症例の最高の星 */
  previousBestStars: number
  /** 今日の症例の、その日の 1 回目 */
  daily: boolean
  /** この回の前に、同じ日に同じ症例を遊んだ回数 */
  playsTodayBefore: number
}

export interface XpBreakdown {
  base: number
  multiplier: number
  /** 新しく取った星のボーナス */
  starBonus: number
  daily: boolean
  repeat: boolean
  total: number
}

export function xpForPlay(input: XpInput): XpBreakdown {
  const repeat = !input.daily && input.playsTodayBefore + 1 >= XP_RULES.repeatFrom
  const multiplier = input.daily ? XP_RULES.daily : repeat ? XP_RULES.repeat : 1
  const starBonus = XP_RULES.newStar * Math.max(0, input.stars - input.previousBestStars)
  const base = Math.max(0, Math.floor(input.points))
  const total = Math.min(XP_RULES.maxPerPlay, Math.round(base * multiplier) + starBonus)
  return { base, multiplier, starBonus, daily: input.daily, repeat, total }
}
