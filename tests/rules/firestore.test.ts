/**
 * firestore.rules の検査(Firestore のエミュレータで動かす)。
 * 実行: npm run test:rules(firebase emulators:exec の中で vitest を動かす)
 */
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment
} from '@firebase/rules-unit-testing'
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc
} from 'firebase/firestore'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest'

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-ce-trainer',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') }
  })
})
afterAll(() => env.cleanup())
beforeEach(() => env.clearFirestore())

const inquiry = () => ({
  category: 'bug',
  name: '',
  email: 'a@example.com',
  message: '本文',
  page: '/',
  appVersion: '0.3.0',
  createdAt: serverTimestamp()
})
const survey = () => ({
  usefulness: 4,
  difficulty: null,
  realism: 3,
  role: 'student',
  comment: '',
  sim: 'pacemaker',
  scenarioId: 'pm-001',
  mode: 'random',
  rhythmCorrect: 2,
  rhythmTotal: 4,
  thresholdA: null,
  thresholdV: 'correct',
  appVersion: '0.3.0',
  createdAt: serverTimestamp()
})
const attempt = () => ({
  sim: 'pacemaker',
  scenarioId: 'pm-001',
  mode: 'pick',
  ok: 3,
  total: 5,
  rhythmCorrect: 2,
  rhythmTotal: 4,
  thresholdA: null,
  thresholdV: 'correct',
  pauseOk: true,
  durationS: 120,
  points: 85,
  stars: 2,
  items: { 'finding.sinus': true, 'v.threshold': false },
  scoringVersion: 1,
  appVersion: '0.3.0',
  createdAt: serverTimestamp()
})

describe('inquiries', () => {
  it('誰でも正しい形で作れる', async () => {
    const db = env.unauthenticatedContext().firestore()
    await assertSucceeds(addDoc(collection(db, 'inquiries'), inquiry()))
  })
  it('余分な項目・不正なメール・端末の時刻は断る', async () => {
    const db = env.unauthenticatedContext().firestore()
    await assertFails(addDoc(collection(db, 'inquiries'), { ...inquiry(), admin: true }))
    await assertFails(addDoc(collection(db, 'inquiries'), { ...inquiry(), email: 'x' }))
    await assertFails(
      addDoc(collection(db, 'inquiries'), { ...inquiry(), createdAt: Timestamp.now() })
    )
  })
  it('読めない', async () => {
    const db = env.authenticatedContext('alice').firestore()
    await assertFails(getDocs(collection(db, 'inquiries')))
  })
})

describe('surveys', () => {
  it('正しい形なら作れる・範囲外は断る', async () => {
    const db = env.unauthenticatedContext().firestore()
    await assertSucceeds(addDoc(collection(db, 'surveys'), survey()))
    await assertFails(addDoc(collection(db, 'surveys'), { ...survey(), usefulness: 0 }))
    await assertFails(addDoc(collection(db, 'surveys'), { ...survey(), mode: 'cheat' }))
    await assertFails(addDoc(collection(db, 'surveys'), { ...survey(), sim: 'ecmo' }))
  })
  it('心カテのアンケートは、ペースメーカーだけの項目なしで作れる', async () => {
    const db = env.unauthenticatedContext().firestore()
    const cath = { ...survey(), sim: 'cath', scenarioId: 'ca-001' } as Record<string, unknown>
    for (const key of ['rhythmCorrect', 'rhythmTotal', 'thresholdA', 'thresholdV']) delete cath[key]
    await assertSucceeds(addDoc(collection(db, 'surveys'), cath))
    await assertSucceeds(addDoc(collection(db, 'surveys'), { ...cath, mode: 'quick' }))
  })
  it('人工呼吸器のアンケートも作れる', async () => {
    const db = env.unauthenticatedContext().firestore()
    const vent = { ...survey(), sim: 'ventilator', scenarioId: 'vd-001' } as Record<string, unknown>
    for (const key of ['rhythmCorrect', 'rhythmTotal', 'thresholdA', 'thresholdV']) delete vent[key]
    await assertSucceeds(addDoc(collection(db, 'surveys'), vent))
  })
})

