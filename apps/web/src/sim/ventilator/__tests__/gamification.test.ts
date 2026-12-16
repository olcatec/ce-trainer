import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Difficulty } from '@/gamification/difficulty'
import { simGamification } from '@/gamification/registry'
import { itemOutcomes } from '@/gamification/types'
import { MESSAGE_KEYS } from '@/i18n/keys'
import { VENT_CATEGORIES, VENT_CATEGORY_BY_CASE } from '../caseCategories'
import { ventilatorGamification, VENT_MAX_POINTS, VENT_POINTS } from '../gamification'
import type { VentJudgment } from '../judge'
import { parseVentScenarioDoc, type VentScenarioDoc } from '../scenarioDoc'

const _dir = fileURLToPath(new URL('../../../../public/scenarios/ventilator/', import.meta.url))
const _docs: VentScenarioDoc[] = readdirSync(_dir)
  .filter(name => /^v[td]-\d+@.*\.json$/.test(name))
  .map(name => parseVentScenarioDoc(readFileSync(`${_dir}${name}`, 'utf8')))

const _part = { yours: null, truth: null, ok: true }

/** すべて正しくできた回の判定 */
function _perfect(doc: VentScenarioDoc, change: Partial<VentJudgment> = {}): VentJudgment {
  return {
    kind: doc.kind,
    targets: Object.entries(doc.rubric.targets).map(([name, target]) => ({
      name,
      path: name,
      bound: 'max',
      target,
      actual: 0,
      ok: true
    })),
    actions: doc.rubric.required_actions.map(action => ({ action, ok: true })),
    findings:
      doc.kind === 'case'
        ? { answered: true, location: _part, problems: _part, asynchrony: _part }
        : null,
    questions: doc.questions.map((question, index) => ({
      index,
      kind: question.type,
      answered: true,
      ok: true,
      picked: [],
      pickedValue: null,
      correctValue: null,
      scale: null,
      correctChoices: [],
      blockedAsks: 0
    })),
    time: { limitMs: doc.timeLimitMs, finishedMs: 1000, waitMs: 0, countedMs: 1000, ok: true },
    targetsMet: true,
    actionsMet: true,
    ...change
  }
}

const _score = (judgment: VentJudgment, difficulty: Difficulty = 1) =>
  ventilatorGamification.score({ judgment, difficulty })
const _case = _docs.find(doc => doc.id === 'vt-008')!
const _drill = _docs.find(doc => doc.id === 'vd-001')!

describe('ventilatorGamification.score', () => {
  it('すべての症例・課題で、満点は ★3 で、上級の倍率をかけたいちばん大きい満点が Firestore のルールの上限と同じ', () => {
    expect(_docs.length).toBeGreaterThanOrEqual(46)
    const best = _docs.map(doc => {
      const result = _score(_perfect(doc), 3)
      expect(result.stars, doc.id).toBe(3)
      expect(result.items.length, doc.id).toBeLessThanOrEqual(30)
      return result.points
    })
    expect(Math.max(...best)).toBe(VENT_MAX_POINTS)
    const rules = readFileSync(
      new URL('../../../../../../firestore.rules', import.meta.url),
      'utf8'
    )
    expect(rules).toContain(`'ventilator': ${VENT_MAX_POINTS},`)
  })

  it('症例: 所見・目標・操作(所見を答えるを除く)・時間を項目にする', () => {
    const result = _score(_perfect(_case))
    expect(result.items.map(item => item.key)).toEqual([
      'finding.location',
      'finding.problems',
      'finding.asynchrony',
      ...Object.keys(_case.rubric.targets).map(name => `target.${name}`),
      'action.inspect.cuff_pilot',
      'action.fix.cuff_pilot',
      'time.in_limit'
    ])
    expect(Object.keys(itemOutcomes(result.items)).every(key => /^[a-z0-9_.]+$/.test(key))).toBe(
      true
    )
  })

  it('目標を外すと ★2 を失い、時間内の点も入らない', () => {
    const perfect = _perfect(_case)
    const missed = _perfect(_case, {
      targets: perfect.targets.map((target, index) => ({ ...target, ok: index > 0 })),
      targetsMet: false
    })
    const result = _score(missed)
    expect(result.starsMet).toEqual([true, false, true])
    expect(result.points).toBe(_score(perfect).points - VENT_POINTS.target - VENT_POINTS.inTime)
  })

  it('時間を過ぎても終えられ、時間の項目と ★3 だけ失う', () => {
    const late = _perfect(_case, {
      time: { limitMs: 1000, finishedMs: 2000, waitMs: 0, countedMs: 2000, ok: false }
    })
    const result = _score(late)
    expect(result.starsMet).toEqual([true, true, false])
    expect(result.items.find(item => item.key === 'time.in_limit')?.ok).toBe(false)
  })

  it('所見を答えなければ所見の 3 問は 0 点で ★1 なし', () => {
    const result = _score(_perfect(_case, { findings: null }))
    expect(result.starsMet[0]).toBe(false)
    expect(result.items.filter(item => item.group === 'findings').every(item => !item.ok)).toBe(
      true
    )
  })

  it('課題: 半分以上の正解で ★1、すべて正解で ★2、時間内なら ★3', () => {
    const perfect = _perfect(_drill)
    const oneWrong = _perfect(_drill, {
      questions: perfect.questions.map((q, index) => ({ ...q, ok: index !== 0 }))
    })
    expect(_score(oneWrong).starsMet).toEqual([true, false, false])
    const allWrong = _perfect(_drill, {
      questions: perfect.questions.map(q => ({ ...q, ok: false }))
    })
    expect(_score(allWrong).stars).toBe(0)
    const unanswered = _perfect(_drill, {
      questions: perfect.questions.map((q, index) => ({ ...q, answered: index !== 0 }))
    })
    expect(_score(unanswered).items.find(item => item.key === 'time.in_limit')?.ok).toBe(false)
  })

  it('登録表から引ける(テスト系)', () => {
    expect(simGamification('ventilator')).toBe(ventilatorGamification)
  })

  it('項目・星・分類の文言が一覧にある', () => {
    const keys = new Set<string>(MESSAGE_KEYS)
    const labels = _docs.flatMap(doc =>
      _score(_perfect(doc)).items.flatMap(item => [item.label, item.prefix ?? item.label])
    )
    for (const label of [
      ...labels,
      ...ventilatorGamification.starLabels,
      ...VENT_CATEGORIES.map(category => category.label)
    ]) {
      expect(keys.has(label), label).toBe(true)
    }
  })
})

describe('分類', () => {
  it('すべての症例・課題が分類の表にある', () => {
    for (const doc of _docs) {
      const category = VENT_CATEGORY_BY_CASE[doc.id]
      expect(category, doc.id).toBeDefined()
      expect(category === 'drill', doc.id).toBe(doc.kind === 'drill')
    }
  })
})
