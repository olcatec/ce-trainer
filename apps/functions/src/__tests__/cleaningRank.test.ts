import { it, expect, vi } from 'vitest'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { handleRank, nickname, weekOf } from '../cleaningRank.js'

it('名前は正規化後に2〜12文字。メールアドレス、電話番号、不可視文字を除く', () => {
  expect(nickname('　ピカＣＥ７　')).toBe('ピカCE7')
  for (const bad of [
    null,
    [],
    1,
    'a',
    '01234567890',
    'a@b.co',
    'a\u200bb',
    '<script>',
    '名'.repeat(13),
    '___'
  ])
    expect(nickname(bad)).toBeUndefined()
})
it('日本時間の月曜0時を境に週間ベストを切り替える', () => {
  const start = Date.parse('2026-12-28T00:00:00+09:00')
  expect(weekOf(start - 1)).toBe('2026-12-21')
  expect(weekOf(start)).toBe('2026-12-28')
})
it.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)(
  '本人だけが参加し、開始済みで検証できた結果だけを1回保存する',
  async () => {
    const app = initializeApp({ projectId: 'demo-ce-trainer' }, 'rank')
    const db = getFirestore(app)
    const ref = db.doc('cleaningRank/test-player')
    let now = Date.parse('2026-12-27T12:00:00+09:00')
    const verify = vi.fn((seed: number, report: unknown) =>
      report === 'valid'
        ? { version: 1, points: 225, completed: 2, rate: 250, metrics: [] }
        : undefined
    )
    const request = (action: string, extra = {}) =>
      handleRank(db, ref.id, { action, owner: ref.id, ...extra }, verify, now)
    try {
      await ref.delete()
      expect(await request('read')).toEqual({ nickname: null })
      await expect(request('join', { nickname: '<html>' })).rejects.toMatchObject({
        code: 'invalid-argument'
      })
      await expect(request('join', { nickname: '名前', owner: 'other' })).rejects.toMatchObject({
        code: 'invalid-argument'
      })
      await expect(request('start')).rejects.toMatchObject({ code: 'failed-precondition' })
      const profile = await request('join', { nickname: 'ピカ' })
      const draw = 'draw' in profile ? profile.draw : undefined
      const ticket = await request('start', { draw })
      const id = 'id' in ticket ? ticket.id : undefined
      await expect(request('start', { draw })).rejects.toMatchObject({
        code: 'failed-precondition'
      })
      const submit = () => request('finish', { id, report: 'valid' })
      await expect(submit()).rejects.toMatchObject({ code: 'out-of-range' })
      now += 61000
      await expect(request('finish', { id: 'other', report: 'valid' })).rejects.toMatchObject({
        code: 'failed-precondition'
      })
      await expect(request('finish', { id, report: 'invalid' })).rejects.toMatchObject({
        code: 'invalid-argument'
      })
      expect((await ref.get()).get('best')).toBeUndefined()
      const race = await Promise.allSettled([submit(), submit()])
      expect(race.filter(x => x.status === 'fulfilled')).toHaveLength(1)
      expect(verify).toHaveBeenCalledWith(draw, 'valid')
      const next = await request('join', { nickname: '新しい名前' })
      expect((await ref.get()).data()).toMatchObject({
        nickname: '新しい名前',
        best: { points: 225 },
        weekly: { points: 225 },
        week: '2026-12-21'
      })
      expect((await ref.get()).get('session')).toBeUndefined()
      now += 86400000
      const second = await request('start', { draw: 'draw' in next ? next.draw : undefined })
      const id2 = 'id' in second ? second.id : undefined
      now += 60000
      verify.mockReturnValueOnce({ version: 1, points: 110, completed: 1, rate: 100, metrics: [] })
      await request('finish', { id: id2, report: 'valid' })
      expect((await ref.get()).data()).toMatchObject({
        week: '2026-12-28',
        weekly: { points: 110, previousPoints: null },
        best: { points: 225 }
      })
      const third = await request('start', { draw: 'draw' in second ? second.draw : undefined })
      const id3 = 'id' in third ? third.id : undefined
      now += 62000
      const improved = await request('finish', { id: id3, report: 'valid' })
      expect(improved).toEqual({ points: 225, acceptedAt: now })
      expect((await ref.get()).data()).toMatchObject({
        weekly: { previousPoints: 110, points: 225, at: now },
        best: { points: 225, previousPoints: null }
      })
      const fourth = await request('start', { draw: 'draw' in third ? third.draw : undefined })
      const id4 = 'id' in fourth ? fourth.id : undefined
      now += 121000
      await expect(request('finish', { id: id4, report: 'valid' })).rejects.toMatchObject({
        code: 'out-of-range'
      })
      await request('leave')
      expect((await ref.get()).exists).toBe(false)
      await expect(request('finish', { id: id4, report: 'valid' })).rejects.toMatchObject({
        code: 'failed-precondition'
      })
    } finally {
      await ref.delete()
      await deleteApp(app)
    }
  },
  30000
)
