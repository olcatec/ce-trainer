import { beforeAll, describe, expect, it } from 'vitest'
import { channelCount, sampleIntervalMs, VentilatorEngine } from '../../engine'
import { loadVentilatorCore, scenarioJson } from '../../__tests__/coreFixture'
import { BreathRecorder, latestCycle } from '../actualBreath'
import { settingsDiagram } from '../settingsDiagram'

beforeAll(() => {
  loadVentilatorCore()
})

/** 症例を seconds 秒流して、ためた波形と確定した設定を返す(events なら呼吸の始まりの出来事も渡す) */
function _run(id: string, seconds: number, events = false) {
  const engine = new VentilatorEngine(scenarioJson(id), '1')
  const recorder = new BreathRecorder(sampleIntervalMs())
  for (let ms = 0; ms < seconds * 1000; ms += 100) {
    const step = engine.step(100)
    recorder.push(step.samples, channelCount())
    if (events) {
      recorder.markBreaths(step.events, step.tick, step.samples.length / channelCount())
    }
  }
  const settings = engine.view().settings as unknown as Record<string, unknown>
  engine.free()
  return { recorder, settings, mode: String(settings['mode']) }
}

describe('実際の 1 周期の切り出し', () => {
  for (const id of ['vt-001', 'vt-017', 'vt-023', 'vt-019', 'vt-020']) {
    it(`${id}: 周期の始まりの 0.5 秒前から、次の始まりの 0.35 秒後まで`, () => {
      const { recorder, settings, mode } = _run(id, 40)
      const breath = recorder.latest(mode, settings)
      expect(breath, mode).not.toBeNull()
      const b = breath!
      expect(b.onset).toBeCloseTo(0.5, 5)
      const at = b.flow.find(pt => pt.t >= b.onset - 1e-9)!
      if (mode === 'APRV') {
        // 解放: 始まりで圧が下がり、流量は吐く向き
        const high = Number(settings['aprv_high_ccm']) / 100
        expect(b.pressure.find(pt => pt.t >= b.onset - 1e-9)!.v).toBeLessThan(high)
        expect(b.flow.some(pt => pt.t > b.onset && pt.t < b.onset + 0.3 && pt.v < -5)).toBe(true)
      } else {
        expect(at.v, mode).toBeGreaterThanOrEqual(3)
        // 始まりの前の 0.3 秒は吸っていない
        const before = b.flow.filter(pt => pt.t >= b.onset - 0.3 && pt.t < b.onset - 0.03)
        expect(Math.max(...before.map(pt => pt.v))).toBeLessThan(3)
      }
      for (const pt of [...b.pressure, ...b.flow]) expect(Number.isFinite(pt.v)).toBe(true)
      // 絵に重ねると、時間の軸と圧の軸に収まる
      const d = settingsDiagram({ mode, values: settings as never, fields: ['mode'], actual: b })
      expect(d.actual).not.toBeNull()
      for (const pt of d.actual!.pressure) {
        expect(pt.t).toBeGreaterThanOrEqual(0)
        expect(pt.t).toBeLessThanOrEqual(d.duration + 1e-9)
        expect(pt.v).toBeLessThanOrEqual(d.pressureMax)
      }
      for (const pt of d.actual!.flow) expect(Math.abs(pt.v)).toBeLessThanOrEqual(d.flowMax)
    })
  }

  it('VCV(vt-001): 周期の長さは設定の回数の周期くらい(患者がトリガーすればそれより短い)', () => {
    const { recorder, settings, mode } = _run('vt-001', 40)
    const b = recorder.latest(mode, settings)!
    const cycle = b.flow[b.flow.length - 1]!.t - b.onset - 0.35
    expect(cycle).toBeLessThanOrEqual(60 / Number(settings['rate_bpm']) + 0.05)
    expect(cycle).toBeGreaterThan(1)
  })

  it('SIMV(vt-023・出来事あり): 強制換気は強制の呼吸から、自発呼吸は自発の呼吸から切り出す', () => {
    const { recorder, settings, mode } = _run('vt-023', 60, true)
    const mandatory = recorder.latest(mode, settings, 'mandatory')
    const spontaneous = recorder.latest(mode, settings, 'spontaneous')
    expect(mandatory).not.toBeNull()
    expect(spontaneous).not.toBeNull()
    // 強制換気の周期は設定の回数の周期くらい、自発呼吸の 1 周期はそれより短い
    const cycle = (b: NonNullable<typeof mandatory>) =>
      b.flow[b.flow.length - 1]!.t - b.onset - 0.35
    // SIMV の強制換気は患者の努力に同期して少し早まる(呼吸ごとのゆらぎで早まり方も変わる)
    expect(cycle(mandatory!)).toBeGreaterThan(60 / Number(settings['rate_bpm']) - 1.5)
    expect(cycle(spontaneous!)).toBeLessThan(cycle(mandatory!))
    // 始まりで吸い始めている
    for (const b of [mandatory!, spontaneous!]) {
      const after = b.flow.filter(pt => pt.t >= b.onset && pt.t < b.onset + 0.2)
      expect(Math.max(...after.map(pt => pt.v))).toBeGreaterThan(2)
    }
    expect(recorder.latest(mode, settings, 'all')?.id).toBe(mandatory!.id)
  })

  it('SIMV: 圧の高い呼吸(強制換気)から切り出す', () => {
    const dt = 0.01
    const p: number[] = []
    const f: number[] = []
    // 強制(圧 25)・自発(圧 13)・強制・自発・強制 を 2.5 秒ずつ
    for (let k = 0; k < 5; k++) {
      const top = k % 2 === 0 ? 25 : 13
      for (let i = 0; i < 250; i++) {
        const insp = i < 80
        p.push(insp ? top : 5)
        f.push(insp ? 40 : i < 150 ? -30 : 0)
      }
    }
    const b = latestCycle({ pressure: p, flow: f, dt, mode: 'SIMV_VC', settings: {} })!
    expect(b).not.toBeNull()
    // 始まりは強制(k = 2 の 500 点目)。1 周期は強制から次の強制まで(5 秒)
    expect(b.id).toBe(500)
    expect(Math.max(...b.pressure.filter(pt => pt.t < 1.3).map(pt => pt.v))).toBe(25)
    expect(b.flow[b.flow.length - 1]!.t).toBeCloseTo(0.5 + 5 + 0.34, 1)
  })

  it('1 周期分そろっていなければ null', () => {
    const f = new Array(300).fill(0).map((_, i) => (i > 100 && i < 150 ? 30 : 0))
    const p = f.map(() => 5)
    expect(latestCycle({ pressure: p, flow: f, dt: 0.01, mode: 'VCV', settings: {} })).toBeNull()
  })

  it('ためる量を超えたら古い方から捨て、通し番号は続く', () => {
    const recorder = new BreathRecorder(10, 1)
    const samples = new Float32Array(150 * 7)
    recorder.push(samples, 7)
    expect(recorder.total).toBe(150)
  })
})
