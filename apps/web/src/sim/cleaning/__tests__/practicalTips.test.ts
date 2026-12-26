import { describe, expect, it } from 'vitest'
import { readTips } from '@/sim/cleaning/readTips'
import { LINKS, useTips } from '@/sim/cleaning/tips'

const _tips = readTips()
const _practical = _tips.filter(t => !t.historyFor)

describe('機器の点検と清拭のTips', () => {
  it('スマホで読める短さで、各話題に出典を持つ', () => {
    expect(new Set(_practical.map(t => t.text)).size).toBe(_practical.length)
    for (const tip of _practical) {
      expect(tip.text.length, tip.id).toBeLessThanOrEqual(36)
      expect(new URL(LINKS[tip.source]).protocol).toBe('https:')
    }
  })

  it('ラッシュの代表4機種で同じ話題を繰り返す前に別の点検箇所を紹介する', () => {
    const guide = useTips(_tips)
    const seen = new Set<string>()
    for (let step = 0; step < 16; step++) {
      const device = (
        ['patient-monitor', 'infusion-pump', 'defibrillator', 'pulse-oximeter'] as const
      )[step % 4]!
      guide.show(step, { rush: true, device, challenge: undefined })
      const tip = guide.tip.value
      guide.read()
      if (step === 0 || step % 3 === 2) {
        expect(tip.historyFor).toContain(device)
      } else {
        expect(tip.device).toBe(device)
        expect(seen.has(tip.id), tip.id).toBe(false)
        seen.add(tip.id)
      }
    }
  })

  it('未表示の話題を飛ばさず、再挑戦時と通常清拭への復帰時も既読を保つ', () => {
    const guide = useTips(_tips)
    const normal = { rush: false, device: 'aed', challenge: undefined } as const
    const pump = { ...normal, rush: true, device: 'infusion-pump' } as const
    guide.show(1, normal)
    const before = guide.tip.value
    guide.read()
    guide.hold()
    guide.show(1, pump)
    const first = guide.tip.value
    guide.show(1, pump)
    expect(guide.tip.value).toBe(first)
    guide.read()
    guide.show(1, normal)
    expect(guide.tip.value).toBe(before)
    guide.read()
    guide.show(1, pump)
    expect(guide.tip.value.device).toBe(pump.device)
    expect(guide.tip.value).not.toBe(first)
  })
})
