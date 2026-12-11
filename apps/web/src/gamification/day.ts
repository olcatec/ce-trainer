/** 日本時間の日付(連続日数・今日の症例・同じ日の繰り返しの区切り) */

const _FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

/** 日本時間の YYYY-MM-DD */
export const jstDay = (date: Date): string => _FORMAT.format(date)

/** 前の日(YYYY-MM-DD) */
export function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

/** FNV-1a(32 bit)。今日の症例を、日付とシミュレータから全員同じに決める */
function _hash(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

/** 今日の症例(症例が無ければ null) */
export function dailyCaseId(sim: string, day: string, caseIds: readonly string[]): string | null {
  if (caseIds.length === 0) return null
  const sorted = [...caseIds].sort()
  return sorted[_hash(`${sim}:${day}`) % sorted.length]!
}
