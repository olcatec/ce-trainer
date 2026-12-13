/**
 * 心カテの症例の分類(記録のページの星の地図・制覇のバッジ)。症例を足したら、ここにも足す
 * (単体テストが、すべての YAML が分類にあることを確かめる)
 */
import type { CaseInfo, CategoryDef } from '@/gamification/profileTypes'

export const CATH_CATEGORIES = [
  { id: 'stable', label: '安定した狭窄' },
  { id: 'acute', label: '急性冠症候群' },
  { id: 'complex', label: 'CTO・左主幹部・まれな病変' }
] as const satisfies readonly CategoryDef[]

export type CathCategory = (typeof CATH_CATEGORIES)[number]['id']

const _IDS: Record<CathCategory, readonly number[]> = {
  stable: [1, 2, 3],
  acute: [4, 5],
  complex: [6, 7, 8]
}

export const CATH_CATEGORY_BY_CASE: Readonly<Record<string, CathCategory>> = Object.fromEntries(
  Object.entries(_IDS).flatMap(([category, ids]) =>
    ids.map(id => [`ca-${String(id).padStart(3, '0')}`, category as CathCategory])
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
