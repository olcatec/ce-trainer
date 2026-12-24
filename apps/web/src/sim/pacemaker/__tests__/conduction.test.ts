import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadCore, PacemakerEngine } from '../engine'
import { baseScenarioJson } from '../explore/baseScenario'
import { ConductionTimeline } from '../explore/conduction'
import { baseState, patchCommands } from '../explore/heartState'
import { presetById, presetProgram, presetState } from '../explore/presets'
import type { SimEvent } from '../types'

const _read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)))

beforeAll(() => {
  loadCore(_read('../../../wasm/sim-pacemaker/sim_pacemaker_bg.wasm'))
})

const context = { aErpMs: 200, vErpMs: 250, vaConductionMs: 0 }
const timeline = (events: SimEvent[], ctx = context) => {
  const line = new ConductionTimeline(() => ctx)
  line.push(events)
  return line
}

describe('刺激伝導系の絵の時間割', () => {
  it('洞調律が伝わると、洞結節 → 房室結節 → ヒス束 → 心室の順に光る', () => {
    const line = timeline([
      { type: 'atrial_activation', tick: 1000, source: 'sinus', av: 'conducted', av_due: 1160 },
      { type: 'beat', tick: 1000, chamber: 'a' },
      { type: 'beat', tick: 1160, chamber: 'v', origin: 'conducted' }
    ])
    expect(line.frame(1005).nodes.sa).toBe(1)
    expect(line.frame(1005).fronts.filter(f => f.region === 'atria')).toHaveLength(1)
    expect(line.frame(1080).nodes.avn).toBe(1)
    expect(line.frame(1080).paths.his.opacity).toBe(0)
    expect(line.frame(1125).paths.his.progress).toBeGreaterThan(0)
    expect(line.frame(1150).paths.lbb.progress).toBeGreaterThan(0)
    const ventricle = line.frame(1200).fronts.find(f => f.region === 'ventricles')
    expect(ventricle?.r).toBeGreaterThan(0)
    // 不応期の色は 250 ms で消える
    expect(line.frame(1300).fronts.some(f => f.region === 'ventricles' && f.fill === 1)).toBe(true)
    expect(line.frame(1600).fronts.some(f => f.region === 'ventricles')).toBe(false)
  })

  it('房室結節で止まると「ブロック」の印が出て、ヒス束は光らない', () => {
    const line = timeline([
      { type: 'atrial_activation', tick: 1000, source: 'sinus', av: 'blocked' }
    ])
    expect(line.frame(1120).marks.some(m => m.kind === 'block' && m.at === 'avn')).toBe(true)
    expect(line.frame(1120).paths.his.opacity).toBe(0)
  })

  it('下りてくる途中で心室を刺激すると、伝導はそこで止まり心室はリードの先から興奮する', () => {
    const line = timeline([
      { type: 'atrial_activation', tick: 1000, source: 'sinus', av: 'conducted', av_due: 1280 },
      {
        type: 'pace',
        tick: 1180,
        chamber: 'v',
        amplitude_cv: 350,
        pulse_width_us: 400,
        outcome: 'capture'
      },
      { type: 'beat', tick: 1180, chamber: 'v', origin: 'paced' }
    ])
    const fronts = line.frame(1300).fronts.filter(f => f.region === 'ventricles')
    expect(fronts).toHaveLength(1)
    expect(fronts[0]).toMatchObject({ cx: 176, cy: 254 })
    expect(line.frame(1300).paths.purkinjeL.opacity).toBe(0)
    expect(line.frame(1181).marks.some(m => m.kind === 'pace' && m.at === 'v')).toBe(true)
  })

  it('補充収縮の不応期に着く伝導は心室へ出ず、不応期の後に着く伝導は描く', () => {
    const line = timeline([
      { type: 'atrial_activation', tick: 1000, source: 'sinus', av: 'conducted', av_due: 1300 },
      { type: 'atrial_activation', tick: 1100, source: 'sinus', av: 'conducted', av_due: 1500 },
      { type: 'beat', tick: 1200, chamber: 'v', origin: 'escape' }
    ])
    // 1300 に着くはずの興奮は補充収縮(1200)の不応期の中なので消え、心室の波は補充収縮の 1 つだけ
    expect(line.frame(1320).fronts.filter(f => f.region === 'ventricles')).toHaveLength(1)
    // 1500 に着く興奮は不応期(250 ms)の後なので描く
    expect(line.frame(1510).fronts.filter(f => f.region === 'ventricles')).toHaveLength(2)
  })

  it('捕捉しない刺激・不応期の刺激には印が出る', () => {
    const pace = (tick: number, outcome: 'no_capture_subthreshold' | 'no_capture_refractory') =>
      ({
        type: 'pace',
        tick,
        chamber: 'v',
        amplitude_cv: 350,
        pulse_width_us: 400,
        outcome
      }) as const
    const line = timeline([
      pace(1000, 'no_capture_subthreshold'),
      pace(2000, 'no_capture_refractory')
    ])
    expect(line.frame(1200).marks.map(m => m.kind)).toContain('noCapture')
    expect(line.frame(2200).marks.map(m => m.kind)).toContain('refractory')
    expect(line.frame(1200).fronts).toHaveLength(0)
  })

  it('室房伝導があると、心室の刺激の後にヒス束を逆に上り、心房が房室結節から興奮する', () => {
    const line = timeline(
      [
        { type: 'beat', tick: 1000, chamber: 'v', origin: 'paced' },
        { type: 'atrial_activation', tick: 1300, source: 'retrograde', av: 'none' }
      ],
      { ...context, vaConductionMs: 300 }
    )
    expect(line.frame(1030).paths.his).toMatchObject({ reverse: true })
    expect(line.frame(1200).nodes.avn).toBe(1)
    expect(line.frame(1320).fronts.find(f => f.region === 'atria')).toMatchObject({
      cx: 150,
      cy: 138
    })
  })
})

describe('コアの出来事(エンジン 0.11.0)', () => {
  const run = (id: string, seconds: number) => {
    const engine = new PacemakerEngine(baseScenarioJson(), '7')
    engine.step(3000)
    const preset = presetById(id)
    engine.apply({ type: 'program', ...presetProgram(preset) })
    for (const command of patchCommands(baseState(), presetState(preset))) engine.apply(command)
    engine.step(3000)
    const events = engine.step(seconds * 1000).events
    engine.free()
    return events.filter(event => event.type === 'atrial_activation')
  }

  it('正常洞調律では心房の興奮がすべて伝わり、160 ms 後に心室へ着く', () => {
    const activations = run('normal', 10)
    expect(activations.length).toBeGreaterThanOrEqual(10)
    for (const event of activations) {
      expect(event).toMatchObject({ source: 'sinus', av: 'conducted' })
      expect((event.av_due ?? 0) - event.tick).toBe(160)
    }
  })

  it('完全房室ブロックではすべて止まり、2:1 では半分が止まる', () => {
    expect(run('cavb', 10).every(event => event.av === 'blocked')).toBe(true)
    const twoToOne = run('two-to-one', 12)
    const blocked = twoToOne.filter(event => event.av === 'blocked').length
    expect(Math.abs(blocked * 2 - twoToOne.length)).toBeLessThanOrEqual(1)
  })

  it('洞徐脈では心房の刺激の興奮(paced)が伝わる', () => {
    const activations = run('sinus-brady', 10)
    expect(activations.some(event => event.source === 'paced' && event.av === 'conducted')).toBe(
      true
    )
  })
})
