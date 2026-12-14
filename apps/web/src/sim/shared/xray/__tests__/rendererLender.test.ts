import { describe, expect, it } from 'vitest'
import { Color, type WebGLRenderer } from 'three'
import { RendererLender } from '../rendererLender'

/** 貸し借りで触る口だけを持つ、偽のレンダラー */
function _fakeRenderer(name: string) {
  const state = { target: null as unknown, autoClear: true, color: new Color(0x123456), alpha: 1 }
  const renderer = {
    name,
    state,
    getRenderTarget: () => state.target,
    setRenderTarget: (target: unknown) => {
      state.target = target
    },
    get autoClear() {
      return state.autoClear
    },
    set autoClear(value: boolean) {
      state.autoClear = value
    },
    getClearColor: (out: Color) => out.copy(state.color),
    getClearAlpha: () => state.alpha,
    setClearColor: (color: Color, alpha: number) => {
      state.color = new Color(color)
      state.alpha = alpha
    }
  }
  return renderer as unknown as WebGLRenderer & { name: string; state: typeof state }
}

describe('RendererLender(レンダラーの貸し借り)', () => {
  it('貸されるまで待ち、貸されたら順に行う', async () => {
    const lender = new RendererLender()
    const order: string[] = []
    const first = lender.borrow(r => {
      order.push('a')
      return (r as unknown as { name: string }).name
    })
    const second = lender.borrow(() => {
      order.push('b')
      return 2
    })
    expect(lender.available).toBe(false)
    expect(order).toEqual([])
    lender.lend(_fakeRenderer('bedside'))
    expect(order).toEqual(['a', 'b'])
    await expect(first).resolves.toBe('bedside')
    await expect(second).resolves.toBe(2)
  })

  it('貸している間は、すぐ行う', async () => {
    const lender = new RendererLender()
    lender.lend(_fakeRenderer('bedside'))
    let ran = false
    const done = lender.borrow(() => {
      ran = true
    })
    expect(ran).toBe(true)
    await done
  })

  it('仕事の後に、描画先・自動で消すか・消す色を元に戻す(仕事が失敗しても)', async () => {
    const lender = new RendererLender()
    const renderer = _fakeRenderer('bedside')
    const owner = { name: 'owner-target' }
    renderer.setRenderTarget(owner as never)
    lender.lend(renderer)
    await lender.borrow(r => {
      r.setRenderTarget({ name: 'job' } as never)
      r.autoClear = false
      r.setClearColor(new Color(0xffffff), 0)
    })
    expect(renderer.state.target).toBe(owner)
    expect(renderer.state.autoClear).toBe(true)
    expect(renderer.state.color.getHex()).toBe(0x123456)
    expect(renderer.state.alpha).toBe(1)
    const failed = lender.borrow(r => {
      r.autoClear = false
      throw new Error('boom')
    })
    await expect(failed).rejects.toThrow('boom')
    expect(renderer.state.autoClear).toBe(true)
  })

  it('revoke の後は待つ。別のレンダラーの revoke では止めない', () => {
    const lender = new RendererLender()
    const a = _fakeRenderer('a')
    lender.lend(a)
    lender.revoke(_fakeRenderer('b'))
    expect(lender.available).toBe(true)
    lender.revoke(a)
    expect(lender.available).toBe(false)
    let ran = false
    void lender.borrow(() => {
      ran = true
    })
    expect(ran).toBe(false)
    lender.lend(a)
    expect(ran).toBe(true)
  })

  it('cancel で待っている仕事を取り下げる', async () => {
    const lender = new RendererLender()
    let ran = false
    const job = lender.borrow(() => {
      ran = true
    })
    lender.cancel()
    await expect(job).rejects.toThrow('canceled')
    lender.lend(_fakeRenderer('a'))
    expect(ran).toBe(false)
  })
})
