import { beforeAll, describe, expect, it } from 'vitest'
import {
  channelCount,
  coreVersion,
  runReplay,
  sampleIntervalMs,
  settingsSpec,
  VentilatorEngine
} from '../engine'
import { loadVentilatorCore, scenarioJson } from './coreFixture'

/** crates/sim-ventilator/tests/wasm_baseline.rs の play と同じ操作 */
function _play(engine: VentilatorEngine): void {
  engine.step(30_000)
  engine.apply({ type: 'set_settings', vt_ml: 400, peep_ccm: 700, rate_bpm: 18 })
  engine.step(10_000)
  engine.apply({ type: 'draw_abg' })
  engine.apply({ type: 'inspect', site: 'water_trap' })
  engine.step(125_000)
}

beforeAll(loadVentilatorCore)

describe('VentilatorEngine(WebAssembly)', () => {
  it('版・チャンネルの数・点の間隔を返す', () => {
    expect(coreVersion()).toMatch(/^\d+\.\d+\.\d+$/)
    expect(channelCount()).toBe(7)
    expect(sampleIntervalMs()).toBe(10)
  })

  it('波形は 10 ms ごとに 1 点・1 点につき 7 つの値', () => {
    const engine = new VentilatorEngine(scenarioJson('vt-001'), '1')
    const result = engine.step(1000)
    expect(result.tick).toBe(1000)
    expect(result.samples).toBeInstanceOf(Float32Array)
    expect(result.samples.length).toBe(100 * 7)
    engine.free()
  })

  it('view に画面の口(設定・点検できる箇所・目で見える異常)がある', () => {
    const engine = new VentilatorEngine(scenarioJson('vt-001'), '1')
    const view = engine.view()
    expect(view.settings.mode).toBe('VCV')
    expect(view.inspect_sites.length).toBeGreaterThan(0)
    expect(view.visible).toEqual({ water: [], disconnected: [] })
    expect(view.monitor?.hr_bpm).toBeGreaterThan(0)
    engine.free()
  })

  it('settings_spec はモードごとの項目と範囲を返す', () => {
    const spec = settingsSpec()
    const vcv = spec.modes.find(mode => mode.mode === 'VCV')
    expect(vcv?.fields.find(field => field.field === 'vt_ml')).toMatchObject({
      kind: 'number',
      unit: 'mL',
      min: 100,
      max: 2000,
      step: 10
    })
    expect(spec.alarm_limits.length).toBeGreaterThan(0)
  })

  it('同じ症例・同じ操作で、ネイティブ(Rust)と同じ状態のハッシュになる', () => {
    const engine = new VentilatorEngine(scenarioJson('vt-001'), '7')
    _play(engine)
    expect(engine.view().blood_gases).toHaveLength(4)
    // 基準の値。crates/sim-ventilator/tests/wasm_baseline.rs(ネイティブ)と同じ値でなければならない
    expect(engine.stateHash()).toBe('3b3e96ffbbc64c66')
    const outcome = runReplay(scenarioJson('vt-001'), engine.replay())
    expect(outcome.state_hash).toBe(engine.stateHash())
    expect(outcome.checkpoints_match).toBe(true)
    engine.free()
  })

  it('受け付けられない操作は例外になる', () => {
    const engine = new VentilatorEngine(scenarioJson('vt-001'), '1')
    expect(() => engine.apply({ type: 'inspect', site: 'mask' })).toThrow()
    engine.free()
  })

  it('シナリオが正しくなければ作れない', () => {
    expect(() => new VentilatorEngine('{}', '1')).toThrow()
    expect(() => new VentilatorEngine(scenarioJson('vt-001'), 'abc')).toThrow()
  })
})
