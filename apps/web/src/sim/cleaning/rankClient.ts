import { ensureAppCheck, getFirebaseApp } from '@/firebase/app'
import { currentUser } from '@/auth/session'

export async function rankCall(owner: string, request: Record<string, unknown>) {
  const [app, sdk, user] = await Promise.all([
    getFirebaseApp(),
    import('firebase/functions'),
    currentUser(),
    ensureAppCheck()
  ])
  if (!user || user.uid !== owner) throw Error('account')
  const call = sdk.httpsCallable<unknown, unknown>(
    sdk.getFunctions(app, 'asia-northeast1'),
    'cleaningrank',
    { timeout: 15000 }
  )
  const { data } = await call({ ...request, owner })
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('response')
  return data as Record<string, unknown>
}
