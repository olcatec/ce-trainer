/** XP からレベルと称号(アカウントで 1 つ。どのシミュレータで貯めても同じ) */
import type { MessageKey } from '@/i18n'

export const MAX_LEVEL = 20

/** そのレベルになるのに要る XP の合計(Lv2 = 100・Lv5 = 1,000・Lv10 = 4,500・Lv20 = 19,000) */
export const xpToReach = (level: number): number => 50 * (level - 1) * level

export function levelOf(xp: number): number {
  let level = 1
  while (level < MAX_LEVEL && xp >= xpToReach(level + 1)) level++
  return level
}

export interface LevelProgress {
  level: number
  /** このレベルに入ってからの XP と、次のレベルまでの幅(最高のレベルでは null) */
  into: number
  span: number | null
}

export function levelProgress(xp: number): LevelProgress {
  const level = levelOf(xp)
  if (level === MAX_LEVEL) return { level, into: xp - xpToReach(level), span: null }
  return { level, into: xp - xpToReach(level), span: xpToReach(level + 1) - xpToReach(level) }
}

/** 称号(そのレベルから名乗る) */
const _TITLES: readonly [number, MessageKey][] = [
  [20, 'マスター'],
  [17, 'エキスパート'],
  [14, '指導係'],
  [11, '頼れる先輩'],
  [8, '中堅'],
  [5, '一人立ち'],
  [3, '新人'],
  [1, '見習い']
]

export function titleOf(level: number): MessageKey {
  return _TITLES.find(([from]) => level >= from)![1]
}
