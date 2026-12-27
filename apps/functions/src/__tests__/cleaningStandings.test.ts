import { it, expect } from 'vitest'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { standings } from '../cleaningStandings.js'
import { weekOf } from '../cleaningRank.js'

it.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)(
  '検証した版と週で集計し、同点と圏外の本人にも順位を返す',
  async () => {
    const app = initializeApp({ projectId: 'demo-ce-trainer-boards' }, 'boards')
    const db = getFirestore(app)
    const now = Date.parse('2026-12-28T00:00:00+09:00')
    const week = weekOf(now)
    const players = db.collection('cleaningRank')
    const get = (owner: string, period = 'weekly') =>
      standings(db, owner, { owner, period }, 1, now)
    const clear = async () => {
      const docs = await players.listDocuments()
      await Promise.all(docs.map(doc => doc.delete()))
    }
    try {
      await clear()
      expect(await get('new')).toEqual({ period: 'weekly', week, total: 0, rows: [], mine: null })
      const batch = db.batch()
      function seed(uid: string, points: number, at = week, version = 1) {
        const score = { points, version, metrics: [{ total: 111 }], at: 123 }
        batch.set(players.doc(uid), {
          nickname: 'そらCE',
          week: at,
          weekly: score,
          best: { ...score, points: points + 10 },
          draw: 42,
          session: { id: 'private' }
        })
      }
      for (const [i, points] of [
        220, 220, 210, 200, 190, 180, 160, 150, 140, 130, 130, 80, 80
      ].entries())
        seed('player' + i, points)
      seed('oldweek', 500, weekOf(now - 1))
      seed('oldversion', 700, week, 2)
      batch.set(players.doc('joined'), { nickname: '参加のみ', draw: 50 })
      await batch.commit()
      const weekly = await get('player12')
      expect(weekly.rows.map(r => r.rank)).toEqual([1, 1, 3, 4, 5, 6, 7, 8, 9, 10])
      expect(weekly.total).toBe(13)
      expect(weekly.mine).toEqual({ rank: 12, points: 80 })
      expect(weekly.rows[0]).toEqual({ nickname: 'そらCE', points: 220, rank: 1, me: false })
      expect(weekly.rows.every(r => !r.me)).toBe(true)
      expect((await get('player10')).mine).toEqual({ rank: 10, points: 130 })
      const lifetime = await get('oldweek', 'best')
      expect(lifetime.mine).toEqual({ rank: 1, points: 510 })
      expect(lifetime.rows[0]!.me).toBe(true)
      expect(lifetime.total).toBe(14)
      expect(lifetime.week).toBeNull()
      for (const user of ['joined', 'oldversion', 'oldweek', 'new'])
        expect((await get(user)).mine).toBeNull()
      const compare = (owner: string, after = 123) =>
        standings(db, owner, { owner, period: 'weekly', after }, 1, now)
      // 以前の得点と同点の人は追い越し人数に含めない。圏外の旧順位も算出する。
      const alice = players.doc('player2')
      await alice.update({ 'weekly.previousPoints': 130 })
      expect((await compare('player2')).priorRank).toBe(9)
      expect(await compare('player2', 124)).not.toHaveProperty('priorRank')
      expect(await get('player2')).not.toHaveProperty('priorRank')
      await alice.update({ 'weekly.previousPoints': 70 })
      expect((await compare('player2')).priorRank).toBe(13)
      await alice.update({ 'weekly.previousPoints': 209 })
      expect((await compare('player2')).priorRank).toBe(3)
      await players.doc('player12').update({ 'weekly.previousPoints': 70 })
      expect((await compare('player12')).priorRank).toBe(13)
      await alice.update({ 'weekly.previousPoints': null })
      expect((await compare('player2')).priorRank).toBeNull()
      expect(await compare('oldweek')).not.toHaveProperty('priorRank')
      await players.doc('player0').delete()
      expect((await get('player2')).mine).toEqual({ rank: 2, points: 210 })
      await expect(get('player1', 'all')).rejects.toMatchObject({ code: 'invalid-argument' })
      await expect(
        standings(db, 'player0', { owner: 'player1', period: 'weekly' }, 1)
      ).rejects.toMatchObject({ code: 'invalid-argument' })
    } finally {
      await clear()
      await deleteApp(app)
    }
  },
  30000
)
