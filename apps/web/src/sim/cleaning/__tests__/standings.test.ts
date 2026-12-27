import { expect, it, vi } from 'vitest'
import { useStandings, weekRange } from '@/sim/cleaning/useStandings'

const _row = { nickname: '青空', me: true, points: 140, rank: 1 }
const _data = {
  period: 'weekly',
  week: '2026-12-28',
  total: 1,
  rows: [_row],
  mine: { rank: 1, points: 140 }
}
it('週間の終了と手動更新、再挑戦時にだけ新しい順位を取り直す', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-03T23:59:59+09:00'))
  try {
    const call = vi.fn().mockResolvedValue(_data)
    const ranks = useStandings(call)
    await Promise.all([ranks.load('weekly'), ranks.load('weekly')])
    await ranks.load('weekly')
    expect(call).toHaveBeenCalledTimes(1)
    const { period, ...board } = _data
    expect(call).toHaveBeenCalledWith({ action: 'board', period })
    expect(ranks.states.weekly).toMatchObject({ phase: 'ready', board })
    expect(weekRange(_data.week)).toBe('12/28〜1/3')
    now.mockReturnValue(Date.parse('2027-01-04T00:00:00+09:00'))
    await ranks.load('weekly')
    await ranks.load('weekly', true)
    ranks.clear()
    await ranks.load('weekly')
    expect(call).toHaveBeenCalledTimes(4)
  } finally {
    now.mockRestore()
  }
})
it('退会や更新前の応答を捨て、歴代と週間の通信失敗を分離する', async () => {
  let done: (data: typeof _data) => void = () => {}
  const call = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<typeof _data>(resolve => {
          done = resolve
        })
    )
    .mockResolvedValueOnce({ ..._data, rows: [], total: 0, mine: null })
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce({ ..._data, period: 'best', week: null })
  const ranks = useStandings(call)
  const previous = ranks.load('weekly')
  ranks.clear()
  await ranks.load('weekly')
  done(_data)
  await previous
  await ranks.load('best')
  expect(ranks.states.weekly).toMatchObject({ phase: 'ready', board: { mine: null, total: 0 } })
  expect(ranks.states.best.phase).toBe('error')
  await ranks.load('best', true)
  expect(ranks.states.best.phase).toBe('ready')
})
it('期間の取り違え、欠損、不正な順位や得点では順位表を表示しない', async () => {
  for (const response of [
    { week: null },
    { period: 'best' },
    { total: 2 },
    { mine: { rank: 2, points: 10 } },
    { rows: [{ ..._row, rank: 2 }] },
    { rows: [{ ..._row, points: -1 }] },
    { rows: [{ ..._row, nickname: 1 }] }
  ]) {
    const ranks = useStandings(() => Promise.resolve({ ..._data, ...response }))
    await ranks.load('weekly')
    expect(ranks.states.weekly.phase).toBe('error')
  }
})
