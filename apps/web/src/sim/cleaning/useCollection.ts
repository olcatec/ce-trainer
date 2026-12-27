import { computed, ref, shallowRef } from 'vue'
import { currentUser, maybeSignedIn } from '@/auth/session'
import type { ScoreResult } from '@/gamification/types'
import { cleaningGamification, normalResult, type Metrics } from '@/sim/cleaning/gamification'
import { entry, recordCollection, restore, type Collection } from '@/sim/cleaning/collection'

import { collectRush, completedDevices, rushAwards } from '@/sim/cleaning/rushCollection'
import { bestRate, recent } from '@/sim/cleaning/recaps'
import { RUSH_VERSION, rushRecap, type RushReport } from '@/sim/cleaning/rush'

const _key = 'cet:cleaning:guest:v1'

// Firestore未反映の専用プレビューは、ログイン中もブラウザだけで試せる。
export function useCollection(browserOnly = import.meta.env.PUBLIC_CLEANING_BROWSER_ONLY === '1') {
  const saved = shallowRef<Collection>({})
  const normalRecords = computed(() => recent(saved.value, 'normal'))
  const rushRecords = computed(() => recent(saved.value, 'rush'))
  const rushBest = computed(() => Math.floor(bestRate(saved.value, RUSH_VERSION) / 10))
  const saving = ref(0)
  const sessionAt = Date.now()
  let storageKey = _key
  const book = shallowRef<Collection>({})
  const account = ref(maybeSignedIn())
  const localError = ref(false),
    savedError = ref(false)
  const count = computed(() => book.value.finished ?? 0)
  const rankOwner = ref('')
  let uid = ''
  let latestRush = 0
  const awards = shallowRef<ReturnType<typeof rushAwards>>()
  type Update = (book: Collection) => Collection
  let pending: Update[] | undefined = []

  function _read() {
    try {
      const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
      if (storageKey !== _key) {
        if (
          !data ||
          typeof data !== 'object' ||
          !('uid' in data) ||
          data.uid !== uid ||
          !('book' in data)
        )
          return {}
        return restore(data.book)
      }
      return restore(data)
    } catch {
      localError.value = true
      return book.value
    }
  }
  function _write() {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify(storageKey === _key ? book.value : { uid, book: book.value })
      )
      localError.value = false
    } catch {
      localError.value = true
    }
  }
  function _restore(base: Collection) {
    book.value = (pending ?? []).reduce<Collection>((book, apply) => apply(book), base)
    if (!account.value && pending?.length) _write()
    pending = undefined
  }
  async function _init() {
    const user = account.value ? await currentUser() : null
    account.value = !!user && !browserOnly
    if (user && browserOnly) {
      uid = user.uid
      storageKey = 'cet:cleaning:preview:v1'
    }
    if (!user || browserOnly) {
      _restore(_read())
      return
    }
    uid = user.uid
    if (user.providerData?.some(p => p.providerId === 'oidc.manamed')) rankOwner.value = uid
    const { loadProfile } = await import('@/gamification/profileStore')
    const profile = (await loadProfile(uid)).sims.cleaning
    saved.value = profile?.counters ?? {}
    _restore(restore(profile?.counters, profile?.cases))
  }
  let queue = _init().catch(() => {
    savedError.value = true
    pending = undefined
  })

  // 通信待ちで操作開始を長く止めない。図鑑の同期はバックグラウンドで続ける。
  const ready = () =>
    pending
      ? Promise.race([queue, new Promise<void>(resolve => setTimeout(resolve, 1200))])
      : Promise.resolve()
  function _enqueue(write: (id: string) => Promise<void>) {
    if (!account.value) return
    saving.value++
    queue = queue
      .then(async () => {
        if (uid && !browserOnly) await write(uid)
      })
      .catch(() => {
        savedError.value = true
      })
      .finally(() => {
        saving.value--
      })
  }

  function _update(apply: Update) {
    if (!account.value && !localError.value) book.value = _read()
    const before = book.value
    book.value = apply(before)
    if (pending) pending.push(apply)
    else if (!account.value) _write()
    return before
  }

  function recordRush(report: RushReport) {
    const turn = ++latestRush
    const devices = completedDevices(report)
    awards.value = undefined
    if (devices.length)
      _update(before => {
        const after = collectRush(before, devices)
        if (!account.value && turn === latestRush) awards.value = rushAwards(before, after, devices)
        return after
      })
    const recap = rushRecap(report, Date.now())
    _enqueue(async id => {
      const { saveRush } = await import('@/sim/cleaning/rushStore')
      const result = await saveRush(id, recap, devices)
      saved.value = result.counters
      if (turn === latestRush && devices.length) awards.value = result.awards
      // 後続の清拭や未保存の台を古いスナップショットで上書きしない。
      if (saving.value === 1 && !savedError.value) book.value = result.book
    })
  }

  function record(m: Metrics, score: ScoreResult, combo: number, cartDay?: number) {
    const result = normalResult(m, score, combo, cartDay)
    const before = entry(
      _update(c => recordCollection(c, result)),
      m.device
    )
    _enqueue(async id => {
      const { recordResult } = await import('@/gamification/profileStore')
      const outcome = await recordResult(id, {
        sim: result.sim,
        scenarioId: m.device,
        mode: result.mode,
        durationS: Math.round(m.elapsedMs / 1000),
        stars: score.stars,
        ok: score.stars,
        total: 3,
        points: score.points,
        items: result.items,
        metrics: { ...result.metrics, sessionAt, version: cleaningGamification.scoringVersion },
        scoringVersion: cleaningGamification.scoringVersion
      })
      if (!outcome) savedError.value = true
      else saved.value = outcome.simProfile.counters
    })
    const after = entry(book.value, m.device)
    return {
      added: after.collected && !before.collected,
      gainMs: Math.max(0, before.bestMs - after.bestMs),
      best: after.bestMs > 0 && before.bestMs > after.bestMs
    }
  }
  return {
    book,
    ready,
    pending: () => !!pending || savedError.value,
    account,
    rankOwner,
    localError,
    savedError,
    count,
    record,
    saving,
    recordRush,
    awards,
    normalRecords,
    rushRecords,
    rushBest,
    sessionAt
  }
}
