/** よく使う角度: 冠動脈ごとに並び、装置の可動域の中で、表示と角度が食い違わない */
import { describe, expect, it } from 'vitest'
import { MESSAGE_KEYS } from '@/i18n/keys'
import { clampAngles, STANDARD_VIEWS } from '../quiz/angleControl'

/** 「LAO 45 / CRA 30」「AP / CAU 30」「RAO 30」から角度を読む */
function parse(label: string): { lao: number; cranial: number } {
  const match = /^(?:(LAO|RAO) (\d+)|AP)(?: \/ (CRA|CAU) (\d+))?$/.exec(label)
  if (!match) throw new Error(label)
  const lao = match[1] ? Number(match[2]) * (match[1] === 'RAO' ? -1 : 1) : 0
  const cranial = match[3] ? Number(match[4]) * (match[3] === 'CAU' ? -1 : 1) : 0
  return { lao, cranial }
}

describe('STANDARD_VIEWS', () => {
  it.each(['lca', 'rca'] as const)('%s', vessel => {
    const views = STANDARD_VIEWS[vessel]
    expect(views.length).toBeGreaterThanOrEqual(4)
    expect(new Set(views.map(view => view.label)).size).toBe(views.length)
    for (const view of views) {
      expect(parse(view.label)).toEqual(view.angles)
      expect(clampAngles(view.angles)).toEqual(view.angles)
      expect(MESSAGE_KEYS).toContain(view.shows)
    }
  })

  it('一般的な撮影の順に並ぶ(左は RAO から始めてスパイダーで終わる・右は LAO → 頭側 → RAO)', () => {
    expect(STANDARD_VIEWS.lca.map(view => view.label)).toEqual([
      'RAO 30',
      'RAO 30 / CAU 25',
      'AP / CAU 30',
      'RAO 30 / CRA 30',
      'AP / CRA 35',
      'LAO 50 / CRA 30',
      'LAO 45 / CAU 30'
    ])
    expect(STANDARD_VIEWS.rca.map(view => view.label)).toEqual([
      'LAO 45',
      'LAO 30 / CRA 30',
      'AP / CRA 30',
      'RAO 30'
    ])
  })

  it('左右で選択肢が違う(右冠動脈は LAO 単独から)', () => {
    expect(STANDARD_VIEWS.rca[0]?.label).toBe('LAO 45')
    expect(STANDARD_VIEWS.lca.map(view => view.label)).toContain('LAO 45 / CAU 30')
    expect(STANDARD_VIEWS.rca.map(view => view.label)).not.toContain('LAO 45 / CAU 30')
  })
})
