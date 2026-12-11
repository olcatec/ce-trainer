/**
 * firestore.rules のうち、レベル・バッジのプロフィール(users/{uid}・users/{uid}/sims/{sim})の検査。
 * firestore.test.ts と並んで動くので、別のプロジェクト ID で消し合わないようにする
 */
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp
} from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-ce-trainer-profile',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') }
  })
})
afterAll(() => env.cleanup())
beforeEach(() => env.clearFirestore())

const user = (xp: number, badges: Record<string, string> = {}) => ({
  xp,
  streak: { count: 1, lastDay: '2026-12-11' },
  badges,
  sims: { pacemaker: true },
  updatedAt: serverTimestamp()
})
const sim = (xp: number) => ({
  xp,
  cases: { 'pm-001': { bestStars: 2, plays: 1, lastDay: '2026-12-11', dayCount: 1 } },
  counters: { threshold_exact: 1 },
  dailyDay: '',
  scoringVersion: 1,
  updatedAt: serverTimestamp()
})

/** すでにあるプロフィール(ルールを通さずに置く) */
async function seed(xp: number, badges: Record<string, string> = {}) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore()
    await setDoc(doc(db, 'users/alice'), { ...user(xp, badges), updatedAt: Timestamp.now() })
    await setDoc(doc(db, 'users/alice/sims/pacemaker'), { ...sim(xp), updatedAt: Timestamp.now() })
  })
}

describe('users/{uid} と users/{uid}/sims/{sim}', () => {
  it('本人だけが作れる・読める・消せる', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    await assertSucceeds(setDoc(doc(alice, 'users/alice'), user(120)))
    await assertSucceeds(setDoc(doc(alice, 'users/alice/sims/pacemaker'), sim(120)))
    await assertSucceeds(getDoc(doc(alice, 'users/alice')))
    const bob = env.authenticatedContext('bob').firestore()
    await assertFails(getDoc(doc(bob, 'users/alice')))
    await assertFails(setDoc(doc(bob, 'users/alice'), user(0)))
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'users/alice')))
    await assertSucceeds(deleteDoc(doc(alice, 'users/alice/sims/pacemaker')))
    await assertSucceeds(deleteDoc(doc(alice, 'users/alice')))
  })

  it('XP は増えるだけで、1 回で 400 まで', async () => {
    await seed(1000)
    const alice = env.authenticatedContext('alice').firestore()
    await assertFails(setDoc(doc(alice, 'users/alice'), user(999)))
    await assertFails(setDoc(doc(alice, 'users/alice'), user(1401)))
    await assertFails(setDoc(doc(alice, 'users/alice/sims/pacemaker'), sim(5000)))
    await assertSucceeds(setDoc(doc(alice, 'users/alice'), user(1400)))
    await assertFails(setDoc(doc(alice, 'users/bob'), user(401)))
  })

  it('バッジは減らせない・形の外の項目と知らないシミュレータは断る', async () => {
    await seed(100, { 'common:first_play': '2026-12-11' })
    const alice = env.authenticatedContext('alice').firestore()
    await assertFails(setDoc(doc(alice, 'users/alice'), user(150)))
    await assertSucceeds(
      setDoc(
        doc(alice, 'users/alice'),
        user(150, { 'common:first_play': '2026-12-11', 'x:y': 'd' })
      )
    )
    await assertFails(setDoc(doc(alice, 'users/alice'), { ...user(200), admin: true }))
    await assertFails(
      setDoc(doc(alice, 'users/alice'), { ...user(200), sims: { ventilator: true } })
    )
    await assertFails(setDoc(doc(alice, 'users/alice/sims/ventilator'), sim(10)))
    await assertFails(
      setDoc(doc(alice, 'users/alice/sims/pacemaker'), { ...sim(100), updatedAt: Timestamp.now() })
    )
  })

  it('結果の記録と 2 つのプロフィールを、1 つのトランザクションで書ける', async () => {
    await seed(1000, { 'common:first_play': '2026-12-11' })
    const alice = env.authenticatedContext('alice').firestore()
    await assertSucceeds(
      runTransaction(alice, async transaction => {
        await transaction.get(doc(alice, 'users/alice'))
        await transaction.get(doc(alice, 'users/alice/sims/pacemaker'))
        transaction.set(doc(collection(alice, 'users/alice/attempts')), {
          sim: 'pacemaker',
          scenarioId: 'pm-001',
          mode: 'random',
          ok: 3,
          total: 5,
          points: 120,
          stars: 2,
          items: { 'finding.sinus': true },
          scoringVersion: 1,
          xp: 230,
          createdAt: serverTimestamp()
        })
        transaction.set(
          doc(alice, 'users/alice'),
          user(1230, { 'common:first_play': '2026-12-11' })
        )
        transaction.set(doc(alice, 'users/alice/sims/pacemaker'), sim(1230))
      })
    )
  })
})
