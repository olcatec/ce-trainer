import { it, expect, vi } from 'vitest'
import { podium, promotion, weeklyTitle } from '@/sim/cleaning/rankAwards'
import { useStandings, type Standings } from '@/sim/cleaning/useStandings'

const _board: Standings = {
  week: '2026-12-28',
  total: 100,
  rows: [],
  mine: { rank: 2, points: 401 }
}

it('週間称号は同率1位を優先し、10・30・50%の境界を整数で判定する', () => {
  const label = (rank: number, total = 100) =>
    weeklyTitle({ ..._board, total, mine: { rank, points: 401 } })?.label
  expect(label(1, 1)).toBe('週間チャンピオン')
  expect(label(1, 200)).toBe('週間チャンピオン')
  expect(label(10)).toBe('清拭の達人')
  expect(label(10, 99)).toBe('磨きの名手')
  expect(label(30)).toBe('磨きの名手')
  expect(label(31)).toBe('ピカピカ職人')
  expect(label(50)).toBe('ピカピカ職人')
  expect(label(51)).toBe('ラッシュ挑戦者')
  expect(weeklyTitle({ ..._board, week: null })).toBeUndefined()
  expect(weeklyTitle({ ..._board, mine: null })).toBeUndefined()
})
it('同率を同じ段にまとめ、空席や4位は表彰台に出さない', () => {
  const rows = [1, 1, 3, 3, 5].map((rank, i) => ({
    rank,
    points: 100 - rank,
    me: i === 1,
    nickname: '同じ名前'
  }))
  const steps = podium(rows)
  expect(steps.map(step => step.rank)).toEqual([1, 3])
  expect(steps[0]?.winners).toEqual(rows.slice(0, 2))
  expect(steps[1]?.winners).toEqual(rows.slice(2, 4))
  expect(podium([])).toEqual([])
  expect(podium(rows.slice(0, 1))).toHaveLength(1)
})
it('新規と順位上昇を区別し、同順位・未更新・圏外の未参加者には上昇演出を出さない', () => {
  expect(promotion({ ..._board, priorRank: 12 })).toEqual({ first: false, gain: 10 })
  expect(promotion({ ..._board, priorRank: null })).toEqual({ first: true, gain: 0 })
  for (const priorRank of [1, 2, undefined])
    expect(promotion({ ..._board, priorRank })).toBeUndefined()
  expect(promotion({ ..._board, mine: null, priorRank: 10 })).toBeUndefined()
})
it('今回の検証日時だけを渡し、結果画面に戻っても同じ演出を繰り返さない', async () => {
  const data = {
    ..._board,
    total: 1,
    rows: [{ rank: 1, points: 401, nickname: '青空', me: true }],
    mine: { rank: 1, points: 401 },
    period: 'weekly'
  }
  const call = vi
    .fn()
    .mockResolvedValueOnce({ ...data, priorRank: null })
    .mockResolvedValue({ ...data, priorRank: 100 })
  const ranks = useStandings(call)
  ranks.clear(123)
  await ranks.load('weekly')
  expect(call).toHaveBeenCalledWith({ action: 'board', period: 'weekly', after: 123 })
  expect(ranks.states.weekly).toMatchObject({ phase: 'ready', board: { priorRank: null } })
  expect(ranks.celebrate('weekly')).toBe(true)
  expect(ranks.celebrate('weekly')).toBe(false)
  expect(ranks.celebrate('best')).toBe(true)
  await ranks.load('weekly', true)
  const next = ranks.states.weekly
  expect(next.phase === 'ready' && next.board.priorRank).toBeUndefined()
  expect(ranks.celebrate('weekly')).toBe(false)
  ranks.clear()
  expect(ranks.celebrate('weekly')).toBe(true)
  await ranks.load('weekly')
  expect(call).toHaveBeenLastCalledWith({ action: 'board', period: 'weekly' })
})
