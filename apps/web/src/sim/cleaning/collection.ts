import { addDevice, recent, withRecap } from '@/sim/cleaning/recaps'
import { ALL_FACES } from '@/sim/cleaning/faces'
import { CLEANING_LEVELS, DEVICES, type Device } from '@/sim/cleaning/devices'
import type { PlayResult, SimProfile } from '@/gamification/profileTypes'

export type Collection = Readonly<Record<string, number>>
export const PRINTS = ['無地', '水玉', 'チェック', '波模様'] as const
export function printFor(day: number) {
  return 1 + (day % 3)
}
export function ownsPrint(book: Collection, n: number) {
  return n === 0 || !!((book.prints ?? 0) & (1 << n))
}

export const RANKS = [
  [0, '清拭ルーキー'],
  [2, '清拭サポーター'],
  [4, '磨き上手'],
  [6, '汚れハンター'],
  [8, '仕上げの達人'],
  [10, '清拭リーダー'],
  [12, 'クロスの達人'],
  [20, '機器清拭マスター']
] as const

export function rankAt(count: number) {
  const level = RANKS.filter(([at]) => at <= count).length
  const [start, title] = RANKS[level - 1]!
  const next = RANKS[level]?.[0]
  return {
    level,
    title,
    next,
    progress: next ? Math.floor((100 * (count - start)) / (next - start)) : 100
  }
}
function _int(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
}
export function entry(c: Collection, id: Device) {
  const rate = _int(c['rate_' + id])
  return {
    plays: _int(c['plays_' + id]),
    rate: rate <= 1000 ? rate : 0,
    collected: rate === 1000,
    bestMs: rate === 1000 ? _int(c['ms_' + id]) : 0
  }
}
export function shelf(c: Collection) {
  return DEVICES.filter(id => entry(c, id).collected)
}

/** 初回復元時は既存の星3つも図鑑に載せる。旧記録からタイムは推定しない。 */
export function restore(input: unknown, cases?: SimProfile['cases']): Collection {
  const data: Record<string, number> = {}
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    for (const [key, value] of Object.entries(input)) data[key] = _int(value)
  }
  const finished = _int(data.finished)
  const result: Record<string, number> = {
    finished,
    longest: Math.min(finished, _int(data.longest))
  }
  if (data.cartDay && data.cartDay < 100000) {
    result.cartDay = data.cartDay
    result.prints = _int(data.prints) & 14
  }
  for (const id of DEVICES) {
    const item = entry(data, id)
    const plays = Math.max(item.plays, _int(cases?.[id]?.plays))
    if (!plays) continue
    result['plays_' + id] = plays
    result['rate_' + id] = cases?.[id]?.bestStars === 3 ? 1000 : item.rate
    if (item.bestMs) result['ms_' + id] = item.bestMs
  }
  return result
}

/** 端末とアカウントの両方で、同じ基準で1台分の集計だけを進める。 */
export function recordCollection(c: Collection, result: PlayResult): Record<string, number> {
  const id = DEVICES.find(device => device === result.caseId)
  if (!id) return { ...c }
  const before = entry(c, id)
  const { items, metrics } = result
  const finished = !!(items.areas && items.priority)
  const full = (metrics?.faceMask ?? ALL_FACES) === ALL_FACES
  const candidate = items.complete && full ? _int(metrics?.elapsedMs) : 0
  const rate = items.complete ? 1000 : Math.min(999, _int(metrics?.rate))
  const next: Record<string, number> = {
    ...c,
    finished: _int(c.finished) + Number(finished),
    longest: Math.max(_int(c.longest), finished ? _int(metrics?.combo) : 0),
    ['plays_' + id]: before.plays + 1,
    ['rate_' + id]: Math.max(before.rate, rate)
  }
  const day = _int(metrics?.cartDay)
  if (finished && day && day < 100000 && _int(metrics?.combo) >= 3) {
    next.cartDay = Math.max(day, _int(c.cartDay))
    next.prints = (_int(c.prints) & 14) | (1 << printFor(day))
  }
  if (candidate && (!before.bestMs || candidate < before.bestMs)) next['ms_' + id] = candidate
  if (metrics?.sessionAt && metrics.version) {
    const last = recent(c, 'normal').find(item => item.at === metrics.sessionAt)
    const recap = addDevice(
      last,
      metrics.sessionAt,
      metrics.version,
      rate,
      _int(metrics.elapsedMs),
      _int(metrics.combo),
      CLEANING_LEVELS[id],
      Number(!!items.areas) + Number(!!items.priority) + Number(!!items.complete)
    )
    return withRecap(next, 'normal', recap)
  }
  return next
}
