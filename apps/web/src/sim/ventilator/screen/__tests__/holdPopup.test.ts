import { describe, expect, it } from 'vitest'
import { HOLD_SHOW_MS, hasHoldValues, HoldPopupState } from '../holdPopup'

describe('ホールドの結果の窓は測った直後だけ出す', () => {
  it('最初は閉じていて、測っている間と値が変わった後 20 秒だけ開く', () => {
    const state = new HoldPopupState()
    state.update({ tick: 0, maneuver: null, measured: { pplat_ccm: null } })
    expect(state.open).toBe(false)
    state.update({ tick: 1000, maneuver: 'insp_hold', measured: { pplat_ccm: null } })
    expect(state.open).toBe(true)
    state.update({ tick: 3000, maneuver: null, measured: { pplat_ccm: 1200 } })
    expect(state.open).toBe(true)
    state.update({ tick: 3000 + HOLD_SHOW_MS + 1, maneuver: null, measured: { pplat_ccm: 1200 } })
    expect(state.open).toBe(false)
  })

  it('ボタンで開け閉めできる', () => {
    const state = new HoldPopupState()
    state.update({ tick: 0, maneuver: null, measured: { pplat_ccm: 1200 } })
    state.toggle(0)
    expect(state.open).toBe(true)
    state.toggle(10)
    expect(state.open).toBe(false)
  })

  it('測った値があるか(揺れの幅は数えない)', () => {
    expect(hasHoldValues({ pplat_ccm: null, swing_ccm: 30 })).toBe(false)
    expect(hasHoldValues({ pplat_ccm: 1200 })).toBe(true)
    expect(hasHoldValues(undefined)).toBe(false)
  })
})
