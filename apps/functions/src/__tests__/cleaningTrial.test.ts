import { expect, it, vi } from 'vitest'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { handleRank } from '../cleaningRank.js'
import { standings } from '../cleaningStandings.js'

it.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)(
  '初回は操作を送らず終了を確認し、同意後に本人の検証済みスコアだけを終了週と歴代に登録する',
  async () => {
    const app = initializeApp({ projectId: 'demo-ce-trainer' }, 'trial')
    const db = getFirestore(app)
    const uid = 'initial-result'
    const ref = db.doc('cleaningRank/' + uid)
    const trial = db.doc('cleaningRankTrials/' + uid)
    const boundary = Date.parse('2026-12-28T00:00:00+09:00')
    let now = boundary - 61000
    const verify = vi.fn((_draw: number, value: unknown) =>
      value === 'valid'
        ? { version: 1, points: 225, completed: 2, rate: 250, metrics: [] }
        : undefined
    )
    const call = (action: string, extra = {}, owner = uid) =>
      handleRank(db, owner, { owner, action, ...extra }, verify, now)
    const start = async () => {
      const reply = await call('startTrial')
      if (!('id' in reply)) throw Error('start')
      return reply
    }
    try {
      await call('leave')
      const { id, draw } = await start()
      const entry = { id, nickname: 'ピカＣＥ', report: 'valid' }
      const join = () => call('joinResult', entry)
      await expect(call('hold', { id })).rejects.toMatchObject({ code: 'out-of-range' })
      now += 60000
      await expect(join()).rejects.toMatchObject({ code: 'out-of-range' })
      await expect(call('hold', { id }, 'another-user')).rejects.toMatchObject({
        code: 'failed-precondition'
      })
      await expect(call('hold', { id })).resolves.toEqual({ held: true })
      await expect(call('hold', { id })).rejects.toMatchObject({ code: 'failed-precondition' })
      expect(verify).not.toHaveBeenCalled()
      expect((await ref.get()).exists).toBe(false)
      expect((await trial.get()).get('expiresAt').toMillis()).toBe(now + 600000)
      now += 120000
      await expect(call('joinResult', { ...entry, report: 'tampered' })).rejects.toMatchObject({
        code: 'invalid-argument'
      })
      await expect(call('joinResult', { ...entry, nickname: 'a' })).rejects.toMatchObject({
        code: 'invalid-argument'
      })
      expect((await ref.get()).exists).toBe(false)
      const races = await Promise.allSettled([join(), join()])
      expect(races.filter(x => x.status === 'fulfilled')).toHaveLength(1)
      expect(verify).toHaveBeenCalledWith(draw, 'valid')
      expect((await trial.get()).exists).toBe(false)
      expect((await ref.get()).data()).toMatchObject({
        nickname: 'ピカCE',
        week: '2026-12-21',
        best: { points: 225, at: boundary - 1000 },
        weekly: { points: 225, at: boundary - 1000 }
      })
      for (const period of ['weekly', 'best']) {
        const result = await standings(db, uid, { owner: uid, period }, 1, boundary - 1)
        expect(result.mine).toMatchObject({ points: 225 })
      }
      await expect(start()).rejects.toMatchObject({ code: 'failed-precondition' })
      await call('leave')
      await expect(join()).rejects.toMatchObject({ code: 'failed-precondition' })
      const next = await start()
      now += 60000
      await call('hold', { id: next.id })
      now += 600000
      await expect(call('joinResult', { ...entry, id: next.id })).rejects.toMatchObject({
        code: 'out-of-range'
      })
      const olderTab = await start()
      now += 60000
      await call('hold', { id: olderTab.id })
      const expired = await start()
      await expect(call('joinResult', { ...entry, id: olderTab.id })).rejects.toMatchObject({
        code: 'failed-precondition'
      })
      expect((await ref.get()).exists).toBe(false)
      expect((await trial.get()).get('id')).toBe(expired.id)
      now += 120001
      await expect(call('hold', { id: expired.id })).rejects.toMatchObject({ code: 'out-of-range' })
      await call('join', { nickname: '通常参加' })
      expect((await trial.get()).exists).toBe(false)
      expect((await ref.get()).get('best')).toBeUndefined()
    } finally {
      await call('leave')
      await deleteApp(app)
    }
  },
  30000
)
