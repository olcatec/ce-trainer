import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { parseCathCase, type CathCaseDoc } from '@/sim/cath/quiz/caseDoc'
import { createCathPool } from '@/sim/cath/quiz/casePool'
import { lesionFindings, SEGMENT_GROUPS } from '@/sim/cath/quiz/findings'
import { cathGamification } from '@/sim/cath/quiz/gamification'
import { judgeCath, type CathAnswer } from '@/sim/cath/quiz/judge'
import { targetOf } from '@/sim/cath/quiz/judgeLesion'
import type { ViewSummary } from '@/sim/cath/quiz/viewLog'

const _dir = fileURLToPath(new URL('../../../../../../scenarios/cath/', import.meta.url))
const _docs = readdirSync(_dir)
  .filter(file => file.endsWith('.yaml'))
  .map(file => parseCathCase(JSON.stringify(parse(readFileSync(_dir + file, 'utf8')))))
const _views = [
  { lao: 30, cranial: 0 },
  { lao: -30, cranial: 0 }
]
const _both: ViewSummary = { vessels: ['lca', 'rca'], views: { lca: _views, rca: _views } }
const _answer = (doc: CathCaseDoc) =>
  doc.lesions.map(l => ({
    segment: l.segment,
    severity: targetOf(doc, l).severity,
    findings: lesionFindings(l)
  }))
function _score(doc: CathCaseDoc, answer: CathAnswer[] | null, quick = true) {
  return cathGamification.score({ judgment: judgeCath(doc, answer, _both), difficulty: 1, quick })
}

describe('心カテの出題と採点', () => {
  it('全区域を出題し、正常例と複数病変を含む', () => {
    expect(new Set(_docs.flatMap(doc => doc.lesions.map(l => l.segment)))).toEqual(
      new Set(SEGMENT_GROUPS.flatMap(g => g.segments))
    )
    expect(_docs.filter(doc => !doc.lesions.length).length).toBeGreaterThanOrEqual(2)
    expect(_docs.filter(doc => doc.lesions.length > 1).length).toBeGreaterThanOrEqual(4)
  })
  it.each(_docs.map(doc => [doc.id, doc] as const))('%s の正答・未回答・過剰な回答', (_, doc) => {
    const answers = _answer(doc).reverse()
    for (const quick of [true, false]) {
      const correct = _score(doc, answers, quick)
      expect(correct.basePoints).toBe(quick ? 40 : 60)
      expect(correct.stars).toBe(3)
      expect(_score(doc, null, quick).basePoints).toBe(0)
    }
    expect(_score(doc, [...answers, { segment: '5', severity: 50, findings: [] }]).basePoints).toBe(
      0
    )
    if (answers.length) expect(_score(doc, []).basePoints).toBe(0)
    if (answers.length === 2) {
      expect(_score(doc, answers.slice(0, 1)).basePoints).toBe(20)
      expect(_score(doc, [answers[0]!, answers[0]!]).stars).toBeLessThan(3)
      const reversedSeverity = answers.map((row, i) => ({
        ...row,
        severity: answers[1 - i]!.severity
      }))
      if (answers[0]!.severity !== answers[1]!.severity)
        expect(_score(doc, reversedSeverity).basePoints).toBe(30)
    }
  })
  it('病変なし・左右に病変がある場合は、少ない側の方向数で判定する', () => {
    for (const doc of _docs.filter(d => ['ca-025', 'ca-029', 'ca-030'].includes(d.id))) {
      const judgment = judgeCath(doc, _answer(doc), {
        ..._both,
        views: { lca: _views, rca: _views.slice(0, 1) }
      })
      expect(judgment.views).toBe(1)
      expect(_score(doc, _answer(doc)).basePoints).toBe(40)
    }
  })
  it.each(['ca-005', 'ca-021'])('%s は完全閉塞の原因を保留できる', id => {
    const doc = _docs.find(d => d.id === id)!
    const [row] = _answer(doc)
    expect(row!.findings).toEqual(['thrombus'])
    for (const quick of [true, false]) {
      const correct = _score(doc, [row!], quick)
      expect(_score(doc, [{ ...row!, findings: [] }], quick)).toEqual(correct)
      expect(_score(doc, [{ ...row!, findings: ['calcification'] }], quick).stars).toBeLessThan(3)
      expect(_score(doc, [{ ...row!, severity: 99 }], quick).stars).toBeLessThan(3)
    }
    const result = judgeCath(doc, [{ ...row!, findings: [] }], _both).lesions[0]!
    expect(result.findings.missed).toEqual([])
    expect(result.findings.comments[0]?.key).toContain('任意')
    expect(judgeCath(doc, null, _both).lesions[0]!.findings.ok).toBe(false)
  })
  it.each([
    ['ca-031', 'calcification'],
    ['ca-032', 'thrombus'],
    ['ca-033', 'dissection'],
    ['ca-034', 'irregular'],
    ['ca-035', 'collaterals']
  ])('%s は %s だけが陽性で、見逃すと減点する', (id, key) => {
    const doc = _docs.find(d => d.id === id)!
    const [row] = _answer(doc)
    expect(row!.findings).toEqual([key])
    expect(_score(doc, [{ ...row!, findings: [] }]).basePoints).toBe(30)
  })
  it('初級だけを一巡し、次の周の先頭でも直前の症例を避ける', () => {
    const pool = createCathPool()
    const entries = _docs.map(({ id, sim, version }) => ({
      id,
      sim,
      version,
      sha256: '',
      path: ''
    }))
    const expected = _docs.filter(doc => doc.tier === 1).map(doc => doc.id)
    let last = ''
    for (let i = 0; i < 2; i++) {
      const ids = new Set<string>()
      for (let n = 0; n < expected.length; n++) {
        const next = pool.pick(entries, 1, last)!
        expect(next.id).not.toBe(last)
        pool.started(next.id)
        ids.add(next.id)
        last = next.id
      }
      expect(ids).toEqual(new Set(expected))
    }
  })
})
