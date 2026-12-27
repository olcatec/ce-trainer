import { describe, expect, it } from 'vitest'
import { nextHeaderState } from '@/scripts/headerAutoHide'

describe('スマホのヘッダーの自動の出し入れ', () => {
  it('下へスクロールしたら隠し、上へスクロールしたら出す', () => {
    expect(nextHeaderState(false, 300, 200)).toEqual({ hidden: true, changed: true })
    expect(nextHeaderState(true, 250, 300)).toEqual({ hidden: false, changed: true })
  })

  it('小さい動きでは切り替えず、基準の位置も変えない', () => {
    expect(nextHeaderState(true, 305, 300)).toEqual({ hidden: true, changed: false })
    expect(nextHeaderState(false, 295, 300)).toEqual({ hidden: false, changed: false })
  })

  it('ページの上のほうでは、いつも出す', () => {
    expect(nextHeaderState(true, 40, 200)).toEqual({ hidden: false, changed: true })
    expect(nextHeaderState(true, 0, 0)).toEqual({ hidden: false, changed: true })
  })
})
