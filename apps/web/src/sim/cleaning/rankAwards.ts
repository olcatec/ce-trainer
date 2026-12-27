import type { Row, Standings } from '@/sim/cleaning/useStandings'

// 週間順位が変わるたびに更新する。全期間の累計台数で獲得する称号とは別。
export const WEEKLY_TITLES = [
  { label: '週間チャンピオン', rule: '今週の1位', percent: 0 },
  { label: '清拭の達人', rule: '上位10%以内', percent: 10 },
  { label: '磨きの名手', rule: '上位30%以内', percent: 30 },
  { label: 'ピカピカ職人', rule: '上位50%以内', percent: 50 },
  { label: 'ラッシュ挑戦者', rule: '今週の記録あり', percent: 100 }
] as const

export function weeklyTitle(board: Standings | undefined) {
  if (!board?.week || !board.mine) return
  const { rank } = board.mine
  return WEEKLY_TITLES.find(title => rank === 1 || rank * 100 <= board.total * title.percent)
}

export function promotion(board: Standings) {
  if (!board.mine || board.priorRank === undefined) return
  if (board.priorRank === null) return { first: true, gain: 0 }
  if (board.priorRank > board.mine.rank)
    return { first: false, gain: board.priorRank - board.mine.rank }
}

// 同率なら同じ色の台に並べ、飛んだ順位の空席は作らない。
export function podium(rows: Row[]) {
  return [1, 2, 3].flatMap(rank => {
    const winners = rows.filter(row => row.rank === rank)
    return winners.length ? [{ rank, winners, points: winners[0]!.points }] : []
  })
}
