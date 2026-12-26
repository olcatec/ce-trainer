import { describe, expect, it } from 'vitest'
import { NAMES, type Device } from '@/sim/cleaning/devices'
import { readTips } from '@/sim/cleaning/readTips'
import { chooseTip, LINKS } from '@/sim/cleaning/tips'

const _tips = readTips()

describe('清拭する機器の歴史', () => {
  it('CGが手元にない機種も含めて、全機種に出典付きの歴史がある', () => {
    for (const device of Object.keys(NAMES) as Device[]) {
      const story = chooseTip(_tips, 2, device, undefined, 'blood')
      expect(story.historyFor, device).toContain(device)
      expect(new URL(LINKS[story.source]).protocol).toBe('https:')
      expect(story.text.length).toBeLessThanOrEqual(36)
      expect(chooseTip(_tips, 1, device).historyFor).toBeUndefined()
    }
  })

  it('最初に重点汚れがあれば清拭を優先し、その後は3台ごとに歴史も紹介する', () => {
    const device = 'pulse-oximeter'
    expect(chooseTip(_tips, 0, device).id).toBe('history-pulse')
    for (let i = 0; i < 9; i++) {
      const tip = chooseTip(_tips, i, device, undefined, 'dry')
      if (i % 3 === 2) expect(tip.id).toBe('history-pulse')
      else expect(tip.stain).toBe('dry')
    }
  })

  it('同じ話が当てはまる別の機種でも連続表示しない', () => {
    const first = chooseTip(_tips, 0, 'defibrillator')
    expect(first.historyFor).toContain('wearable-defibrillator')
    const next = chooseTip(_tips, 0, 'wearable-defibrillator', first)
    expect(next.text).not.toBe(first.text)
    expect(next.historyFor).toBeUndefined()
  })
})
