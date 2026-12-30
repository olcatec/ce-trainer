import type { Firestore, DocumentSnapshot } from 'firebase-admin/firestore'
import { HttpsError } from 'firebase-functions/v2/https'
import { weekOf } from './cleaningRank.js'

const _limit = 10

// 同順位は「自分より高い人の数 + 1」。同名でも本人判定には認証済みのUIDを使う。
export async function standings(
  db: Firestore,
  uid: string,
  data: unknown,
  version: number,
  now = Date.now()
) {
  if (
    !data ||
    typeof data !== 'object' ||
    !('owner' in data) ||
    data.owner !== uid ||
    !('period' in data) ||
    (data.period !== 'weekly' && data.period !== 'best') ||
    !Number.isSafeInteger(version)
  )
    throw new HttpsError('invalid-argument', 'board')
  const period = data.period
  const week = weekOf(now)
  const players = db.collection('cleaningRank')
  const field = period + '.points'
  const after =
    'after' in data && typeof data.after === 'number' && Number.isSafeInteger(data.after)
      ? data.after
      : undefined
  const current = players.where(period + '.version', '==', version)
  const eligible = period === 'weekly' ? current.where('week', '==', week) : current
  const sorted = eligible.where(field, '>', 0).orderBy(field, 'desc')
  return db.runTransaction(
    async tx => {
      const higherCount = async (points: number) => {
        const higher = eligible.where(field, '>', points).orderBy(field, 'desc')
        return (await tx.get(higher.count())).data().count
      }
      const top = await tx.get(
        sorted.select('nickname', field, period + '.at', period + '.previousPoints').limit(_limit)
      )
      let rank = 0,
        previous = 0
      const rows = top.docs.map((doc, index) => {
        const points: number = doc.get(field)
        if (previous !== points) rank = index + 1
        previous = points
        return { rank, points, nickname: doc.get('nickname') as string, me: doc.id === uid }
      })
      const total = top.size < _limit ? top.size : (await tx.get(sorted.count())).data().count
      const found = rows.find(row => row.me)
      let mine = found ? { points: found.points, rank: found.rank } : null
      let profile: DocumentSnapshot | undefined = top.docs.find(doc => doc.id === uid)
      if (!mine && total > top.size) {
        profile = await tx.get(players.doc(uid))
        const points: unknown = profile.get(field)
        if (
          typeof points === 'number' &&
          points > 0 &&
          profile.get(period + '.version') === version &&
          (period === 'best' || profile.get('week') === week)
        ) {
          mine = { points, rank: (await higherCount(points)) + 1 }
        }
      }
      // 同じ集計時点で本人だけを旧ベストに戻す。旧得点を超えた人数には更新後の本人も入るので +1 は不要。
      let priorRank: number | null | undefined
      if (mine && after !== undefined && profile?.get(period + '.at') === after) {
        const old: unknown = profile.get(period + '.previousPoints')
        if (old === null) priorRank = null
        else if (
          typeof old === 'number' &&
          Number.isSafeInteger(old) &&
          old > 0 &&
          old < mine.points
        ) {
          priorRank =
            total === top.size || rows.at(-1)!.points <= old
              ? rows.filter(r => r.points > old).length
              : await higherCount(old)
        }
      }
      // 明示した項目だけを返す。セッション、出題の種、機器別の成績とUIDは外へ出さない。
      return {
        period,
        week: period === 'weekly' ? week : null,
        total,
        rows,
        mine,
        ...(priorRank !== undefined ? { priorRank } : {})
      }
    },
    { readOnly: true }
  )
}
