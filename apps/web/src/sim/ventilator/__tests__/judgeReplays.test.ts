/**
 * 症例のリプレイ(scenarios/ventilator/replays/)を WebAssembly のコアで流し、judge.ts の判定が
 * Rust の症例のテスト(tests/scenarios.rs の check_rubric)と同じ結果になるか。
 * - 模範(model)の run は目標をすべて満たし、行うべき操作もすべてしている
 * - 何もしない(untreated)の run は目標を 1 つ以上満たさない
 * - リプレイの期待に書いた所見・問いの正誤(metrics.findings.*_correct・metrics.questions.N.correct)と、判定が同じ
 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { beforeAll, describe, expect, it } from 'vitest'
import { VentilatorEngine } from '../engine'
import { judge, type VentJudgment } from '../judge'
import { parseVentScenarioDoc } from '../scenarioDoc'
import type { Command, Metrics } from '../types'
import { loadVentilatorCore, scenarioJson } from './coreFixture'

interface Run {
  name: string
  seed: number
  end_ms: number
  commands?: { at_ms: number; command: Command }[]
  expect?: Record<string, unknown>
}

const _dir = fileURLToPath(
  new URL('../../../../../../scenarios/ventilator/replays/', import.meta.url)
)
const _ids = readdirSync(_dir)
  .filter(name => name.endsWith('.yaml'))
  .map(name => name.slice(0, -5))

function _advance(engine: VentilatorEngine, tick: number): void {
  while (engine.tick() < tick) {
    const before = engine.tick()
    engine.step(Math.min(tick - before, 100_000))
    if (engine.tick() === before) break
  }
}

/** Rust の play と同じ: 操作を刻みの順に送り、end_ms で終える */
function _play(json: string, run: Run): Metrics {
  const engine = new VentilatorEngine(json, String(run.seed))
  for (const timed of run.commands ?? []) {
    _advance(engine, timed.at_ms)
    engine.apply(timed.command)
  }
  _advance(engine, run.end_ms)
  if (!engine.view().finished) engine.apply({ type: 'finish' })
  const metrics = engine.metrics()
  engine.free()
  return metrics
}

/** リプレイの期待のうち、所見・問いの正誤を判定の値と照らす */
function _expectedAnswers(judgment: VentJudgment, expectations: Record<string, unknown>): void {
  for (const [path, expected] of Object.entries(expectations)) {
    const question = /^metrics\.questions\.(\d+)\.correct$/.exec(path)
    if (question) {
      expect(judgment.questions[Number(question[1])]?.ok, path).toBe(expected)
      continue
    }
    const finding = /^metrics\.findings\.(location|problems|asynchrony)_correct$/.exec(path)
    if (finding) {
      const part = finding[1] as 'location' | 'problems' | 'asynchrony'
      expect(judgment.findings?.[part].ok, path).toBe(expected)
    }
  }
}

beforeAll(loadVentilatorCore)

describe('judge(症例のリプレイ)', () => {
  it.each(_ids)(
    '%s',
    id => {
      const json = scenarioJson(id)
      const doc = parseVentScenarioDoc(json)
      const runs = (parse(readFileSync(`${_dir}${id}.yaml`, 'utf8')) as { runs: Run[] }).runs
      for (const run of runs) {
        const judgment = judge(_play(json, run), doc.rubric, doc)
        const label = `${id} / ${run.name}`
        if (run.name === 'model') {
          const misses = judgment.targets.filter(target => !target.ok)
          expect(misses, `${label}: 満たさない目標`).toEqual([])
          expect(
            judgment.actions.filter(action => !action.ok),
            `${label}: していない操作`
          ).toEqual([])
        }
        if (run.name === 'untreated') {
          expect(judgment.targetsMet, `${label}: 何もしないのに目標を全部満たす`).toBe(false)
        }
        _expectedAnswers(judgment, run.expect ?? {})
      }
    },
    60_000
  )
})
