/**
 * ビルドのときに、シナリオの一覧(scripts/build-scenarios.mjs が public/scenarios/index.json に書く)を読む。
 * Astro のページ(一覧・症例ごとのページ)だけが使う。ブラウザでは scenarioIndex.ts の loadScenarioIndex。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseVentScenarioDoc, type ScenarioKind } from '@/sim/ventilator/scenarioDoc'
import { parseScenarioIndex, type ScenarioEntry } from './scenarioIndex'

export function readScenarioIndex(sim: string): ScenarioEntry[] {
  const path = join(process.cwd(), 'public', 'scenarios', 'index.json')
  let data: unknown
  try {
    data = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    throw new Error(`${path} がありません。先に npm run build:scenarios を実行してください`)
  }
  return parseScenarioIndex(data).filter(entry => entry.sim === sim)
}

/** 「症例を選ぶ」の一覧に出す、症例の中身(2026-12-11 オーナー決定: 選ぶときは内容を見せる) */
export interface CaseSummary {
  entry: ScenarioEntry
  diagnosis: string
  /** 植え込みの設定のモード(DDD など) */
  mode: string
  /** 機器・リードの問題(findings の problem。無ければ none) */
  problem: string
}

export function readCaseSummaries(sim: string): CaseSummary[] {
  return readScenarioIndex(sim).map(entry => {
    const path = join(process.cwd(), 'public', 'scenarios', entry.path)
    const doc = JSON.parse(readFileSync(path, 'utf8')) as {
      debrief: { diagnosis: string; problem?: string }
      device: { mode: string }
    }
    return {
      entry,
      diagnosis: doc.debrief.diagnosis,
      mode: doc.device.mode,
      problem: doc.debrief.problem ?? 'none'
    }
  })
}

/** 人工呼吸器マスターの「症例を選ぶ」の一覧に出す中身(症例と基礎の課題を分けて出す) */
export interface VentCaseSummary {
  entry: ScenarioEntry
  kind: ScenarioKind
  diagnosis: string
  /** 始めの設定のモード */
  mode: string
}

export function readVentilatorCaseSummaries(): VentCaseSummary[] {
  return readScenarioIndex('ventilator').map(entry => {
    const path = join(process.cwd(), 'public', 'scenarios', entry.path)
    const doc = parseVentScenarioDoc(readFileSync(path, 'utf8'))
    return { entry, kind: doc.kind, diagnosis: doc.diagnosis, mode: doc.mode }
  })
}
