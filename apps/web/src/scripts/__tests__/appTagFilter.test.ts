import { describe, expect, it } from 'vitest'
import { cardShown, readTag, withTag } from '@/scripts/appTagFilter'
import { CLEANING_OPEN, FIELD_TAGS, fieldTagsInUse, SIMULATORS } from '@/simulators'

describe('アプリの一覧の分野のタグ', () => {
  it('どのアプリにも、知っている分野のタグが 1 つずつ付いている', () => {
    const ids = FIELD_TAGS.map(tag => tag.id as string)
    for (const sim of SIMULATORS) {
      expect(sim.tags, sim.id).toHaveLength(1)
      for (const tag of sim.tags) expect(ids, sim.id).toContain(tag)
    }
  })

  it('絞り込みにはアプリのあるタグだけを、決めた順に出す', () => {
    expect(fieldTagsInUse().map(tag => tag.label)).toEqual([
      '不整脈治療',
      '心・血管カテーテル治療',
      '人工呼吸',
      ...(CLEANING_OPEN ? ['医療機器管理'] : [])
    ])
    expect(fieldTagsInUse(SIMULATORS.filter(sim => sim.id === 'cath')).map(tag => tag.id)).toEqual([
      'catheter'
    ])
  })

  it('URL の ?tag= は知っているタグだけを読む', () => {
    const known = ['arrhythmia', 'catheter']
    expect(readTag('?tag=catheter', known)).toBe('catheter')
    expect(readTag('?tag=unknown', known)).toBeNull()
    expect(readTag('', known)).toBeNull()
  })

  it('?tag= を書き換えても、ほかのクエリと # は残す', () => {
    expect(withTag('https://apps.clinicalengineer.jp/?a=1#simulators', 'catheter')).toBe(
      '/?a=1&tag=catheter#simulators'
    )
    expect(withTag('https://apps.clinicalengineer.jp/?tag=catheter#simulators', null)).toBe(
      '/#simulators'
    )
  })

  it('「すべて」なら全部、タグを選べばそのタグのカードだけを出す', () => {
    expect(cardShown('arrhythmia', null)).toBe(true)
    expect(cardShown('arrhythmia', 'arrhythmia')).toBe(true)
    expect(cardShown('arrhythmia catheter', 'catheter')).toBe(true)
    expect(cardShown('respiratory', 'catheter')).toBe(false)
  })
})
