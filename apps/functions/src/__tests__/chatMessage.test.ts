import { describe, expect, it } from 'vitest'
import { inquiryChatText } from '../chatMessage'

describe('inquiryChatText', () => {
  it('種類・名前・メール・本文・コンソールへのリンクを入れる', () => {
    const text = inquiryChatText('abc', 'ce-trainer-prod', {
      category: 'model',
      name: '山田',
      email: 'a@example.com',
      message: '閾値がおかしい',
      page: '/pacemaker/',
      appVersion: '0.2.0'
    })
    expect(text).toContain('モデル・症例の誤り')
    expect(text).toContain('お名前: 山田')
    expect(text).toContain('メール: a@example.com')
    expect(text).toContain('閾値がおかしい')
    expect(text).toContain('project/ce-trainer-prod/')
    expect(text).toContain('~2Finquiries~2Fabc')
  })

  it('名前が無ければ(なし)、長い本文は切る', () => {
    const text = inquiryChatText('x', 'p', {
      category: 'bug',
      email: 'a@b.jp',
      message: 'あ'.repeat(2000)
    })
    expect(text).toContain('お名前: (なし)')
    expect(text).toContain('…(続きはコンソール)')
    expect(text).not.toContain('ページ:')
  })
})
