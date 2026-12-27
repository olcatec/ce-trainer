import { describe, expect, it } from 'vitest'
import { actionDone } from '../actions'
import { judge } from '../judge'
import { parseRubric, targetMet } from '../rubric'
import type { Metrics } from '../types'

const _metrics: Metrics = {
  finished_tick: 200_000,
  protection: { last: { vt_per_pbw_dmlpkg: 70, plateau_ccm: 2600, total_peep_ccm: 800 } },
  gas: { settled_ph_milli: 7400, last_fio2_pct: 60 },
  rsbi: null,
  measured: { insp_hold_ticks: [10_000], exp_hold_ticks: [], p01_ticks: [] },
  exams: { abg_ticks: [], xray_ticks: [50_000] },
  bedside: {
    suctions: 0,
    o2_boosts: 1,
    actions: [
      { tick: 1, done_tick: 2, action: { type: 'inspect', site: 'cuff_pilot' } },
      { tick: 3, done_tick: 3, action: { type: 'fix', site: 'cuff_pilot' } }
    ]
  },
  incidents: { reports: [{ tick: 5, finding: 'cuff_leak', side: null, correct: true }] },
  findings: {
    answer: { tick: 1, location: 'lung', problems: ['excessive_vt'], asynchrony: ['none'] },
    correct_findings: { location: 'lung', problems: ['excessive_vt'], asynchrony: ['none'] },
    location_correct: true,
    problems_correct: true,
    asynchrony_correct: false
  },
  questions: []
}

const _case = { kind: 'case' as const, questions: [] }

describe('rubric の目標', () => {
  it('範囲は両端を含み、片側の null は限りなし。上限・下限は 1 つの数。指標が無ければ満たさない', () => {
    expect(targetMet('range', [60, 80], 80)).toBe(true)
    expect(targetMet('range', [60, 80], 81)).toBe(false)
    expect(targetMet('range', [null, 80], -5)).toBe(true)
    expect(targetMet('max', 3000, 3000)).toBe(true)
    expect(targetMet('min', 65, 64)).toBe(false)
    expect(targetMet('max', 3000, null)).toBe(false)
  })

  it('対応の表で指標と照らし、表に無い目標は満たさない', () => {
    const rubric = parseRubric({
      version: 1,
      targets: {
        vt_per_pbw_dmlpkg: [60, 80],
        plateau_max_ccm: 2500,
        ph_milli: [7350, 7450],
        rsbi_max: 105,
        unknown_target: 1
      }
    })
    const result = judge(_metrics, rubric, _case)
    expect(result.targets.map(target => [target.name, target.ok, target.actual])).toEqual([
      ['vt_per_pbw_dmlpkg', true, 70],
      ['plateau_max_ccm', false, 2600],
      ['ph_milli', true, 7400],
      ['rsbi_max', false, null],
      ['unknown_target', false, null]
    ])
    expect(result.targetsMet).toBe(false)
  })

  it('不正な形の目標は捨てずに、満たさない目標として残す(Rust の check_rubric と同じ)', () => {
    const rubric = parseRubric({
      version: 1,
      targets: {
        vt_per_pbw_dmlpkg: [60],
        ph_milli: [7350, 'x'],
        total_peep_ccm: [1, 2, 3],
        plateau_max_ccm: 'high'
      }
    })
    expect(rubric.targets).toEqual({
      vt_per_pbw_dmlpkg: null,
      ph_milli: null,
      total_peep_ccm: null,
      plateau_max_ccm: null
    })
    const result = judge(_metrics, rubric, _case)
    expect(result.targets.map(target => target.ok)).toEqual([false, false, false, false])
    expect(result.targetsMet).toBe(false)
  })
})

describe('行うべき操作', () => {
  it('指標の記録から、した操作を確かめる', () => {
    expect(actionDone(_metrics, 'insp_hold')).toBe(true)
    expect(actionDone(_metrics, 'exp_hold')).toBe(false)
    expect(actionDone(_metrics, 'xray')).toBe(true)
    expect(actionDone(_metrics, 'draw_abg')).toBe(false)
    expect(actionDone(_metrics, 'o2_boost')).toBe(true)
    expect(actionDone(_metrics, 'suction')).toBe(false)
    expect(actionDone(_metrics, 'answer_findings')).toBe(true)
    expect(actionDone(_metrics, 'inspect:cuff_pilot')).toBe(true)
    expect(actionDone(_metrics, 'fix:cuff_pilot')).toBe(true)
    expect(actionDone(_metrics, 'fix:exp_limb')).toBe(false)
    expect(actionDone(_metrics, 'report:cuff_leak')).toBe(true)
    expect(actionDone(_metrics, 'report:cuff_leak:left')).toBe(false)
    expect(actionDone({ ..._metrics, findings: { answer: null } }, 'answer_findings')).toBe(false)
  })
})

describe('所見・問い・時間', () => {
  it('所見の正誤はコアの指標(*_correct)のまま', () => {
    const result = judge(_metrics, parseRubric({ version: 1 }), _case)
    expect(result.findings?.answered).toBe(true)
    expect(result.findings?.asynchrony).toEqual({ yours: ['none'], truth: ['none'], ok: false })
    expect(result.questions).toEqual([])
  })

  it('制限時間は終えた刻みから結果待ち(wait_ms)を引いて比べる。無ければ対象外', () => {
    const limited = judge(_metrics, parseRubric({ version: 1, time_limit_ms: 200_000 }), _case)
    expect(limited.time).toEqual({
      limitMs: 200_000,
      finishedMs: 200_000,
      waitMs: 0,
      countedMs: 200_000,
      ok: true
    })
    const late = judge(_metrics, parseRubric({ version: 1, time_limit_ms: 120_000 }), _case)
    expect(late.time.ok).toBe(false)
    // レントゲン(5 分)の待ちは数えない(2026-12-16 オーナー決定)
    const waited = judge(
      { ..._metrics, wait_ms: 90_000 },
      parseRubric({ version: 1, time_limit_ms: 120_000 }),
      _case
    )
    expect(waited.time).toMatchObject({ waitMs: 90_000, countedMs: 110_000, ok: true })
    expect(judge(_metrics, parseRubric({ version: 1 }), _case).time.ok).toBeNull()
  })

  it('課題: 指標に無い問いは、答えなかった(不正解)で埋める', () => {
    const drill = {
      kind: 'drill' as const,
      questions: [
        { type: 'action' as const, text: 'a', choices: [] },
        { type: 'calc' as const, text: 'b', choices: [] }
      ]
    }
    const metrics = {
      ..._metrics,
      findings: null,
      questions: [
        { index: 0, kind: 'action', answered_tick: 5, picked: [], correct: true, blocked_asks: 0 }
      ]
    }
    const result = judge(metrics, parseRubric({ version: 1 }), drill)
    expect(result.findings).toBeNull()
    expect(result.questions.map(q => [q.index, q.answered, q.ok])).toEqual([
      [0, true, true],
      [1, false, false]
    ])
  })
})
