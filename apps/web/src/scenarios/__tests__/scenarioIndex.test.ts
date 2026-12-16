import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseScenarioIndex } from '../scenarioIndex'

const _entry = {
  sim: 'pacemaker',
  id: 'pm-001',
  version: 1,
  sha256: 'abc',
  path: 'pacemaker/pm-001@1.json'
}

describe('parseScenarioIndex', () => {
  it('正しい形を一覧にする', () => {
    expect(parseScenarioIndex({ format: 1, scenarios: [_entry] })).toEqual([_entry])
  })

  it('形式の版が違えば断る', () => {
    expect(() => parseScenarioIndex({ format: 2, scenarios: [] })).toThrow()
  })

  it('項目が欠けていれば断る', () => {
    const rest: Record<string, unknown> = { ..._entry }
    delete rest.path
    expect(() => parseScenarioIndex({ format: 1, scenarios: [rest] })).toThrow('path')
  })

  it('版が整数でなければ断る', () => {
    expect(() =>
      parseScenarioIndex({ format: 1, scenarios: [{ ..._entry, version: 1.5 }] })
    ).toThrow()
    expect(() => parseScenarioIndex({ format: 1, scenarios: [{ ..._entry, model: '' }] })).toThrow()
  })

  it('ビルドで作った一覧を読める', () => {
    const path = fileURLToPath(new URL('../../../public/scenarios/index.json', import.meta.url))
    const entries = parseScenarioIndex(JSON.parse(readFileSync(path, 'utf8')))
    expect(entries.some(entry => entry.id === 'pm-001')).toBe(true)
    // 症例の内容が一覧から読めないこと(人工呼吸器の model は模範の操作のファイルの場所だけ)
    for (const entry of entries) {
      const keys = ['id', 'path', 'sha256', 'sim', 'version']
      if (entry.sim === 'ventilator') keys.splice(1, 0, 'model')
      expect(Object.keys(entry).sort()).toEqual(keys)
    }
    for (const entry of entries.filter(item => item.model))
      expect(entry.model).toMatch(/^ventilator\/model\/[a-z]{2}-\d{3}\.[0-9a-f]{12}\.json$/)
    for (const entry of entries) expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/)
  })
})
