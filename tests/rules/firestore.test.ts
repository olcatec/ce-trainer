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
  })
})
