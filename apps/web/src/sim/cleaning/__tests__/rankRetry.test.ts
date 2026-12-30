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
it('初参加の応答前に再挑戦しても、登録と競合せず参加者として次の得点を送る', async () => {
  let release = () => {}
  const joining = new Promise<void>(done => {
    release = done
  })
  _call
    .mockReset()
    .mockResolvedValueOnce({ nickname: null })
    .mockResolvedValueOnce({ id: 'trial', draw: 10 })
    .mockResolvedValueOnce({ held: true })
    .mockImplementationOnce(async () => {
      await joining
      return { nickname: 'ピカ', draw: 11, points: 12, acceptedAt: 123 }
    })
    .mockResolvedValueOnce({ id: 'next', draw: 12 })
    .mockResolvedValueOnce({ points: 24 })
  const rank = useRanking(ref('user'), () => 60000)
  await vi.waitFor(() => expect(rank.busy.value).toBe(false))
  const dirt = new Dirt()
  function begin() {
    const board = new Board('patient-monitor', dirt, 1, false, _rules, false, false, true)
    rank.observe(board, 0)
    const [x, y] = board.target()
    board.wipe(x, y, 2, 1, false)
    board.dispose()
  }
  begin()
  const report = {
    version: 1,
    completed: 0,
    rows: [],
    durationMs: 60000 as const,
    points: 12,
    best: 12
  }
  await rank.finish(report)
  const join = rank.configure('joinResult', 'ピカ')
  begin()
  await vi.waitFor(() => expect(_call.mock.calls[3]?.[1].action).toBe('joinResult'))
  expect(_call).toHaveBeenCalledTimes(4)
  release()
  expect(await join).toBe(true)
  await rank.waitForOrder()
  expect(rank.at(1)).toBeDefined()
  await rank.finish({ ...report, points: 24 })
  expect(_call.mock.calls[4]![1]).toEqual({ action: 'start', draw: 11 })
  expect(_call.mock.calls[5]![1]).toMatchObject({
    action: 'finish',
    id: 'next',
    report: { points: 24 }
  })
  expect(rank.status.value).toBe('accepted')
  dirt.dispose()
})
