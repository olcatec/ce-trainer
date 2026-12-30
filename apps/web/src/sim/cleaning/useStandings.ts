import { shallowReactive } from 'vue'

export const PERIODS = ['weekly', 'best'] as const
export type Period = (typeof PERIODS)[number]
type Place = { points: number; rank: number }
export type Row = Place & { me: boolean; nickname: string }
export type Standings = {
  week: string | null
  total: number
  mine: Place | null
  rows: Row[]
  priorRank?: number | null
}
type State =
  { phase: 'idle' | 'loading' | 'error' } | { phase: 'ready'; board: Standings; until: number }

function _place(data: unknown, total: number): data is Place {
  return (
    !!data &&
    typeof data === 'object' &&
    'points' in data &&
    typeof data.points === 'number' &&
    Number.isSafeInteger(data.points) &&
    data.points > 0 &&
    'rank' in data &&
    typeof data.rank === 'number' &&
    Number.isSafeInteger(data.rank) &&
    data.rank > 0 &&
    data.rank <= total
  )
}

function _parse(period: Period, data: Record<string, unknown>): Standings {
  const { week, total, mine, rows } = data
  if (
    data.period !== period ||
    typeof total !== 'number' ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    (mine !== null && !_place(mine, total)) ||
    !Array.isArray(rows) ||
    rows.length !== Math.min(10, total)
  )
    throw Error('board')
  if (
    week !== null &&
    (typeof week !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(week) ||
      !Number.isFinite(Date.parse(week)))
  )
    throw Error('week')
  if ((period === 'weekly') !== (week !== null)) throw Error('period')
  let last: Row | undefined
  const result = rows.map((r: unknown, index): Row => {
    if (
      !_place(r, total) ||
      !('nickname' in r) ||
      typeof r.nickname !== 'string' ||
      !r.nickname ||
      r.nickname.length > 24 ||
      !('me' in r) ||
      typeof r.me !== 'boolean' ||
      (last && r.points > last.points) ||
      r.rank !== (last?.points === r.points ? last.rank : index + 1) ||
      (r.me && (mine?.points !== r.points || mine.rank !== r.rank))
    )
      throw Error('row')
    last = { points: r.points, rank: r.rank, nickname: r.nickname, me: r.me }
    return last
  })
  const priorRank = data.priorRank
  const board = { week, total, mine, rows: result }
  if (!mine || priorRank === undefined) return board
  if (
    priorRank === null ||
    (typeof priorRank === 'number' &&
      Number.isSafeInteger(priorRank) &&
      priorRank >= mine.rank &&
      priorRank <= total)
  )
    return { ...board, priorRank }
  return board
}

export function weekRange(week: string) {
  const monday = Date.parse(week)
  const label = (ms: number) => {
    const day = new Date(ms)
    return day.getUTCMonth() + 1 + '/' + day.getUTCDate()
  }
  return label(monday) + '〜' + label(monday + 6 * 86400000)
}

// 結果と順位表の往復で二重取得しない。設定変更・得点確定前の応答は破棄する。
export function useStandings(
  call: (request: Record<string, unknown>) => Promise<Record<string, unknown>>
) {
  const states = shallowReactive<Record<Period, State>>({
    weekly: { phase: 'idle' },
    best: { phase: 'idle' }
  })
  let after: number | undefined
  const celebrated = new Set<Period>()
  function clear(acceptedAt?: unknown) {
    after =
      typeof acceptedAt === 'number' && Number.isSafeInteger(acceptedAt) ? acceptedAt : undefined
    celebrated.clear()
    for (const key of PERIODS) states[key] = { phase: 'idle' }
  }
  async function load(period: Period, refresh = false) {
    const before = states[period]
    if (
      before.phase === 'loading' ||
      (!refresh && before.phase === 'ready' && before.until > Date.now())
    )
      return
    const request = { phase: 'loading' } as const
    states[period] = request
    try {
      const board = _parse(
        period,
        await call({ action: 'board', period, ...(after !== undefined ? { after } : {}) })
      )
      const nextWeek = board.week
        ? Date.parse(board.week + 'T00:00:00+09:00') + 7 * 86400000
        : Infinity
      if (states[period] === request)
        states[period] = { phase: 'ready', board, until: Math.min(Date.now() + 30000, nextWeek) }
    } catch {
      if (states[period] === request) states[period] = { phase: 'error' }
    }
  }
  function celebrate(period: Period) {
    if (celebrated.has(period)) return false
    celebrated.add(period)
    return true
  }
  return { states, load, clear, celebrate }
}
