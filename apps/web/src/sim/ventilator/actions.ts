/**
 * rubric の行うべき操作(`required_actions`)を、指標で確かめる(docs/models/ventilator.md「rubric の形」)。
 * suction・insp_hold・exp_hold・measure_p01・draw_abg・xray・o2_boost・answer_findings・examine:<種類>・
 * inspect:<箇所>・fix:<箇所>・report:<報告>[:left|right]
 */
import type { Metrics } from './types'

const _record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const _list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

function _at(metrics: Metrics, path: string): unknown {
  let node: unknown = metrics
  for (const part of path.split('.')) node = _record(node)[part]
  return node
}

const _count = (metrics: Metrics, path: string) => {
  const value = _at(metrics, path)
  return typeof value === 'number' ? value : 0
}

const _some = (metrics: Metrics, path: string) => _list(_at(metrics, path)).length > 0

/** 機器の外の操作の記録(`bedside.actions[].action`)に、その種類と中身のものがあるか */
function _bedside(metrics: Metrics, type: string, key: string, value: string): boolean {
  return _list(_at(metrics, 'bedside.actions')).some(record => {
    const action = _record(_record(record).action)
    return action.type === type && action[key] === value
  })
}

const _SIMPLE: Record<string, (metrics: Metrics) => boolean> = {
  suction: metrics => _count(metrics, 'bedside.suctions') > 0,
  insp_hold: metrics => _some(metrics, 'measured.insp_hold_ticks'),
  exp_hold: metrics => _some(metrics, 'measured.exp_hold_ticks'),
  measure_p01: metrics => _some(metrics, 'measured.p01_ticks'),
  draw_abg: metrics => _some(metrics, 'exams.abg_ticks'),
  xray: metrics => _some(metrics, 'exams.xray_ticks'),
  o2_boost: metrics => _count(metrics, 'bedside.o2_boosts') > 0,
  answer_findings: metrics => _record(_at(metrics, 'findings')).answer != null
}

/** 行うべき操作の 1 つを、した(知らない書き方は、していない扱い) */
export function actionDone(metrics: Metrics, action: string): boolean {
  const simple = _SIMPLE[action]
  if (simple) return simple(metrics)
  const [kind, target = '', side] = action.split(':')
  switch (kind) {
    case 'examine':
      return _bedside(metrics, 'examine', 'exam', target)
    case 'inspect':
    case 'fix':
      return _bedside(metrics, kind, 'site', target)
    case 'report':
      return _list(_at(metrics, 'incidents.reports')).some(raw => {
        const report = _record(raw)
        return report.finding === target && (side === undefined || report.side === side)
      })
    default:
      return false
  }
}
