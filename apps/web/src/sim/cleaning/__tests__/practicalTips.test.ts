import { describe, expect, it } from 'vitest'
import { readTips } from '@/sim/cleaning/readTips'
import { DEVICES } from '@/sim/cleaning/devices'
import { CLINICAL_LINKS } from '@/sim/cleaning/clinicalSources'
import { chooseTip, LINKS, tipCategory, tipReference, useTips } from '@/sim/cleaning/tips'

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

  it('資料名と該当箇所を結果からたどれ、歴史の出典を上書きしない', () => {
    expect(_practical.length).toBeGreaterThanOrEqual(100)
    expect(new Set(_practical.map(t => t.source))).toEqual(new Set(Object.keys(CLINICAL_LINKS)))
    for (const tip of _practical) {
      const ref = tipReference(tip)
      expect(ref.title, tip.id).toBeTruthy()
      if (LINKS[tip.source].endsWith('.pdf')) {
        expect(ref.page, tip.id).toBeGreaterThan(0)
        expect(new URL(ref.href).hash).toBe('#page=' + ref.page)
      } else expect(ref.section, tip.id).toBeTruthy()
      if (tip.source === 'jges') expect(ref.section).toMatch(/^[BC]Q[1-9]\d?$/)
    }
    expect(tipCategory(chooseTip(_tips, 1, 'infusion-pump'))).toBe('業務指針')
    expect(tipCategory(chooseTip(_tips, 1, 'pulse-oximeter'))).toBe('学会資料')
    expect(tipCategory(chooseTip(_tips, 1, 'blood-glucose-meter'))).toBe('医療安全')
  })

  it('複数の機種で使う話題も対象外の機器には出さない', () => {
    const covered = new Set<string>()
    for (const device of DEVICES) {
      for (let draw = 0; draw < 10; draw++) {
        const item = chooseTip(_tips, 1, device, undefined, undefined, new Map(), draw)
        if (item.device || item.devices) {
          expect(item.devices ?? [item.device]).toContain(device)
          covered.add(device)
        }
      }
    }
    expect(covered.size).toBeGreaterThanOrEqual(56)
    expect(chooseTip(_tips, 1, 'endoscopic-ultrasound').id).toBe('scope-biopsy')
    expect(chooseTip(_tips, 1, 'balloon-enteroscopy').id).toBe('scope-biopsy')
    expect(chooseTip(_tips, 1, 'capsule-endoscopy').id).not.toBe('scope-biopsy')
  })

  it('同じ汚れの解説を読み終えたら、未読の機種別指針を優先する', () => {
    const read = new Map(_tips.filter(t => t.stain === 'dry').map(t => [t.id, 1]))
    const select = (draw: number) =>
      chooseTip(_tips, 1, 'infusion-pump', undefined, 'dry', read, draw)
    expect(select(0).device).toBe('infusion-pump')
    expect(select(0).id).not.toBe(select(1).id)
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
