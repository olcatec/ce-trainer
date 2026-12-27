import { randomInt, randomUUID } from 'node:crypto'
import { HttpsError } from 'firebase-functions/v2/https'
import type { Firestore } from 'firebase-admin/firestore'

interface Score {
  version: number
  points: number
  completed: number
  rate: number
  metrics: { device: string; unit: number; total: number; remaining: number; endMs: number }[]
}
export type Verify = (draw: number, report: unknown) => Score | undefined
interface Player {
  nickname: string
  draw: number
  session?: { id: string; draw: number; at: number }
  week?: string
  weekly?: Score
  best?: Score
}

export function nickname(value: unknown) {
  if (typeof value !== 'string' || value.length > 64) return
  const name = value.normalize('NFKC').trim()
  if (/^[ぁ-ゖァ-ヺー々\p{Script=Han}a-zA-Z0-9_-]{2,12}$/u.test(name) && /[^0-9_-]/.test(name))
    return name
}

export function weekOf(ms: number) {
  const d = new Date(ms + 9 * 3600000)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}
function _newDraw() {
  return randomInt(0x100000000)
}
function _best(before: Score | undefined, next: Score, at: number) {
  const previousPoints = before?.version === next.version ? before.points : null
  if (before && previousPoints !== null && previousPoints >= next.points) return before
  return { ...next, at, previousPoints }
}

export async function handleRank(
  db: Firestore,
  uid: string,
  data: unknown,
  verify: Verify,
  now = Date.now()
) {
  if (
    !data ||
    typeof data !== 'object' ||
    !('owner' in data) ||
    data.owner !== uid ||
    !('action' in data)
  )
    throw new HttpsError('invalid-argument', 'request')
  const ref = db.collection('cleaningRank').doc(uid)
  if (data.action === 'leave') {
    await ref.delete()
    return { nickname: null }
  }
  return db.runTransaction(async tx => {
    const current = (await tx.get(ref)).data() as Player | undefined
    if (data.action === 'read')
      return current ? { nickname: current.nickname, draw: current.draw } : { nickname: null }
    if (data.action === 'join') {
      const name = nickname('nickname' in data && data.nickname)
      if (!name) throw new HttpsError('invalid-argument', 'nickname')
      const draw = current?.draw ?? _newDraw()
      tx.set(ref, { nickname: name, draw }, { merge: true })
      return { nickname: name, draw }
    }
    if (!current) throw new HttpsError('failed-precondition', 'join')
    const active = current.session
    if (data.action === 'start') {
      if (!('draw' in data) || data.draw !== current.draw)
        throw new HttpsError('failed-precondition', 'draw')
      if (active && now - active.at < 3000) throw new HttpsError('resource-exhausted', 'start')
      const session = { id: randomUUID(), draw: current.draw, at: now }
      const draw = _newDraw()
      tx.update(ref, { session, draw })
      return { id: session.id, draw }
    }
    if (
      data.action !== 'finish' ||
      !active ||
      !('id' in data) ||
      data.id !== active.id ||
      !('report' in data)
    )
      throw new HttpsError('failed-precondition', 'session')
    // 初回通信の遅延、交代アニメーションとモデル読み込みを見込む。
    const elapsed = now - active.at
    if (elapsed < 55000 || elapsed > 120000) throw new HttpsError('out-of-range', 'duration')
    const score = verify(active.draw, data.report)
    if (!score) throw new HttpsError('invalid-argument', 'replay')
    const week = weekOf(now)
    // 更新と一緒にセッションを消費。操作列、認証情報は保存しない。
    tx.set(ref, {
      nickname: current.nickname,
      draw: current.draw,
      week,
      weekly: _best(current.week === week ? current.weekly : undefined, score, now),
      best: _best(current.best, score, now)
    })
    return { points: score.points, acceptedAt: now }
  })
}
