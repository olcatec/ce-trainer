import { expect, it } from 'vitest'
import { TERMS_ARTICLES } from '@/terms'

it('条の番号が 1 から順に続く', () => {
  expect(TERMS_ARTICLES.map(article => /^第(\d+)条\(/.exec(article.title)?.[1])).toEqual(
    TERMS_ARTICLES.map((_, index) => String(index + 1))
  )
})

it('責任の制限は軽過失に限り、故意・重大な過失と生命・身体の損害を除く', () => {
  const text = TERMS_ARTICLES.flatMap(article => article.items).join('')
  expect(text).toContain('軽過失')
  expect(text).toContain('前項の制限は、当社の故意または重大な過失による損害と、生命または身体')
  expect(text).not.toMatch(/一切(の)?責任|法令で認められる範囲/)
})
