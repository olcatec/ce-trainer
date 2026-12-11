/**
 * ログインした直後に、結果の画面で預けた結果を記録に残す(pages/auth/callback.astro と、テスト系の匿名ログイン)。
 * 預けた結果が無ければ何もしない。記録できなければ false
 */
import { takePendingEntry } from './pendingAttempt'
import { track } from '@/scripts/analytics'

export async function savePendingAttempt(uid: string): Promise<boolean | null> {
  const entry = takePendingEntry()
  if (!entry) return null
  const pending = entry.summary
  try {
    const [{ recordResult }, { trackProgress }] = await Promise.all([
      import('@/gamification/profileStore'),
      import('@/gamification/analytics')
    ])
    // 日付は預けた時刻で数える(23:59 に終えて 0:01 にログインしても、終えた日の分にする)
    const outcome = await recordResult(uid, pending, new Date(entry.storedAt))
    if (outcome) trackProgress(pending.sim, pending.scenarioId, outcome)
    track('login_prompt_saved', { sim: pending.sim })
    return true
  } catch {
    return false
  }
}
