// firebase emulators:exec --only firestore --project demo-ce-trainer "npm test -w @ce-trainer/web -- recapStore"
import { expect, it, vi } from 'vitest'
import { initializeApp, deleteApp } from 'firebase/app'
import {
  getFirestore,
  connectFirestoreEmulator,
  getDoc,
  setDoc,
  serverTimestamp,
  getDocs,
  collection,
  doc
} from 'firebase/firestore/lite'
import { useCollection } from '@/sim/cleaning/useCollection'
import { cleaningGamification } from '@/sim/cleaning/gamification'

const _auth = vi.hoisted(() => ({ uid: 'cleaning-recap-test', db: vi.fn() }))
// 保存の待ち時間に全機種の素材の変換を含めない。実際の素材は catalog.test.ts で検査する。
vi.mock('@/sim/cleaning/assets', () => ({ cleaningAssets: {} }))
vi.mock(import('@/simulators'), async importOriginal => ({
  ...(await importOriginal()),
  CLEANING_OPEN: true
}))
vi.mock('@/auth/session', () => ({
  maybeSignedIn: () => true,
  currentUser: () => Promise.resolve({ uid: _auth.uid })
}))
vi.mock('@/firebase/client', () => ({ getDb: _auth.db }))
const _host = process.env.FIRESTORE_EMULATOR_HOST
it.skipIf(!_host)(
  '本人の記録を再読込し、ラッシュでXPや通常の試行を増やさない',
  async () => {
    const app = initializeApp({ projectId: 'demo-ce-trainer' }, 'cleaning-recaps')
    try {
      const db = getFirestore(app)
      const [host, port] = _host!.split(':')
      connectFirestoreEmulator(db, host!, Number(port), { mockUserToken: { sub: _auth.uid } })
      _auth.db.mockResolvedValue(db)
      const sim = doc(db, 'users', _auth.uid, 'sims', 'cleaning')
      await setDoc(sim, {
        xp: 0,
        cases: { defibrillator: { plays: 5, bestStars: 3, lastDay: '', dayCount: 0 } },
        counters: {},
        dailyDay: '',
        scoringVersion: cleaningGamification.scoringVersion,
        updatedAt: serverTimestamp()
      })
      const otherTab = useCollection(false)
      await vi.waitFor(() => expect(otherTab.book.value.plays_defibrillator).toBe(5), {
        timeout: 8000
      })
      const game = useCollection(false)
      const metrics = {
        device: 'patient-monitor' as const,
        total: 1000,
        remaining: 0,
        priority: 0,
        faceMask: 1,
        elapsedMs: 5840
      }
      const report = {
        durationMs: 60000 as const,
        version: 1,
        completed: 1,
        points: 124,
        best: 124,
        rows: [
          { ...metrics, device: 'thermometer' as const, unit: 1 },
          { ...metrics, device: 'aed' as const, remaining: 760 }
        ]
      }
      game.recordRush(report)
      expect(game.awards.value).toBeUndefined()
      game.record(metrics, cleaningGamification.score(metrics), 1)
      game.record(metrics, cleaningGamification.score(metrics), 2)
      await vi.waitFor(() => expect(game.saving.value).toBe(0), { timeout: 12000 })
      expect(game.savedError.value).toBe(false)
      expect(game.awards.value?.added).toEqual(['thermometer'])
      expect(game.count.value).toBe(2)
      const xp = (await getDoc(sim)).data()?.xp
      expect(xp).toBeGreaterThan(0)
      game.recordRush({ ...report, completed: 0, points: 24, rows: report.rows.slice(1) })
      await vi.waitFor(() => expect(game.saving.value).toBe(0), { timeout: 5000 })
      expect((await getDoc(sim)).data()?.xp).toBe(xp)
      expect((await getDocs(collection(db, 'users', _auth.uid, 'attempts'))).size).toBe(2)
      const restored = useCollection(false)
      await vi.waitFor(() => expect(restored.rushRecords.value).toHaveLength(2), { timeout: 5000 })
      expect(restored.rushRecords.value.map(row => row.ms)).toEqual([60000, 60000])
      expect(restored.rushBest.value).toBe(124)
      expect(restored.count.value).toBe(2)
      expect(restored.book.value.rate_thermometer).toBe(1000)
      expect(restored.book.value.plays_thermometer).toBe(1)
      expect(restored.book.value.ms_thermometer).toBeUndefined()
      expect(restored.book.value.rate_aed).toBeUndefined()
      expect(restored.book.value['rate_patient-monitor']).toBe(1000)
      expect(restored.book.value['ms_patient-monitor']).toBeUndefined()
      expect(restored.normalRecords.value).toMatchObject([
        { count: 2, perfect: 2, ms: 11680, combo: 2 }
      ])
      // 別タブの開始後に登録された機器は、保存時の図鑑で新規判定する。
      otherTab.recordRush({
        ...report,
        completed: 2,
        points: 224,
        rows: [report.rows[0]!, { ...metrics, device: 'defibrillator' }, report.rows[1]!]
      })
      await vi.waitFor(() => expect(otherTab.saving.value).toBe(0), { timeout: 5000 })
      expect(otherTab.savedError.value).toBe(false)
      const reloaded = useCollection(false)
      await vi.waitFor(() => expect(reloaded.rushRecords.value).toHaveLength(3), { timeout: 5000 })
      expect(reloaded.book.value.plays_defibrillator).toBe(6)
      expect(otherTab.awards.value?.added).toEqual([])
      expect(otherTab.book.value.plays_thermometer).toBe(2)
      expect(reloaded.book.value.plays_thermometer).toBe(2)
      expect(reloaded.count.value).toBe(2)
      expect((await getDoc(sim)).data()?.xp).toBe(xp)
      await expect(getDoc(doc(db, 'users', 'another', 'sims', 'cleaning'))).rejects.toMatchObject({
        code: 'permission-denied'
      })
    } finally {
      await deleteApp(app)
    }
  },
  30000
)
