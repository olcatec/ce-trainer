import { describe, expect, it } from 'vitest'
import { pacemakerGamification } from '@/sim/pacemaker/gamification'
import { lineShareUrl, shareText, starText, xShareUrl, type ShareContent } from '../shareResult'

const _content: ShareContent = {
  simLabel: 'ペースメーカーマスター',
  hashtag: pacemakerGamification.hashtag,
  caseId: 'pm-012',
  url: `https://apps.clinicalengineer.jp${pacemakerGamification.casePath('pm-012')}`,
  points: 85,
  stars: 2,
  level: '中級'
}

describe('shareResult', () => {
  it('文は点・星・症例の番号・難易度とハッシュタグだけ', () => {
    expect(starText(0)).toBe('☆☆☆')
    expect(starText(3)).toBe('★★★')
    expect(shareText(_content)).toBe(
      'ペースメーカーマスターの症例 pm-012(中級)で ★★☆ 85 pt。同じ症例に挑戦してみて #ペースメーカーマスター'
    )
  })

  it('リンクは同じ症例を遊ぶページ', () => {
    expect(_content.url).toBe('https://apps.clinicalengineer.jp/pacemaker/pm-012/')
  })

  it('X は文と URL を別に、LINE は 1 つの文で渡す', () => {
    const x = new URL(xShareUrl(_content))
    expect(x.origin + x.pathname).toBe('https://x.com/intent/post')
    expect(x.searchParams.get('text')).toBe(shareText(_content))
    expect(x.searchParams.get('url')).toBe(_content.url)
    const line = new URL(lineShareUrl(_content))
    expect(line.searchParams.get('text')).toBe(`${shareText(_content)}\n${_content.url}`)
  })
})
