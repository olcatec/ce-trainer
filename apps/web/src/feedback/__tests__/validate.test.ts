import { describe, expect, it } from 'vitest'
import { hasAnswer, validateInquiry, validateSurvey, type SurveyAnswers } from '../validate'

const _inquiry = {
  category: 'bug' as const,
  name: '',
  email: 'a@example.com',
  message: '本文',
  page: ''
}
const _context = {
  sim: 'pacemaker' as const,
  scenarioId: 'pm-001',
  mode: 'random' as const,
  rhythmCorrect: 2,
  rhythmTotal: 4,
  thresholdA: null,
  thresholdV: 'correct'
}
const _empty: SurveyAnswers = {
  usefulness: null,
  difficulty: null,
  realism: null,
  role: null,
  comment: ''
}

describe('validateInquiry', () => {
  it('正しい形なら空', () => {
    expect(validateInquiry(_inquiry)).toEqual([])
  })
  it('メール・本文・長さを確かめる', () => {
    expect(validateInquiry({ ..._inquiry, email: 'nope' })).toEqual(['email'])
    expect(validateInquiry({ ..._inquiry, message: '   ' })).toEqual(['message'])
    expect(validateInquiry({ ..._inquiry, message: 'あ'.repeat(3001) })).toEqual(['message'])
    expect(validateInquiry({ ..._inquiry, name: 'あ'.repeat(51) })).toEqual(['name'])
  })
})

describe('validateSurvey', () => {
  it('何も答えていなければ送らない', () => {
    expect(hasAnswer(_empty)).toBe(false)
    expect(validateSurvey(_empty, _context)).toBe(false)
  })
  it('1 つでも答えれば送れる', () => {
    expect(validateSurvey({ ..._empty, usefulness: 4 }, _context)).toBe(true)
    expect(validateSurvey({ ..._empty, comment: '良い' }, _context)).toBe(true)
  })
  it('長すぎる自由記述は断る', () => {
    expect(validateSurvey({ ..._empty, comment: 'あ'.repeat(1001) }, _context)).toBe(false)
  })
})
