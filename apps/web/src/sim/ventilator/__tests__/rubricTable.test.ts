/**
 * rubric の目標と指標の対応(rubric.ts の RUBRIC_TARGETS)が、Rust の症例のテスト
 * (crates/sim-ventilator/tests/scenarios.rs の RUBRIC_TARGETS)とスキーマの目標の一覧に合うか。
 * Rust のソースを読んで表の要素を取り出し、並びまで同じことを確かめる(どちらかだけ直したら落ちる)
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { RUBRIC_TARGETS } from '../rubric'
import { TARGET_SPECS } from '../scoreLabels'

const _root = new URL('../../../../../../', import.meta.url)

/** Rust の表の要素(rustfmt で 1 行にも複数行にもなるので、空白をまたいで読む) */
function _rustTable(): { declared: number; entries: [string, string, string][] } {
  const source = readFileSync(new URL('crates/sim-ventilator/tests/scenarios.rs', _root), 'utf8')
  const head = /const RUBRIC_TARGETS: \[\(&str, &str, Bound\); (\d+)\] = \[([\s\S]*?)\n\];/.exec(
    source
  )
  if (!head) throw new Error('scenarios.rs に RUBRIC_TARGETS が見つかりません')
  const entries = [
    ...head[2]!.matchAll(/\(\s*"([a-z0-9_]+)",\s*"([a-z0-9_.]+)",\s*Bound::(Range|Max|Min),?\s*\)/g)
  ].map(match => [match[1]!, match[2]!, match[3]!.toLowerCase()] as [string, string, string])
  return { declared: Number(head[1]), entries }
}

describe('rubric の目標と指標の対応', () => {
  it('Rust の RUBRIC_TARGETS と、要素も並びも同じ', () => {
    const rust = _rustTable()
    expect(rust.entries).toHaveLength(rust.declared)
    expect(RUBRIC_TARGETS.map(entry => [...entry])).toEqual(rust.entries)
  })

  it('スキーマの rubric.targets の名前を全部持つ', () => {
    const schema = JSON.parse(
      readFileSync(new URL('scenarios/schema/ventilator.schema.json', _root), 'utf8')
    ) as { definitions: { rubric: { properties: { targets: { properties: object } } } } }
    const names = Object.keys(schema.definitions.rubric.properties.targets.properties).sort()
    expect(RUBRIC_TARGETS.map(([name]) => name).sort()).toEqual(names)
  })

  it('目標ごとに画面の名前と単位がある', () => {
    expect(Object.keys(TARGET_SPECS).sort()).toEqual(RUBRIC_TARGETS.map(([name]) => name).sort())
  })
})
