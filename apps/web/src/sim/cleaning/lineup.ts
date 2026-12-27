import { DEVICES, EXTRA, type Device } from '@/sim/cleaning/devices'
import type { Collection } from '@/sim/cleaning/collection'

const _key = 'cet:cleaning:lineup:v1'
const _intro: Device[] = ['patient-monitor', 'infusion-pump']
export const STARTERS: readonly Device[] = [..._intro, 'thermometer', 'automatic-blood-pressure']

/** 直近の自動出題だけを端末に覚える。未確定の台をプレイ数には加えない。 */
export function recentDevices(): Device[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(_key) ?? '[]')
    return Array.isArray(ids)
      ? ids.filter((v: unknown): v is Device => DEVICES.some(id => id === v)).slice(0, 3)
      : []
  } catch {
    return []
  }
}
export function rememberDevice(id: Device) {
  try {
    const previous = recentDevices()
      .filter(v => v !== id)
      .slice(0, 2)
    localStorage.setItem(_key, JSON.stringify([id, ...previous]))
  } catch {
    /* 保存できなくても出題は続ける。 */
  }
}

/** 同じ抽選値と開始時の図鑑・直近履歴から同じ順を作る。解放枠とレア枠は別。 */
export function lineup(
  book: Collection,
  draw: number,
  recent: readonly Device[],
  loading = false
): Device[] {
  const first =
    !loading && !recent.length && !book.finished && !DEVICES.some(id => book['plays_' + id])
  const pool: Device[] = [..._intro, 'defibrillator', ...EXTRA]
  shuffle(pool, draw)
  // 直近の繰り返しを避け、未登録、未プレイの順に優先。同順位は抽選順。
  const rank = (id: Device) =>
    Number(recent.includes(id)) * 4 +
    Number(book['rate_' + id] === 1000) * 2 +
    Number(!!book['plays_' + id])
  pool.sort((a, b) => rank(a) - rank(b))
  if (first) return [..._intro, ...pool.filter(id => !_intro.includes(id))]
  // 直近・登録状況による優先順を保ち、最初の1台だけを先頭に移す。
  const index = pool.findIndex(id => STARTERS.includes(id))
  pool.unshift(...pool.splice(index, 1))
  return pool
}

export function shuffle<T>(pool: T[], draw: number) {
  let state = draw >>> 0
  for (let i = pool.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const j = (state >>> 8) % (i + 1)
    const old = pool[i]!
    pool[i] = pool[j]!
    pool[j] = old
  }
}
