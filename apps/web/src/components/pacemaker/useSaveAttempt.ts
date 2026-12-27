/**
 * 結果を開いたときに、ログインしていれば概要を記録に残し、プロフィール(XP・レベル・バッジ)を進める(1 回だけ)。
 * 状態と、進んだ内容(プロフィールを書けなければ null)を返す
 */
import { onMounted, ref, shallowRef } from 'vue'
import type { ProgressOutcome } from '@/gamification/progress'
import { maybeSignedIn } from '@/auth/session'
import type { AttemptSummary } from '@/records/attempts'

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

export function useSaveAttempt(summary: () => AttemptSummary) {
  const state = ref<SaveState>('idle')
  const outcome = shallowRef<ProgressOutcome | null>(null)
  onMounted(async () => {
    if (!maybeSignedIn()) return
    if (!navigator.onLine) {
      state.value = 'failed'
      return
    }
    state.value = 'saving'
    try {
      // ログインの状態を確かめる間に、Firestore と App Check の準備を並べて始める
      void import('@/firebase/client').then(module => module.preloadDb()).catch(() => {})
      const [{ currentUser }, { recordResult }, { trackProgress }] = await Promise.all([
        import('@/auth/session'),
        import('@/gamification/profileStore'),
        import('@/gamification/analytics')
      ])
      const user = await currentUser()
      if (!user) {
        state.value = 'idle'
        return
      }
      const data = summary()
      outcome.value = await recordResult(user.uid, data)
      if (outcome.value) trackProgress(data.sim, data.scenarioId, outcome.value)
      state.value = 'saved'
    } catch {
      state.value = 'failed'
    }
  })
  return { state, outcome }
}
