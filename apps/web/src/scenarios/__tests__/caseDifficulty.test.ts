import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'
import { pickRandomEntry } from '@/components/pacemaker/randomCase'
import {
  applyDifficulty,
  DIFFICULTY_LABEL,
  loadRandomRange,
  RANGE_LABEL,
  saveRandomRange,
  withinRange
} from '@/gamification/difficulty'
import { MESSAGE_KEYS } from '@/i18n/keys'
import type { SimulatorId } from '@/simulators'
import { difficultyOf, difficultyTable } from '../caseDifficulty'
import type { ScenarioEntry } from '../scenarioIndex'

const _dir = (sim: string) => new URL(`../../../../../scenarios/${sim}/`, import.meta.url)

const _ids = (sim: string) =>
  readdirSync(_dir(sim))
    .filter(name => name.endsWith('.yaml'))
    .map(name => name.replace('.yaml', ''))
    .sort()

const _entry = (id: string): ScenarioEntry => ({
  sim: 'pacemaker',
  id,
  version: 1,
  sha256: '',
  path: `pacemaker/${id}.json`
})

describe('症例の難易度の表', () => {
  it.each<SimulatorId>(['pacemaker', 'cath', 'ventilator'])(
    '%s: すべての YAML に難易度があり、表に余分な症例が無い',
    sim => {
      const ids = _ids(sim)
      expect(ids.length).toBeGreaterThan(0)
      expect(Object.keys(difficultyTable(sim)).sort()).toEqual(ids)
    }
  )

  it.each<SimulatorId>(['pacemaker', 'cath', 'ventilator'])(
    '%s: どの級にも 2 つ以上ある(初級だけでも、直前と違う症例を出せる)',
    sim => {
      const levels = Object.values(difficultyTable(sim))
      for (const level of [1, 2, 3]) {
        expect(
          levels.filter(value => value === level).length,
          `級 ${level}`
        ).toBeGreaterThanOrEqual(2)
      }
    }
  )

  it('心カテの表は YAML の tier と同じ', () => {
    for (const id of _ids('cath')) {
      const doc = parse(readFileSync(new URL(`${id}.yaml`, _dir('cath')), 'utf8')) as {
        tier: number
      }
      expect(difficultyOf('cath', id), id).toBe(doc.tier)
    }
  })

  it('表に無い症例は初級', () => {
    expect(difficultyOf('pacemaker', 'pm-999')).toBe(1)
  })

  it('文言はすべて一覧にある', () => {
    for (const key of [...Object.values(DIFFICULTY_LABEL), ...Object.values(RANGE_LABEL)]) {
      expect(MESSAGE_KEYS).toContain(key)
    }
  })
})

describe('難易度の倍率', () => {
  it('初級 ×1・中級 ×1.5・上級 ×2 で、四捨五入した整数', () => {
    expect(applyDifficulty(145, 1)).toBe(145)
    expect(applyDifficulty(145, 2)).toBe(218)
    expect(applyDifficulty(145, 3)).toBe(290)
    expect(applyDifficulty(5, 2)).toBe(8)
    expect(applyDifficulty(0, 3)).toBe(0)
  })

  it('範囲は、その難易度まで', () => {
    expect(withinRange(1, 1)).toBe(true)
    expect(withinRange(2, 1)).toBe(false)
    expect(withinRange(2, 3)).toBe(true)
    expect(withinRange(3, 2)).toBe(false)
  })
})

describe('ランダムの範囲', () => {
  const entries = ['pm-001', 'pm-006', 'pm-015', 'pm-002'].map(_entry)
  const level = (max: 1 | 2 | 3) => (entry: ScenarioEntry) =>
    withinRange(difficultyOf('pacemaker', entry.id), max)

  it('範囲の外は出さない', () => {
    for (let i = 0; i < 50; i++) {
      expect(['pm-001', 'pm-002']).toContain(pickRandomEntry(entries, '', level(1))?.id)
      expect(pickRandomEntry(entries, '', level(2))?.id).not.toBe('pm-015')
    }
  })

  it('直前の症例を避け、範囲に 1 つしか無ければそれを出す', () => {
    const two = ['pm-001', 'pm-015'].map(_entry)
    for (let i = 0; i < 20; i++) {
      expect(pickRandomEntry(entries, 'pm-001', level(1))?.id).toBe('pm-002')
      expect(pickRandomEntry(two, 'pm-001', level(1))?.id).toBe('pm-001')
    }
  })

  it('範囲に 1 つも無ければ全体から選ぶ', () => {
    const hard = ['pm-015', 'pm-016'].map(_entry)
    expect(['pm-015', 'pm-016']).toContain(pickRandomEntry(hard, '', level(1))?.id)
  })
})

describe('ランダムの範囲を覚える', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value)
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('覚えていなければ上級まで。シミュレータごとに覚える', () => {
    expect(loadRandomRange('cath')).toBe(3)
    saveRandomRange('cath', 1)
    expect(loadRandomRange('cath')).toBe(1)
    expect(loadRandomRange('pacemaker')).toBe(3)
  })

  it('壊れた値は上級まで', () => {
    store.set('cet:random-range:cath', '7')
    expect(loadRandomRange('cath')).toBe(3)
  })
})
