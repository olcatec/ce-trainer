import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { channelCount, coreVersion, loadCore, PacemakerEngine, runReplay } from '../engine'
import type { Command, SimEvent } from '../types'

const _read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)))

/** 症例のいまの JSON(ファイル名に版と中身のハッシュが入る) */
const _scenarioJson = (id: string) => {
  const dir = fileURLToPath(new URL('../../../../public/scenarios/pacemaker/', import.meta.url))
  const name = readdirSync(dir).find(file => file.startsWith(`${id}@`))
  if (!name) throw new Error(`${id} がありません`)
  return readFileSync(`${dir}${name}`, 'utf8')
}
const _scenario = _scenarioJson('pm-001')

const _startTest: Command = {
  type: 'start_threshold_test',
  chamber: 'v',
  mode: 'VVI',
  rate_bpm: 80,
  av_delay_ms: 180,
  start_amplitude_cv: 150,
  pulse_width_us: 400,
  step_cv: 25,
  beats_per_step: 2
}

/** crates/sim-pacemaker/tests/vvi.rs の play_threshold_test と同じ操作 */
function _play(engine: PacemakerEngine): SimEvent[] {
  const events = [...engine.step(2100).events]
  engine.apply(_startTest)
  events.push(...engine.step(8000).events)
  engine.apply({ type: 'stop_threshold_test' })
  events.push(...engine.step(3000).events)
  engine.apply({ type: 'report_threshold', chamber: 'v', amplitude_cv: 75 })
  engine.apply({ type: 'program', v_amplitude_cv: 150 })
  events.push(...engine.step(2000).events)
  return events
}

beforeAll(() => {
  loadCore(_read('../../../wasm/sim-pacemaker/sim_pacemaker_bg.wasm'))
})

describe('PacemakerEngine(WebAssembly)', () => {
  it('版とチャンネルの数を返す', () => {
    expect(coreVersion()).toMatch(/^\d+\.\d+\.\d+$/)
    expect(channelCount()).toBe(3)
  })

  it('波形は 1 刻みにつき 3 つの値', () => {
    const engine = new PacemakerEngine(_scenario, '1')
    const result = engine.step(500)
    expect(result.tick).toBe(500)
    expect(result.samples).toBeInstanceOf(Float32Array)
    expect(result.samples.length).toBe(500 * 3)
    engine.free()
  })

  it('閾値テストを通すと、閾値 0.75 V・心停止 2.5 秒の指標になる', () => {
    const engine = new PacemakerEngine(_scenario, '42')
    const events = _play(engine)
    const lost = events.filter(e => e.type === 'pace' && e.outcome === 'no_capture_subthreshold')
    expect(lost.length).toBeGreaterThanOrEqual(2)

    const metrics = engine.metrics()
    expect(metrics.a).toBeNull()
    expect(metrics.v.reported_threshold_cv).toBe(75)
    expect(metrics.v.true_threshold_cv).toBe(75)
    expect(metrics.test_duration_ms).toBe(8000)
    expect(metrics.longest_vv_interval_ms).toBe(2500)
    expect(metrics.v.final_amplitude_cv).toBe(150)
    expect(metrics.v.final_true_threshold_cv).toBe(62)

    const view = engine.view()
    expect(view.test).toBeNull()
    expect(view.output).toMatchObject({
      mode: 'VVI',
      rate_bpm: 60,
      v_amplitude_cv: 150,
      v_pulse_width_us: 400
    })
    expect(JSON.stringify(view)).not.toContain('true_threshold')
    engine.free()
  })

  it('リプレイを流し直すと、同じ指標と状態になる', () => {
    const engine = new PacemakerEngine(_scenario, '42')
    _play(engine)
    const replay = engine.replay()
    // 基準の値。crates/sim-pacemaker/tests/vvi.rs(ネイティブ)と同じ値でなければならない
    expect(engine.stateHash()).toBe('3a6d0130d5c89776')
    expect(replay.checkpoints[0]?.state_hash).toBe('484e15751095326a')
    const outcome = runReplay(_scenario, replay)
    expect(outcome.metrics).toEqual(engine.metrics())
    expect(outcome.state_hash).toBe(engine.stateHash())
    expect(outcome.checkpoints_match).toBe(true)
    engine.free()
  })

  it('心房リードのある症例では、モードを変えて心房の閾値を測れる', () => {
    const dual = _scenarioJson('pm-002')
    const engine = new PacemakerEngine(dual, '1')
    engine.step(2000)
    expect(engine.view().has_a_lead).toBe(true)
    expect(engine.view().output.mode).toBe('DDD')
    engine.apply({ ..._startTest, chamber: 'a', mode: 'AAI', start_amplitude_cv: 200 })
    expect(engine.view().output).toMatchObject({
      mode: 'AAI',
      a_amplitude_cv: 200,
      v_amplitude_cv: 350
    })
    const events = engine.step(9000).events
    engine.apply({ type: 'stop_threshold_test' })
    engine.apply({ type: 'report_threshold', chamber: 'a', amplitude_cv: 100 })
    engine.apply({ type: 'program', mode: 'VVI' })
    expect(events.some(e => e.type === 'pace' && e.chamber === 'a')).toBe(true)
    expect(events.some(e => e.type === 'pace' && e.chamber === 'v')).toBe(false)
    const metrics = engine.metrics()
    expect(metrics.a?.true_threshold_cv).toBe(100)
    expect(metrics.a?.reported_threshold_cv).toBe(100)
    expect(metrics.final_mode).toBe('VVI')
    engine.free()
  })

  it('心房リードの無い症例では、心房を使うモードを断る', () => {
    const engine = new PacemakerEngine(_scenario, '1')
    expect(() => engine.apply({ type: 'program', mode: 'DDD' })).toThrow('心房リード')
    engine.free()
  })

  it('受け付けられない操作は例外になる', () => {
    const engine = new PacemakerEngine(_scenario, '1')
    expect(() => engine.apply({ type: 'stop_threshold_test' })).toThrow('テストは始まっていません')
    engine.free()
  })

  it('シナリオが正しくなければ作れない', () => {
    expect(() => new PacemakerEngine('{}', '1')).toThrow()
    expect(() => new PacemakerEngine(_scenario, 'abc')).toThrow()
  })
})
