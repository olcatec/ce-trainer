/**
 * 人工呼吸器マスターの症例・基礎の課題の分類(記録のページの星の地図・制覇のバッジ)。案(2026-12-14)。
 * 症例を足したら、ここにも足す(単体テストが、すべての YAML が分類にあることを確かめる)
 */
import type { Difficulty } from '@/gamification/difficulty'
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
  ...Array.from({ length: 24 }, (_, i) => [_id('vd', i + 1), 'drill'])
])

/**
 * 難易度の表(2026-12-16 にオーナーが確定)。
 * 症例 — 初級: 回路・機器の異常が 1 つで点検すれば直せる、または正常な肺の設定。中級: 血液ガスや波形を読んで設定を変える。
 * 上級: 重症の ARDS・APRV・重積発作・非同調の細かい調整。
 * 基礎の課題 — 初級: 測定 1 つ・表示の読み取り・単純な計算。中級: 複数の値を組み合わせる計算と調整。
 * 上級: モードの比較・離脱の判断・新しい機能
 */
const _CASE_DIFFICULTY: Record<Difficulty, readonly number[]> = {
  1: [1, 8, 9, 25, 26, 27, 29, 30],
  2: [2, 4, 5, 10, 12, 15, 16, 17, 20, 21, 22, 28],
  3: [3, 6, 7, 11, 13, 14, 18, 19, 23, 24]
}
const _DRILL_DIFFICULTY: Record<Difficulty, readonly number[]> = {
  1: [1, 2, 8, 11, 12, 13, 20, 22],
  2: [3, 4, 5, 6, 9, 10, 14, 15, 16, 17, 21],
  3: [7, 18, 19, 23, 24]
}

const _byLevel = (prefix: string, table: Record<Difficulty, readonly number[]>) =>
  Object.entries(table).flatMap(([level, ids]) =>
    ids.map(n => [_id(prefix, n), Number(level) as Difficulty] as const)
  )

export const VENT_DIFFICULTY_BY_CASE: Readonly<Record<string, Difficulty>> = Object.fromEntries([
  ..._byLevel('vt', _CASE_DIFFICULTY),
  ..._byLevel('vd', _DRILL_DIFFICULTY)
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
