/**
 * 心カテの症例の分類(記録のページの星の地図・制覇のバッジ)。症例を足したら、ここにも足す
 * (単体テストが、すべての YAML が分類にあることを確かめる)
 */
import type { Difficulty } from '@/gamification/difficulty'
import type { CaseInfo, CategoryDef } from '@/gamification/profileTypes'

export const CATH_CATEGORIES = [
  { id: 'normal', label: '対象病変なし' },
  { id: 'multiple', label: '分岐部・多枝病変' },
  { id: 'stable', label: '安定した狭窄' },
  { id: 'acute', label: '急性冠症候群' },
  { id: 'complex', label: 'CTO・左主幹部・まれな病変' }
] as const satisfies readonly CategoryDef[]

export type CathCategory = (typeof CATH_CATEGORIES)[number]['id']

const _IDS: Record<CathCategory, readonly number[]> = {
  normal: [25, 26],
  multiple: [27, 28, 29, 30],
  stable: [1, 2, 3, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 31],
  acute: [4, 5, 21, 32],
  complex: [6, 7, 8, 33, 34, 35]
}

export const CATH_CATEGORY_BY_CASE: Readonly<Record<string, CathCategory>> = Object.fromEntries(
  Object.entries(_IDS).flatMap(([category, ids]) =>
    ids.map(id => [`ca-${String(id).padStart(3, '0')}`, category as CathCategory])
  )
)

/**
 * 難易度の表。YAML の tier(1: 近位の高度狭窄・2: 遠位や枝・急性の閉塞・3: CTO・左主幹部・まれな病変)をそのまま使う
 * (2026-12-16 オーナー決定)。ランダムは症例の本体を読む前に絞るので、表にも持つ(単体テストが tier と照らす)
 */
const _DIFFICULTY: Record<Difficulty, readonly number[]> = {
  1: [1, 2, 9, 10, 25],
  2: [3, 4, 5, 11, 12, 13, 14, 15, 16, 17, 18, 20, 21, 22, 23, 24, 26, 31, 32],
  3: [6, 7, 8, 19, 27, 28, 29, 30, 33, 34, 35]
}

export const CATH_DIFFICULTY_BY_CASE: Readonly<Record<string, Difficulty>> = Object.fromEntries(
  Object.entries(_DIFFICULTY).flatMap(([level, ids]) =>
    ids.map(id => [`ca-${String(id).padStart(3, '0')}`, Number(level) as Difficulty])
  )
)

/** 症例の一覧(/cath/cases.json から) */
export async function loadCathCases(): Promise<CaseInfo[]> {
  const response = await fetch('/cath/cases.json')
  if (!response.ok) throw new Error(`症例の一覧を読めません(${response.status})`)
  const data = (await response.json()) as Record<string, unknown>
  return Object.keys(data).map(id => ({
    id,
    category: CATH_CATEGORY_BY_CASE[id] ?? 'complex',
    problem: 'none'
  }))
}
