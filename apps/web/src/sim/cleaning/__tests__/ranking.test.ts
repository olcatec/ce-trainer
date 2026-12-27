import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { initSync } from '@/wasm/sim-cleaning/sim_cleaning'
import { Board } from '@/sim/cleaning/board'
import { Dirt } from '@/sim/cleaning/dirt'
import { readAgents } from '@/sim/cleaning/readAgents'
import { useRanking } from '@/sim/cleaning/useRanking'
import { replay } from '@/sim/cleaning/rankReplay'
import { rankCall } from '@/sim/cleaning/rankClient'
import { useRush } from '@/sim/cleaning/rush'
import { useEvents } from '@/sim/cleaning/events'
vi.mock('@/sim/cleaning/rankClient', () => ({ rankCall: vi.fn() }))
initSync({
  module: new Uint8Array(
    readFileSync(new URL('../../../wasm/sim-cleaning/sim_cleaning_bg.wasm', import.meta.url))
  )
})
const _rules = readAgents()
const _call = vi.mocked(rankCall)
it('参加者の実際の盤面を格子から再採点。機器、時刻、点の改変を断る', async () => {
  _call
    .mockReset()
    .mockResolvedValueOnce({ nickname: null })
    .mockResolvedValueOnce({ nickname: 'ピカ', draw: 432 })
    .mockResolvedValueOnce({ id: 'one', draw: 987 })
  let ms = 60000
  const ranking = useRanking(ref('user'), () => ms)
  await vi.waitFor(() => expect(ranking.busy.value).toBe(false))
  expect(await ranking.configure('join', 'ピカ')).toBe(true)
  const events = useEvents(
    ref({}),
    345,
    () => false,
    n => ranking.at(n)
  )
  events.pick('rush', false)
  const rush = useRush(events.current, ref(0))
  const dirt = new Dirt()
  for (let step = 0; step < 3; step++) {
    const { device, unit, seed } = events.slot(0)
    const b = new Board(device, dirt, seed, false, _rules, false, false, true, 'full', unit)
    ranking.observe(b, step)
    for (let i = 0; i < 800 && !b.cleared; i++) {
      const [x, y] = b.target()
      b.wipe(x, y, 2, 1, false)
      ms -= 10
      if (i % 2) b.lift()
      if (step === 2) break
    }
    if (step !== 2) {
      expect(b.cleared).toBe(true)
      rush.complete(b.metrics)
      events.advance(true)
      ms -= 200
    } else {
      const report = rush.end(b.metrics)
      _call.mockResolvedValueOnce({ points: report.points })
      ms = 0
      const done = ranking.finish(report)
      b.lift()
      await done
      expect(ranking.status.value).toBe('accepted')
      const data = _call.mock.calls.at(-1)![1].report as {
        rows: { device: string; inputs: number[] }[]
        points: number
      }
      expect(replay(432, data)).toMatchObject({
        completed: 2,
        points: report.points,
        rate: Math.floor(((b.total - b.metrics.remaining) * 1000) / b.total)
      })
      expect(replay(432, { ...data, points: report.points + 100 })).toBeUndefined()
      expect(
        replay(432, { ...data, rows: [data.rows[0], data.rows[0], data.rows[2]] })
      ).toBeUndefined()
      for (const bad of [
        [60000, 0],
        [200, 0, 80, 1],
        [0, -3],
        [1, 1.5],
        [0, 999999],
        Array(48002).fill(0)
      ]) {
        data.rows[2]!.inputs = bad
        expect(replay(432, data)).toBeUndefined()
      }
    }
    b.dispose()
  }
  dirt.dispose()
})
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
