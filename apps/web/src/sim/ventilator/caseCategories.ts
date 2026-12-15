/**
 * 人工呼吸器マスターの症例・基礎の課題の分類(記録のページの星の地図・制覇のバッジ)。案(2026-12-14)。
 * 症例を足したら、ここにも足す(単体テストが、すべての YAML が分類にあることを確かめる)
 */
import type { CaseInfo, CategoryDef } from '@/gamification/profileTypes'

export const VENT_CATEGORIES = [
  { id: 'protective', label: '肺保護・換気と酸素化の設定' },
  { id: 'obstructive', label: '気道の閉塞・内因性 PEEP' },
  { id: 'circuit', label: '回路・チューブ・機器のトラブル' },
  { id: 'asynchrony', label: '非同調' },
  { id: 'weaning', label: '離脱・NPPV' },
  { id: 'drill', label: '基礎の課題' }
] as const satisfies readonly CategoryDef[]

export type VentCategory = (typeof VENT_CATEGORIES)[number]['id']

const _CASES: Record<Exclude<VentCategory, 'drill'>, readonly number[]> = {
  protective: [1, 2, 3, 4, 18, 19],
  obstructive: [5, 6, 7],
  circuit: [8, 9, 22, 25, 26, 27, 28, 29, 30],
  asynchrony: [10, 11, 12, 13, 14, 23, 24],
  weaning: [15, 16, 17, 20, 21]
}

const _id = (prefix: string, n: number) => `${prefix}-${String(n).padStart(3, '0')}`

/** 症例の番号 → 分類(基礎の課題 vd-* はすべて drill) */
export const VENT_CATEGORY_BY_CASE: Readonly<Record<string, VentCategory>> = Object.fromEntries([
  ...Object.entries(_CASES).flatMap(([category, ids]) =>
    ids.map(n => [_id('vt', n), category as VentCategory])
  ),
  ...Array.from({ length: 22 }, (_, i) => [_id('vd', i + 1), 'drill'])
])

/** 症例の一覧(/ventilator/cases.json から。本番のビルドでは空) */
export async function loadVentCases(): Promise<CaseInfo[]> {
  const response = await fetch('/ventilator/cases.json')
  if (!response.ok) throw new Error(`症例の一覧を読めません(${response.status})`)
  const data = (await response.json()) as Record<string, unknown>
  return Object.keys(data).map(id => ({
    id,
    category: VENT_CATEGORY_BY_CASE[id] ?? (id.startsWith('vd-') ? 'drill' : 'protective'),
    problem: 'none'
  }))
}
