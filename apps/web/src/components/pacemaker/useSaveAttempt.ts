/** 結果を開いたときに、ログインしていれば概要を記録に残す(1 回だけ)。状態を返す */
import { onMounted, ref } from 'vue'
import { maybeSignedIn } from '@/auth/session'
import type { AttemptSummary } from '@/records/attempts'

export type SaveState = 'idle' | 'saving' | 'saved' | 'failed'

export function useSaveAttempt(summary: () => AttemptSummary) {
  const state = ref<SaveState>('idle')
  onMounted(async () => {
    if (!maybeSignedIn()) return
    state.value = 'saving'
    try {
      const [{ currentUser }, { saveAttempt }] = await Promise.all([
        import('@/auth/session'),
        import('@/records/attempts')
      ])
      const user = await currentUser()
      if (!user) {
        state.value = 'idle'
        return
      }
      await saveAttempt(user.uid, summary())
      state.value = 'saved'
    } catch {
      state.value = 'failed'
    }
  })
  return state
}
