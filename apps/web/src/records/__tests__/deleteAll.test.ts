import { beforeEach, expect, it, vi } from 'vitest'

const order: string[] = []
const mocks = vi.hoisted(() => ({
  provider: 'oidc.manamed',
  rankCall: vi.fn(),
  deleteProfile: vi.fn()
}))

vi.mock('@/auth/session', () => ({
  currentUser: () => Promise.resolve({ uid: 'u1', providerData: [{ providerId: mocks.provider }] })
}))
vi.mock('@/sim/cleaning/rankClient', () => ({ rankCall: mocks.rankCall }))
vi.mock('@/firebase/client', () => ({ getDb: () => Promise.resolve({}) }))
vi.mock('firebase/firestore/lite', () => ({
  collection: () => ({}),
  getDocs: () => Promise.resolve({ docs: [{ ref: 'a' }, { ref: 'b' }], size: 2 }),
  deleteDoc: () => Promise.resolve(order.push('attempt'))
}))
vi.mock('@/gamification/profileStore', () => ({ deleteProfile: mocks.deleteProfile }))
vi.mock('@/gamification/cache', () => ({ clearProfileCache: () => undefined }))

import { deleteAllAttempts } from '../attempts'

beforeEach(() => {
  order.length = 0
  mocks.provider = 'oidc.manamed'
  mocks.rankCall.mockReset().mockImplementation(() => Promise.resolve(order.push('rank')))
  mocks.deleteProfile.mockReset().mockImplementation(() => Promise.resolve(order.push('profile')))
})

it('ランキングの登録を先に消してから、記録とプロフィールを消す', async () => {
  expect(await deleteAllAttempts('u1')).toBe(2)
  expect(mocks.rankCall).toHaveBeenCalledWith('u1', { action: 'leave' })
  expect(order).toEqual(['rank', 'attempt', 'attempt', 'profile'])
})

it('ランキングを消せなかったら、記録もプロフィールも残す', async () => {
  mocks.rankCall.mockRejectedValue(new Error('offline'))
  await expect(deleteAllAttempts('u1')).rejects.toThrow('offline')
  expect(order).toEqual([])
})

it('MANAMED ID でない人(テスト用の匿名ログイン)では、ランキングの関数を呼ばない', async () => {
  mocks.provider = 'anonymous'
  await deleteAllAttempts('u1')
  expect(mocks.rankCall).not.toHaveBeenCalled()
  expect(order).toEqual(['attempt', 'attempt', 'profile'])
})
