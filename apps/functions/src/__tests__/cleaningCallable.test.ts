import { expect, it, vi } from 'vitest'
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app'

it.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)(
  '認証用の名前付きアプリが先にあっても参加設定の確認と登録・削除ができる',
  async () => {
    const projectId = 'demo-ce-trainer'
    vi.stubEnv('FIREBASE_CONFIG', JSON.stringify({ projectId }))
    const internal = initializeApp({ projectId }, '__FIREBASE_FUNCTIONS_SDK__')
    try {
      const { cleaningrank } = await import('../cleaningCallable.js')
      const uid = 'rank-callable-test'
      const call = (action: string) =>
        cleaningrank.run({
          auth: { uid, token: { firebase: { sign_in_provider: 'oidc.manamed' } } },
          rawRequest: { rawBody: Buffer.alloc(20) },
          data: { owner: uid, action, nickname: 'ピカ' }
        } as Parameters<typeof cleaningrank.run>[0])
      await expect(call('read')).resolves.toEqual({ nickname: null })
      const profile = await call('join')
      expect(profile).toMatchObject({ nickname: 'ピカ' })
      await expect(call('read')).resolves.toEqual(profile)
      await expect(call('leave')).resolves.toEqual({ nickname: null })
    } finally {
      await deleteApp(internal)
      const app = getApps().find(a => a.name === '[DEFAULT]')
      if (app) await deleteApp(app)
      vi.unstubAllEnvs()
    }
  },
  30000
)