describe('users/{uid}/attempts', () => {
  it('本人だけが作れる・読める・消せる', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    const ref = doc(alice, 'users/alice/attempts/a1')
    await assertSucceeds(setDoc(ref, attempt()))
    await assertSucceeds(getDocs(collection(alice, 'users/alice/attempts')))
    await assertSucceeds(deleteDoc(ref))
  })
  it('ほかの人・ログインしていない人は読めない・書けない', async () => {
    await env.withSecurityRulesDisabled(context =>
      setDoc(doc(context.firestore(), 'users/alice/attempts/a1'), {
        ...attempt(),
        createdAt: Timestamp.now()
      })
    )
    const bob = env.authenticatedContext('bob').firestore()
    await assertFails(getDocs(collection(bob, 'users/alice/attempts')))
    await assertFails(setDoc(doc(bob, 'users/alice/attempts/b1'), attempt()))
    await assertFails(deleteDoc(doc(bob, 'users/alice/attempts/a1')))
    const anonymous = env.unauthenticatedContext().firestore()
    await assertFails(getDocs(collection(anonymous, 'users/alice/attempts')))
  })
  it('変えられない・点を盛れない', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    const ref = doc(alice, 'users/alice/attempts/a1')
    await assertSucceeds(setDoc(ref, attempt()))
    await assertFails(updateDoc(ref, { ok: 5 }))
    await assertFails(
      setDoc(doc(alice, 'users/alice/attempts/a2'), { ...attempt(), ok: 6, total: 5 })
    )
    // 1 回で取れる点の上限(ペースメーカーは上級で 290)・星は 3 まで・知らないシミュレータは断る
    const create = (change: object) =>
      setDoc(doc(alice, 'users/alice/attempts/a3'), { ...attempt(), ...change })
    await assertFails(create({ points: 291 }))
    await assertFails(create({ points: -1 }))
    await assertFails(create({ points: 10.5 }))
    await assertFails(create({ stars: 4 }))
    await assertFails(create({ scoringVersion: 0 }))
    await assertFails(create({ items: 'all' }))
    await assertFails(create({ sim: 'ecmo' }))
    await assertSucceeds(create({ points: 290, stars: 3 }))
  })
  it('心カテの記録は、ペースメーカーだけの項目なしで作れる(点の上限は上級で 120)', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    const cath = {
      sim: 'cath',
      scenarioId: 'ca-001',
      mode: 'random',
      ok: 4,
      total: 5,
      durationS: 90,
      points: 120,
      stars: 3,
      items: { 'finding.segment': true, 'view.both_sides': true },
      scoringVersion: 1,
      createdAt: serverTimestamp()
    }
    await assertSucceeds(setDoc(doc(alice, 'users/alice/attempts/c1'), cath))
    await assertFails(setDoc(doc(alice, 'users/alice/attempts/c2'), { ...cath, points: 121 }))
    // 心カテクイック判定(見方の項目なし)。知らない mode は断る
    const quick = {
      ...cath,
      mode: 'quick',
      ok: 3,
      total: 3,
      points: 80,
      items: { 'finding.segment': true }
    }
    await assertSucceeds(setDoc(doc(alice, 'users/alice/attempts/c3'), quick))
    await assertFails(setDoc(doc(alice, 'users/alice/attempts/c4'), { ...quick, mode: 'speed' }))
  })
  it('ペースメーカークイック判定の記録は、ペースメーカーだけの項目なしで作れる', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    const quick = {
      sim: 'pacemaker',
      scenarioId: 'pm-014',
      mode: 'quick',
      ok: 2,
      total: 2,
      durationS: 20,
      points: 60,
      stars: 3,
      items: { 'quick.phenomenon': true, 'quick.action': true },
      scoringVersion: 2,
      createdAt: serverTimestamp()
    }
    await assertSucceeds(setDoc(doc(alice, 'users/alice/attempts/pq1'), quick))
    await assertFails(setDoc(doc(alice, 'users/alice/attempts/pq2'), { ...quick, mode: 'speed' }))
  })
  it('人工呼吸器の記録は、ペースメーカーだけの項目なしで作れる(点の上限は上級で 200)', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    const vent = {
      sim: 'ventilator',
      scenarioId: 'vt-004',
      mode: 'pick',
      ok: 12,
      total: 12,
      durationS: 300,
      points: 200,
      stars: 3,
      items: { 'finding.location': true, 'target.ph_milli': true, 'time.in_limit': true },
      scoringVersion: 1,
      createdAt: serverTimestamp()
    }
    await assertSucceeds(setDoc(doc(alice, 'users/alice/attempts/v1'), vent))
    await assertFails(setDoc(doc(alice, 'users/alice/attempts/v2'), { ...vent, points: 201 }))
  })
  it('点の無い古い形の記録も作れる(ログインの前に預けた結果)', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    const old = attempt() as Record<string, unknown>
    for (const key of ['points', 'stars', 'items', 'scoringVersion']) delete old[key]
    await assertSucceeds(setDoc(doc(alice, 'users/alice/attempts/a4'), old))
  })
})
