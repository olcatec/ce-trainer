import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { channelCount, sampleIntervalMs, VentilatorEngine } from '../engine'
import { parseModelRun, recordModel } from '../modelWave'
import { CAPTURE_WINDOW_MS, changesWaveform, WaveCapture } from '../waveCapture'
import { loadVentilatorCore, scenarioJson } from './coreFixture'

/** 1 点 7 個の波形を n 点(値は点の番号) */
function _samples(n: number, from = 0): Float32Array {
  const out = new Float32Array(n * 7)
  for (let i = 0; i < n; i++) {
    out[i * 7] = from + i
    out[i * 7 + 1] = -(from + i)
    out[i * 7 + 2] = (from + i) * 10
  }
  return out
}

describe('WaveCapture(結果の画面の波形の写し)', () => {
  it('窓の長さだけためて、古い点から順に写す', () => {
    const capture = new WaveCapture(7, 10, 3000)
    capture.push(_samples(160))
    expect(capture.full).toBe(false)
    capture.push(_samples(200, 160))
    expect(capture.full).toBe(true)
    const snapshot = capture.snapshot(null)!
    expect(snapshot.paw).toHaveLength(300)
    expect(snapshot.paw[0]).toBe(60)
    expect(snapshot.paw.at(-1)).toBe(359)
    expect(snapshot.flow.at(-1)).toBe(-359)
    expect(snapshot.vol.at(-1)).toBe(3590)
  })

  it('2 秒に足りなければ写さない(1 呼吸も入らない)', () => {
    const capture = new WaveCapture(7, 10)
    capture.push(_samples(150))
    expect(capture.snapshot(null)).toBeNull()
    capture.push(_samples(60))
    expect(capture.snapshot(null)).not.toBeNull()
  })

  it('始めたときの写しの合図は、波形を変える操作だけ', () => {
    expect(changesWaveform('set_settings')).toBe(true)
    expect(changesWaveform('fix')).toBe(true)
    expect(changesWaveform('answer_question')).toBe(false)
    expect(changesWaveform('draw_abg')).toBe(false)
    expect(changesWaveform('inspect')).toBe(false)
  })
})

describe('模範の操作の後の波形(recordModel)', () => {
  const dir = fileURLToPath(
    new URL('../../../../public/scenarios/ventilator/model/', import.meta.url)
  )
  const files = readdirSync(dir).filter(name => name.endsWith('.json'))

  beforeAll(loadVentilatorCore)

  it('すべての症例・課題に模範の操作がある', () => {
    const ids = new Set(files.map(name => name.split('.')[0]))
    expect(ids.size).toBe(54)
  })

  it.each(files.map(name => [name.split('.')[0]!, name]))(
    '%s: 終わりの直前の 10 秒を写せる',
    (id, name) => {
      const run = parseModelRun(JSON.parse(readFileSync(`${dir}${name}`, 'utf8')))
      expect(run).not.toBeNull()
      const engine = new VentilatorEngine(scenarioJson(id), String(run!.seed))
      const snapshot = recordModel(engine, run!)
      const view = engine.view()
      engine.free()
      expect(snapshot).not.toBeNull()
      expect(snapshot!.paw).toHaveLength(CAPTURE_WINDOW_MS / sampleIntervalMs())
      expect(snapshot!.atMs).toBe(run!.end_ms)
      expect(snapshot!.mode).toBe(view.settings.mode)
      // 波形の最大は、直前の 1 呼吸のピーク圧と食い違わない(同じ窓の中の呼吸)
      if (snapshot!.peakCcm !== null && channelCount() >= 3)
        expect(Math.max(...snapshot!.paw)).toBeGreaterThanOrEqual(snapshot!.peakCcm / 100 - 1.5)
    },
    60_000
  )
})
