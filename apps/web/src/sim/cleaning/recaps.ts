import type { Collection } from '@/sim/cleaning/collection'

export type RecapKind = 'normal' | 'rush'
export interface Recap {
  // 表示・同じプレイの集計の差し替え用。作業時計には使わない。
  at: number
  version: number
  count: number
  perfect: number
  ms: number
  combo: number
  // 通常は各台の拭き取り率(千分率)の合計。ラッシュは最後の台の千分率。
  rate: number
  // 通常清拭で達成した判定項目の数を機器の難易度別に記録。
  easy?: number
  medium?: number
  hard?: number
}

export function recapPoints(row: Recap) {
  if (
    (row.version !== 10 && row.version !== 11) ||
    row.easy === undefined ||
    row.medium === undefined ||
    row.hard === undefined
  )
    return
  return row.easy * 10 + row.medium * 15 + row.hard * 20
}

export function bestKey(version: number) {
  return 'rushBest' + version
}
export function bestRate(c: Collection, version: number) {
  const value = c[bestKey(version)]
  return value && Number.isSafeInteger(value) && value > 0 && value <= 1000000000 ? value : 0
}

const _limit = 5
export function recent(c: Collection, kind: RecapKind) {
  const entries: Recap[] = []
  for (let i = 0; i < _limit; i++) {
    const get = (key: keyof Recap) => c[kind + i + '_' + key] ?? -1
    const row = {
      at: get('at'),
      version: get('version'),
      count: get('count'),
      perfect: get('perfect'),
      ms: get('ms'),
      combo: get('combo'),
      rate: get('rate'),
      ...(kind === 'normal' ? { easy: get('easy'), medium: get('medium'), hard: get('hard') } : {})
    }
    if (!Object.values(row).every(n => Number.isSafeInteger(n) && n >= 0)) continue
    if (
      !row.at ||
      row.at > 8640000000000000 ||
      !row.version ||
      row.version > 99 ||
      row.count > 1000000 ||
      row.perfect > row.count ||
      row.combo > row.count
    )
      continue
    if (kind === 'normal' ? !row.count || row.rate > row.count * 1000 : row.rate > 1000) continue
    // 旧30秒ラッシュも過去の履歴として読み込む。
    if (kind === 'rush' && row.ms !== 30000 && row.ms !== 60000) continue
    if ((row.easy ?? 0) + (row.medium ?? 0) + (row.hard ?? 0) > row.count * 3) continue
    entries.push(row)
  }
  return entries
}

// 通常10項目・ラッシュ7項目を各5回。機種別マップと合わせても Firestore の100項目以内。
export function withRecap(c: Collection, kind: RecapKind, row: Recap) {
  const next = { ...c }
  const entries = [row, ...recent(c, kind).filter(old => old.at !== row.at)]
  entries.slice(0, _limit).forEach((entry, i) => {
    for (const [key, value] of Object.entries(entry)) next[kind + i + '_' + key] = value
  })
  return next
}

export function addDevice(
  previous: Recap | undefined,
  at: number,
  version: number,
  rate: number,
  ms: number,
  combo: number,
  difficulty: number,
  checks: number
): Recap {
  return {
    at,
    version,
    count: (previous?.count ?? 0) + 1,
    perfect: (previous?.perfect ?? 0) + Number(rate === 1000),
    ms: (previous?.ms ?? 0) + ms,
    combo: Math.max(previous?.combo ?? 0, combo),
    rate: (previous?.rate ?? 0) + rate,
    easy: (previous?.easy ?? 0) + (difficulty === 1 ? checks : 0),
    medium: (previous?.medium ?? 0) + (difficulty === 2 ? checks : 0),
    hard: (previous?.hard ?? 0) + (difficulty === 3 ? checks : 0)
  }
}
