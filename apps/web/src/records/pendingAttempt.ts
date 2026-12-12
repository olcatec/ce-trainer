/**
 * ログインしていないときの結果を、ログインから戻るまで預かる(2026-12-11 オーナー依頼: 結果の画面でログインを促す)。
 * ログインのボタンを押したときに sessionStorage に置き、戻ったログインのページ(pages/auth/callback.astro)が記録に残す。
 * 同じタブの中だけ・30 分だけ預かる(古い結果を後で別の人の記録に残さないため)
 */
import type { AttemptSummary } from './attempts'

const _KEY = 'cet:pending-attempt'
const _MAX_AGE_MS = 30 * 60 * 1000

export interface Stored {
  summary: AttemptSummary
  storedAt: number
}

export function stashPendingAttempt(summary: AttemptSummary, now = Date.now()): void {
  try {
    sessionStorage.setItem(_KEY, JSON.stringify({ summary, storedAt: now } satisfies Stored))
  } catch {
    // 保存できない端末では預からない(ログインはできる)
  }
}

/** 記録に残せる(30 分以内の)結果を預かっているか(取り出さない) */
export function hasPendingAttempt(now = Date.now()): boolean {
  try {
    const text = sessionStorage.getItem(_KEY)
    return text !== null && _parse(text, now) !== null
  } catch {
    return false
  }
}

/** 預かった結果を取り出して消す。無い・古いときは null */
export function takePendingAttempt(now = Date.now()): AttemptSummary | null {
  return takePendingEntry(now)?.summary ?? null
}

/** 預かった結果と、預けた時刻(結果を終えた時刻。連続日数・今日の症例はこの日で数える) */
export function takePendingEntry(now = Date.now()): Stored | null {
  try {
    const text = sessionStorage.getItem(_KEY)
    sessionStorage.removeItem(_KEY)
    return text ? _parse(text, now) : null
  } catch {
    return null
  }
}

/** 預けた中身を読む。形が違う・古いときは null */
function _parse(text: string, now: number): Stored | null {
  try {
    const stored = JSON.parse(text) as Partial<Stored>
    if (!stored.summary || typeof stored.storedAt !== 'number') return null
    if (now - stored.storedAt > _MAX_AGE_MS || now < stored.storedAt) return null
    return { summary: stored.summary, storedAt: stored.storedAt }
  } catch {
    return null
  }
}
