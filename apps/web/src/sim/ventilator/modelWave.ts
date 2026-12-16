/**
 * 結果の画面の「模範の操作の後の波形」。ビルドで書き出した模範の操作(scripts/build-scenarios.mjs の modelRun)を、
 * 同じコアで最後まで流し、終わりの直前の窓を写しにする。プレイとは別の Worker で回す(modelWorker.ts)
 */
import type { ScenarioEntry } from '@/scenarios/scenarioIndex'
import { channelCount, sampleIntervalMs, type VentilatorEngine } from './engine'
import type { Command } from './types'
import { CAPTURE_WINDOW_MS, WaveCapture, type WaveSnapshot } from './waveCapture'

export interface ModelRun {
  seed: number
  end_ms: number
  commands: { at_ms: number; command: Command }[]
}

/** 刻み tick まで進める。窓に入る所からは波形をためる */
function _advance(engine: VentilatorEngine, tick: number, capture: WaveCapture, from: number) {
  while (engine.tick() < tick) {
    const before = engine.tick()
    // 窓に入る前は大きく進め、波形を捨てる。窓の中は 1 秒ずつ(ためる量を抑える)
    const step =
      before < from
        ? Math.min(tick, from, before + 100_000) - before
        : Math.min(tick - before, 1000)
    const result = engine.step(Math.max(1, step))
    if (engine.tick() > from) capture.push(result.samples)
    if (engine.tick() === before) break
  }
}

/** 模範の操作を流して、終わりの直前の窓を写しにする(Rust のリプレイと同じく、刻みの順に操作を送る) */
export function recordModel(engine: VentilatorEngine, run: ModelRun): WaveSnapshot | null {
  const capture = new WaveCapture(channelCount(), sampleIntervalMs())
  const from = Math.max(0, run.end_ms - CAPTURE_WINDOW_MS)
  for (const timed of run.commands) {
    _advance(engine, timed.at_ms, capture, from)
    engine.apply(timed.command)
  }
  _advance(engine, run.end_ms, capture, from)
  return capture.snapshot(engine.view())
}

/** 形を確かめて読む。違えば null(図を出さないだけにする) */
export function parseModelRun(data: unknown): ModelRun | null {
  if (typeof data !== 'object' || data === null) return null
  const run = data as Partial<ModelRun>
  if (!Number.isInteger(run.seed) || !Number.isInteger(run.end_ms) || !Array.isArray(run.commands))
    return null
  return run as ModelRun
}

/** 症例の模範の操作の後の波形を、別の Worker で作る。模範の操作が無い・作れなければ null */
export async function loadModelWave(
  entry: ScenarioEntry,
  scenarioJson: string
): Promise<WaveSnapshot | null> {
  if (!entry.model) return null
  const response = await fetch(`/scenarios/${entry.model}`)
  if (!response.ok) return null
  const run = parseModelRun(await response.json())
  if (!run) return null
  const worker = new Worker(new URL('./modelWorker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<WaveSnapshot | null>(resolve => {
      worker.onmessage = (event: MessageEvent<{ snapshot: WaveSnapshot | null }>) =>
        resolve(event.data.snapshot)
      worker.onerror = () => resolve(null)
      worker.postMessage({ scenarioJson, run })
    })
  } finally {
    worker.terminate()
  }
}
