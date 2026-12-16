import { beforeAll, describe, expect, it } from 'vitest'
import { VentilatorEngine } from '../engine'
import type { FrameMessage, FromWorker } from '../protocol'
import { SimLoop } from '../simLoop'
import { doneTickOf, nextDoneTick } from '../waits'
import { loadVentilatorCore, scenarioJson } from './coreFixture'

/** 時計を手で進める SimLoop(Worker の代わり) */
function _setup() {
  const engine = new VentilatorEngine(scenarioJson('vt-001'), '3')
  const messages: FromWorker[] = []
  const clock = { now: 0 }
  const loop = new SimLoop(
    engine,
    message => messages.push(message),
    () => clock.now
  )
  // worker.ts と同じく、始めたときに症例の前のレントゲンの中身を送る
  loop.syncXrays(engine.view())
  const frames = () => messages.filter((m): m is FrameMessage => m.type === 'frame')
  return { engine, messages, clock, loop, frames }
}

beforeAll(loadVentilatorCore)

describe('SimLoop(Worker の中の進め方)', () => {
  it('実時間 × 速さだけ進め、フレームに波形と view を入れる', () => {
    const { loop, clock, frames } = _setup()
    clock.now = 100
    loop.frame()
    expect(frames().at(-1)?.tick).toBe(100)
    expect(frames().at(-1)?.samples.length).toBe(10 * 7)
    loop.setSpeed(4)
    clock.now = 200
    loop.frame()
    expect(frames().at(-1)?.tick).toBe(500)
    expect(frames().at(-1)?.view.tick).toBe(500)
  })

  it('一時停止の間は進まない', () => {
    const { loop, clock, frames } = _setup()
    loop.setSpeed(0)
    clock.now = 1000
    loop.frame()
    expect(frames()).toHaveLength(0)
  })

  it('採血の結果が出る刻みまで早送りし、着いたら skipped を返す', () => {
    const { loop, clock, messages, frames } = _setup()
    loop.command(1, { type: 'draw_abg' })
    const result = messages.find(m => m.type === 'command_result')
    if (result?.type !== 'command_result') throw new Error('command_result')
    expect(result.error).toBeUndefined()
    const until = doneTickOf(result.view, 'abg')
    expect(until).toBe(120_000)
    expect(nextDoneTick(result.view)).toBe(120_000)
    loop.skip(2, until!)
    for (let i = 0; i < 10_000 && !messages.some(m => m.type === 'skipped'); i++) {
      clock.now += 16
      loop.frame()
    }
    expect(messages.find(m => m.type === 'skipped')).toEqual({
      type: 'skipped',
      id: 2,
      tick: 120_000
    })
    const last = frames().at(-1)!
    expect(last.tick).toBe(120_000)
    expect(last.events.some(event => event.type === 'blood_gas_result')).toBe(true)
    expect(last.view.abg_done_tick).toBeNull()
    expect(nextDoneTick(last.view)).toBeNull()
    // 早送りの後は、待っていた間の時間を足さずに実時間へ戻る
    clock.now += 50
    loop.frame()
    expect(frames().at(-1)?.tick).toBe(120_050)
  })

  it('点検の結果が出る刻みを読める', () => {
    const { loop, messages } = _setup()
    loop.command(1, { type: 'inspect', site: 'water_trap' })
    const result = messages.at(-1)
    if (result?.type !== 'command_result') throw new Error('command_result')
    expect(doneTickOf(result.view, 'bedside')).toBeGreaterThan(0)
    expect(doneTickOf(result.view, 'xray')).toBeNull()
  })

  it('レントゲンの記録の中身を、始めたときと撮影の後に 1 回ずつ xrays で送る', () => {
    const { loop, clock, messages, engine } = _setup()
    const xrays = () => messages.filter(m => m.type === 'xrays')
    const initial = engine.view().chest_xrays.length
    expect(xrays()).toHaveLength(initial > 0 ? 1 : 0)
    // 送った記録は送り直さない
    loop.syncXrays(engine.view())
    expect(xrays()).toHaveLength(initial > 0 ? 1 : 0)
    loop.command(1, { type: 'xray' })
    const result = messages.find(m => m.type === 'command_result')
    if (result?.type !== 'command_result') throw new Error('command_result')
    expect(result.error).toBeUndefined()
    const until = doneTickOf(result.view, 'xray')!
    expect(until).toBeGreaterThan(0)
    loop.skip(2, until)
    for (let i = 0; i < 10_000 && !messages.some(m => m.type === 'skipped'); i++) {
      clock.now += 16
      loop.frame()
    }
    const sent = xrays()
    const last = sent.at(-1)
    if (last?.type !== 'xrays') throw new Error('xrays')
    expect(sent).toHaveLength((initial > 0 ? 1 : 0) + 1)
    expect(last.records).toHaveLength(1)
    const summary = engine.view().chest_xrays.at(-1)!
    expect(last.records[0]!.index).toBe(summary.index)
    expect(last.records[0]!.chest.zones.length).toBeGreaterThan(0)
    // 送った後は、同じ記録を送り直さない
    clock.now += 100
    loop.frame()
    expect(xrays()).toHaveLength(sent.length)
  })

  it('受け付けられない操作は error に理由を入れる', () => {
    const { loop, messages } = _setup()
    loop.command(1, { type: 'inspect', site: 'mask' })
    const result = messages.at(-1)
    expect(result?.type === 'command_result' && result.error).toBeTruthy()
  })

  it('finish で指標とリプレイを返し、その後は進まない', () => {
    const { loop, clock, messages } = _setup()
    // 1 回のフレームで進めるのは 400 刻みまで(止まっていたタブで一気に進めない)
    clock.now = 2000
    loop.frame()
    loop.finish({ engineVersion: 'x', wasmSha256: 'y' })
    const finished = messages.at(-1)
    expect(finished?.type).toBe('finished')
    if (finished?.type !== 'finished') return
    expect(finished.stateHash).toMatch(/^[0-9a-f]{16}$/)
    expect(finished.metrics.finished_tick).toBe(400)
    const count = messages.length
    clock.now = 3000
    loop.frame()
    expect(messages).toHaveLength(count)
  })
})
