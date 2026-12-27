import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { initSync } from '@/wasm/sim-cleaning/sim_cleaning'
import { Board } from '@/sim/cleaning/board'
import { Dirt } from '@/sim/cleaning/dirt'
import { readAgents } from '@/sim/cleaning/readAgents'
import { useRanking } from '@/sim/cleaning/useRanking'
import { rankCall } from '@/sim/cleaning/rankClient'
vi.mock('@/sim/cleaning/rankClient', () => ({ rankCall: vi.fn() }))
initSync({
  module: new Uint8Array(
    readFileSync(new URL('../../../wasm/sim-cleaning/sim_cleaning_bg.wasm', import.meta.url))
  )
})
const _rules = readAgents()
const _call = vi.mocked(rankCall)
it('ゲストや未参加の操作は送らない', async () => {
  _call.mockReset().mockResolvedValue({ nickname: null })
  const owner = ref('')
  const rank = useRanking(owner, () => 60000)
  const dirt = new Dirt()
  const board = new Board('patient-monitor', dirt, 1, false, _rules, false, false, true)
  rank.observe(board, 0)
  board.wipe(0, 0, 2, 1, false)
  expect(_call).not.toHaveBeenCalled()
  owner.value = 'user'
  await vi.waitFor(() => expect(_call).toHaveBeenCalledTimes(1))
  board.wipe(0, 0, 2, 1, false)
  expect(_call).toHaveBeenCalledTimes(1)
  board.dispose()
  dirt.dispose()
})

it('再挑戦を止めず、開始の通知は前回の送信より後にする', async () => {
  let release = () => {}
  const wait = new Promise<void>(done => {
    release = done
  })
  _call
    .mockReset()
    .mockResolvedValueOnce({ nickname: 'ピカ', draw: 10 })
    .mockResolvedValueOnce({ id: 'first', draw: 11 })
    .mockImplementationOnce(async () => {
      await wait
      return { points: 1 }
    })
    .mockResolvedValueOnce({ id: 'second', draw: 12 })
  const rank = useRanking(ref('user'), () => 60000)
  await vi.waitFor(() => expect(rank.name.value).toBe('ピカ'))
  const dirt = new Dirt()
  function begin() {
    const b = new Board('patient-monitor', dirt, 1, false, _rules, false, false, true)
    rank.observe(b, 0)
    const [x, y] = b.target()
    b.wipe(x, y, 2, 1, false)
    b.dispose()
  }
  begin()
  const done = rank.finish({
    version: 1,
    rows: [],
    completed: 0,
    durationMs: 60000,
    best: 1,
    points: 1
  })
  await vi.waitFor(() => expect(_call).toHaveBeenCalledTimes(3))
  begin()
  await Promise.resolve()
  expect(_call).toHaveBeenCalledTimes(3)
  release()
  await done
  await vi.waitFor(() => expect(_call).toHaveBeenCalledTimes(4))
  expect(_call.mock.calls.map(([, r]) => r.action)).toEqual(['read', 'start', 'finish', 'start'])
  expect(rank.status.value).toBe('idle')
  dirt.dispose()
})

it('1台目の清拭前に参加設定が届いたら、実際の2台目を先読みし、開始通知は拭くまで待つ', async () => {
  _call
    .mockReset()
    .mockResolvedValueOnce({ nickname: 'ピカ', draw: 456 })
    .mockResolvedValueOnce({ nickname: null })
    .mockResolvedValueOnce({ nickname: 'ピカ', draw: 789 })
    .mockResolvedValueOnce({ id: 'next', draw: 790 })
  const prepare = vi.fn()
  const rank = useRanking(ref('user'), () => 60000, prepare)
  const dirt = new Dirt()
  const b = new Board('patient-monitor', dirt, 1, false, _rules, false, false, true)
  rank.observe(b, 0)
  await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(1))
  expect(rank.at(1)).toBeDefined()
  await rank.configure('leave')
  expect(rank.at(1)).toBeUndefined()
  await rank.configure('join', 'ピカ')
  const next = rank.at(1)
  expect(next).toBeDefined()
  expect(_call.mock.calls.map(([, r]) => r.action)).toEqual(['read', 'leave', 'join'])
  const [x, y] = b.target()
  b.wipe(x, y, 2, 1, false)
  await vi.waitFor(() => expect(_call).toHaveBeenCalledTimes(4))
  expect(rank.at(1)).toEqual(next)
  expect(_call.mock.calls[3]![1]).toEqual({ action: 'start', draw: 789 })
  b.dispose()
  dirt.dispose()
})

it('設定の取得失敗を通信のせいにせず、認証エラーと区別して再取得できる', async () => {
  _call
    .mockReset()
    .mockRejectedValueOnce({ code: 'functions/internal' })
    .mockRejectedValueOnce({ code: 'functions/unauthenticated' })
    .mockResolvedValueOnce({ nickname: null })
  const rank = useRanking(ref('user'), () => 60000)
  await vi.waitFor(() => expect(rank.failed.value).toMatch(/読み込めません/))
  await rank.configure('read')
  expect(rank.failed.value).toMatch(/認証/)
  await rank.configure('read')
  expect(rank.failed.value).toBeUndefined()
})

it('未参加のまま再挑戦したら前の結果を破棄し、期限切れの回は次回からの参加に戻す', async () => {
  _call
    .mockReset()
    .mockResolvedValueOnce({ nickname: null })
    .mockResolvedValueOnce({ id: 'first', draw: 10 })
    .mockResolvedValueOnce({ held: true })
    .mockResolvedValueOnce({ id: 'second', draw: 12 })
    .mockResolvedValueOnce({ held: true })
    .mockRejectedValueOnce({ code: 'functions/out-of-range' })
    .mockResolvedValueOnce({ nickname: 'ピカ', draw: 15 })
  const rank = useRanking(ref('user'), () => 60000)
  await vi.waitFor(() => expect(rank.busy.value).toBe(false))
  const dirt = new Dirt()
  for (const points of [20, 11]) {
    const board = new Board('patient-monitor', dirt, 1, false, _rules, false, false, true)
    rank.observe(board, 0)
    expect(rank.offer.value).toBeUndefined()
    expect(await rank.configure('joinResult', 'ピカ')).toBe(false)
    const [x, y] = board.target()
    board.wipe(x, y, 2, 1, false)
    await rank.finish({ version: 1, completed: 0, rows: [], durationMs: 60000, points, best: 20 })
    expect(rank.offer.value?.report.points).toBe(points)
    board.dispose()
  }
  expect(await rank.configure('joinResult', 'ピカ')).toBe(false)
  expect(rank.failed.value).toMatch(/次のプレイ/)
  expect(rank.offer.value).toBeUndefined()
  expect(await rank.configure('join', 'ピカ')).toBe(true)
  expect(_call.mock.calls.filter(([, req]) => 'report' in req)).toEqual([
    [
      'user',
      expect.objectContaining({ id: 'second', report: expect.objectContaining({ points: 11 }) })
    ]
  ])
  dirt.dispose()
})
