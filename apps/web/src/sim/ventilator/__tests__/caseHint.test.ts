import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { HINT_AFTER_MS, hintTabs } from '../caseHint'
import { LOCATION_OPTIONS } from '../findingsOptions'
import { parseVentScenarioDoc } from '../scenarioDoc'
import { scenarioJson } from './coreFixture'

describe('症例の案内の印(caseHint)', () => {
  it('印は 3 分経ってから', () => {
    expect(HINT_AFTER_MS).toBe(180_000)
  })

  it('所見の病態の場所のすべてに、印を出す画面がある', () => {
    for (const option of LOCATION_OPTIONS) expect(hintTabs(option.id).length).toBeGreaterThan(0)
    expect(hintTabs(null)).toEqual([])
  })

  it('回路・供給の問題は回路点検、設定の問題は呼吸器の画面に出す', () => {
    expect(hintTabs('tube_circuit')).toEqual(['device'])
    expect(hintTabs('supply')).toEqual(['device'])
    expect(hintTabs('settings')).toEqual(['control'])
  })

  it('すべての症例で正解の病態の場所を読め、基礎の課題は null', () => {
    const dir = fileURLToPath(new URL('../../../../public/scenarios/ventilator/', import.meta.url))
    const ids = readdirSync(dir)
      .filter(name => name.endsWith('.json'))
      .map(name => name.split('@')[0]!)
    for (const id of ids) {
      const doc = parseVentScenarioDoc(scenarioJson(id))
      if (doc.kind === 'case') expect(hintTabs(doc.problemLocation).length, id).toBeGreaterThan(0)
      else expect(doc.problemLocation, id).toBeNull()
    }
  })
})
