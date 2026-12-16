import { describe, expect, it } from 'vitest'
import { headerStatus } from '../headerStatus'
import type { View } from '../../types'

type _Input = Pick<View, 'maneuver' | 'bedside' | 'backup'>

function _view(patch: Partial<_Input>): _Input {
  return { maneuver: null, bedside: null, backup: false, ...patch }
}

function _bedside(action: Record<string, unknown>): View['bedside'] {
  return { action, started_tick: 0, done_tick: 10_000 }
}

describe('上の段の手技中・バックアップの印', () => {
  it('何も無ければどちらも null', () => {
    expect(headerStatus(_view({}))).toEqual({ procedure: null, backup: null })
  })

  it('ホールドと P0.1 は PC が長い文、スマホが短い文', () => {
    expect(headerStatus(_view({ maneuver: 'insp_hold' })).procedure).toEqual({
      long: '吸気ホールド中',
      short: 'ホールド中'
    })
    expect(headerStatus(_view({ maneuver: 'exp_hold' })).procedure?.long).toBe('呼気ホールド中')
    expect(headerStatus(_view({ maneuver: 'p01' })).procedure?.short).toBe('P0.1 測定中')
  })

  it('時間のかかる機器の外の操作も手技中に出す', () => {
    const of = (action: Record<string, unknown>) =>
      headerStatus(_view({ bedside: _bedside(action) })).procedure?.long
    expect(of({ type: 'suction' })).toBe('吸引中')
    expect(of({ type: 'examine', exam: 'auscultation' })).toBe('聴診中')
    expect(of({ type: 'examine', exam: 'chest_motion' })).toBe('胸の動きを観察中')
    expect(of({ type: 'inspect', site: 'y_piece' })).toBe('点検中')
    expect(of({ type: 'fix', site: 'y_piece' })).toBe('直している')
    expect(of({ type: 'report' })).toBeUndefined()
  })

  it('ホールドと機器の外の操作が重なればホールドを出す', () => {
    const status = headerStatus(_view({ maneuver: 'p01', bedside: _bedside({ type: 'suction' }) }))
    expect(status.procedure?.long).toBe('P0.1 測定中')
  })

  it('バックアップ換気は手技と別の行', () => {
    const status = headerStatus(_view({ maneuver: 'insp_hold', backup: true }))
    expect(status.backup).toEqual({ long: 'バックアップ換気', short: 'バックアップ' })
    expect(status.procedure?.short).toBe('ホールド中')
  })
})
