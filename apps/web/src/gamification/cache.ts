/**
 * プロフィールの要約を localStorage(cet:profile)に持つ。ヘッダーの Lv の札・症例の一覧の星・今日の症例の済みの印が、
 * ページごとに Firestore を読まずに使う。記録したとき・記録のページを開いたときに書き直し、ログアウトで消す
 */
import { levelOf } from './level'
import type { SimProfile, UserProfile } from './profileTypes'

const _KEY = 'cet:profile'

export interface ProfileCache {
  uid: string
  xp: number
  level: number
  streak: { count: number; lastDay: string }
  /** シミュレータごとの、症例の最高の星と今日の症例を済ませた日 */
  sims: Record<string, { stars: Record<string, number>; dailyDay: string }>
}

export function readProfileCache(): ProfileCache | null {
  try {
    const text = localStorage.getItem(_KEY)
    const data = text ? (JSON.parse(text) as ProfileCache) : null
    return data && typeof data.xp === 'number' && typeof data.uid === 'string' ? data : null
  } catch {
    return null
  }
}

export function writeProfileCache(
  uid: string,
  user: UserProfile,
  sims: Readonly<Record<string, SimProfile>>
): void {
  const previous = readProfileCache()
  const cache: ProfileCache = {
    uid,
    xp: user.xp,
    level: levelOf(user.xp),
    streak: user.streak,
    sims: {
      ...(previous?.uid === uid ? previous.sims : {}),
      ...Object.fromEntries(
        Object.entries(sims).map(([sim, profile]) => [
          sim,
          {
            stars: Object.fromEntries(
              Object.entries(profile.cases).map(([id, item]) => [id, item.bestStars])
            ),
            dailyDay: profile.dailyDay
          }
        ])
      )
    }
  }
  try {
    localStorage.setItem(_KEY, JSON.stringify(cache))
    // ヘッダーの Lv の札も書き直す(レベルが上がったとき)
    const chip = document.querySelector<HTMLElement>('[data-level]')
    if (chip) {
      chip.textContent = `Lv ${cache.level}`
      chip.hidden = false
    }
  } catch {
    // 保存できない端末では、札と星を出さない
  }
}

export function clearProfileCache(): void {
  try {
    localStorage.removeItem(_KEY)
    // テスト環境でブラウザに残した本人用の図鑑もログアウト・記録削除時に消す。
    localStorage.removeItem('cet:cleaning:preview:v1')
  } catch {
    // 何もしない
  }
}
