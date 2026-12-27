/**
 * 症例の分類(記録のページの星の地図・制覇のバッジ)。シナリオの YAML はコアが知らない項目を断るので、ここに表で持つ。
 * 症例を足したら、ここにも足す(単体テストが、すべての YAML が分類にあることを確かめる)
 */
import type { Difficulty } from '@/gamification/difficulty'
import type { CaseInfo, CategoryDef } from '@/gamification/profileTypes'

export const PACEMAKER_CATEGORIES = [
  { id: 'conduction', label: '伝導障害・徐脈' },
  { id: 'lead', label: 'リード・電池' },
  { id: 'sensing', label: 'センシング' },
  { id: 'function', label: '機能・設定' }
] as const satisfies readonly CategoryDef[]

export type PacemakerCategory = (typeof PACEMAKER_CATEGORIES)[number]['id']

const _IDS: Record<PacemakerCategory, readonly number[]> = {
  conduction: [1, 2, 3, 4, 5, 6, 7, 26, 27],
  lead: [8, 9, 10, 11, 17, 23, 36],
  sensing: [12, 13, 14, 15, 29, 31],
  function: [16, 18, 19, 20, 21, 22, 24, 25, 28, 30, 32, 33, 34, 35, 37]
}

export const CATEGORY_BY_CASE: Readonly<Record<string, PacemakerCategory>> = Object.fromEntries(
  Object.entries(_IDS).flatMap(([category, ids]) =>
    ids.map(id => [`pm-${String(id).padStart(3, '0')}`, category as PacemakerCategory])
  )
)

/**
 * 難易度の表(2026-12-16 にオーナーが確定)。初級: 伝導障害の基本と VVI の単純な異常。中級: リード・センシングの異常と、
 * 分かりにくい房室ブロック。上級: DDD のタイミングと特殊な機能(モードスイッチ・PMT・クロストークなど)の解釈
 */
const _DIFFICULTY: Record<Difficulty, readonly number[]> = {
  1: [1, 2, 3, 4, 5, 7, 8, 17],
  2: [6, 9, 10, 11, 12, 13, 14, 18, 20, 21, 23, 26, 27, 31, 36],
  3: [15, 16, 19, 22, 24, 25, 28, 29, 30, 32, 33, 34, 35, 37]
}

export const DIFFICULTY_BY_CASE: Readonly<Record<string, Difficulty>> = Object.fromEntries(
  Object.entries(_DIFFICULTY).flatMap(([level, ids]) =>
    ids.map(id => [`pm-${String(id).padStart(3, '0')}`, Number(level) as Difficulty])
  )
)

/** 症例の一覧(記録のページが使う /pacemaker/cases.json から。問題点は見抜くバッジに使う) */
export async function loadPacemakerCases(): Promise<CaseInfo[]> {
  const response = await fetch('/pacemaker/cases.json')
  if (!response.ok) throw new Error(`症例の一覧を読めません(${response.status})`)
  const data = (await response.json()) as Record<string, { problem?: string }>
  return Object.entries(data).map(([id, item]) => ({
    id,
    category: CATEGORY_BY_CASE[id] ?? 'function',
    problem: item.problem ?? 'none'
  }))
}
