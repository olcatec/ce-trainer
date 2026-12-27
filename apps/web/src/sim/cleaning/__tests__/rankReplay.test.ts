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
it.each([false, true])(
  '結果で初参加=%s。実際の盤面を再採点し、機器、時刻、点の改変を断る',
  async first => {
    _call.mockReset().mockResolvedValueOnce({ nickname: null })
    if (first) _call.mockResolvedValueOnce({ id: 'one', draw: 432 })
    else
      _call
        .mockResolvedValueOnce({ nickname: 'ピカ', draw: 432 })
        .mockResolvedValueOnce({ id: 'one', draw: 987 })
    let ms = 60000
    const ranking = useRanking(ref('user'), () => ms)
    await vi.waitFor(() => expect(ranking.busy.value).toBe(false))
    if (!first) expect(await ranking.configure('join', 'ピカ')).toBe(true)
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
        if (first && step === 0 && i === 0) {
          await ranking.waitForOrder()
          expect(ranking.at(1)).toBeDefined()
          expect(_call.mock.calls[1]![1]).toEqual({ action: 'startTrial' })
        }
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
        _call.mockResolvedValueOnce(first ? { held: true } : { points: report.points })
        ms = 0
        const done = ranking.finish(report)
        b.lift()
        await done
        if (first) {
          expect(_call.mock.calls.at(-1)![1]).toEqual({ action: 'hold', id: 'one' })
          expect(_call.mock.calls.every(([, data]) => !('report' in data))).toBe(true)
          expect(ranking.name.value).toBe('')
          expect(ranking.offer.value?.report.points).toBe(report.points)
          _call.mockResolvedValueOnce({
            nickname: 'ピカ',
            draw: 987,
            points: report.points,
            acceptedAt: 123
          })
          expect(await ranking.configure('joinResult', 'ピカ')).toBe(true)
          expect(_call.mock.calls.at(-1)![1]).toMatchObject({
            action: 'joinResult',
            nickname: 'ピカ',
            id: 'one'
          })
          expect(await ranking.configure('joinResult', 'ピカ')).toBe(false)
          expect(ranking.offer.value).toBeUndefined()
          expect(ranking.name.value).toBe('ピカ')
        }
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
  }
)
