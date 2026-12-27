import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCollection } from '@/sim/cleaning/useCollection'
import { GROUPS } from '@/sim/cleaning/categories'
import { entry, shelf } from '@/sim/cleaning/collection'
import { cleaningGamification, type Metrics } from '@/sim/cleaning/gamification'

const _mocks = vi.hoisted(() => ({
  maybeSignedIn: vi.fn(),
  currentUser: vi.fn(),
  recordResult: vi.fn(),
  loadProfile: vi.fn()
}))
vi.mock('@/auth/session', () => _mocks)
vi.mock('@/gamification/profileStore', () => _mocks)

const _metrics: Metrics = {
  device: 'infusion-pump',
  elapsedMs: 11255,
  remaining: 0,
  priority: 0,
  total: 500
}
const _score = cleaningGamification.score(_metrics)
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

describe('図鑑とアカウントの分離', () => {
  it('ラッシュ完了分だけを登録し、図鑑とメダルを再訪時に引き継ぐ', () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k),
      setItem: (k: string, v: string) => data.set(k, v)
    })
    _mocks.maybeSignedIn.mockReturnValue(false)
    const game = useCollection()
    const group = GROUPS['輸液・栄養']
    const done = group.map(device => ({ ..._metrics, device }))
    const partial = { ..._metrics, device: 'aed' as const, remaining: 1 }
    const report = {
      durationMs: 60000 as const,
      version: 1,
      completed: done.length,
      rows: [...done, partial],
      points: 499,
      best: 499
    }
    game.recordRush(report)
    expect(game.awards.value).toEqual({ added: [...group], medals: ['輸液・栄養'] })
    const restored = useCollection()
    expect(new Set(shelf(restored.book.value))).toEqual(new Set(group))
    expect(restored.count.value).toBe(0)
    expect(entry(restored.book.value, _metrics.device)).toEqual({
      plays: 1,
      collected: true,
      rate: 1000,
      bestMs: 0
    })
    expect(restored.record(_metrics, _score, 1).added).toBe(false)
    restored.recordRush(report)
    expect(restored.awards.value).toEqual({ added: [], medals: [] })
    expect(restored.count.value).toBe(1)
    expect(entry(useCollection().book.value, _metrics.device)).toMatchObject({
      plays: 3,
      bestMs: _metrics.elapsedMs
    })
    restored.recordRush({ ...report, completed: 0, rows: [partial] })
    expect(restored.awards.value).toBeUndefined()
    expect(entry(restored.book.value, 'aed').plays).toBe(0)
  })
  it('ログイン時はゲストの値に触れない。復元前に仕上げた1台も1回だけ反映する', async () => {
    const local = { getItem: vi.fn(), setItem: vi.fn() }
    vi.stubGlobal('localStorage', local)
    _mocks.maybeSignedIn.mockReturnValue(true)
    _mocks.currentUser.mockResolvedValue({ uid: 'trainer' })
    _mocks.loadProfile.mockResolvedValue({
      sims: { cleaning: { cases: {}, counters: { finished: 5 } } }
    })
    _mocks.recordResult.mockResolvedValue({ xp: { total: 1 }, simProfile: { counters: {} } })
    const saved = useCollection()
    saved.record(_metrics, _score, 1)
    await vi.waitFor(() => expect(_mocks.recordResult).toHaveBeenCalledTimes(1))
    expect(_mocks.recordResult).toHaveBeenCalledWith(
      'trainer',
      expect.objectContaining({
        scenarioId: 'infusion-pump',
        durationS: 11,
        metrics: { elapsedMs: 11255, combo: 1, rate: 1000, sessionAt: saved.sessionAt, version: 11 }
      })
    )
    expect(saved.count.value).toBe(6)
    expect(entry(saved.book.value, 'infusion-pump').plays).toBe(1)
    expect(local.getItem).not.toHaveBeenCalled()
    expect(local.setItem).not.toHaveBeenCalled()
  })
  it('プロフィールが更新できない場合は同期失敗を伝え、ゲスト領域に保存しない', async () => {
    const local = { getItem: vi.fn(), setItem: vi.fn() }
    vi.stubGlobal('localStorage', local)
    _mocks.maybeSignedIn.mockReturnValue(true)
    _mocks.currentUser.mockResolvedValue({ uid: 'trainer' })
    _mocks.loadProfile.mockResolvedValue({ sims: {} })
    _mocks.recordResult.mockResolvedValue(null)
    const saved = useCollection()
    saved.record(_metrics, _score, 1)
    await vi.waitFor(() => expect(saved.savedError.value).toBe(true))
    expect(saved.count.value).toBe(1)
    expect(local.setItem).not.toHaveBeenCalled()
  })
  it('ブラウザ限定プレビューでもログイン本人以外とゲストの図鑑は混ざらない', async () => {
    const db = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => db.get(k),
      setItem: (k: string, v: string) => db.set(k, v)
    })
    _mocks.maybeSignedIn.mockReturnValue(true)
    _mocks.currentUser.mockResolvedValue({ uid: 'first' })
    const first = useCollection(true)
    first.record(_metrics, _score, 1)
    await vi.waitFor(() => expect(db.size).toBe(1))
    const restored = useCollection(true)
    await vi.waitFor(() => expect(restored.count.value).toBe(1))
    _mocks.currentUser.mockResolvedValue({ uid: 'second' })
    const second = useCollection(true)
    await vi.waitFor(() => expect(second.account.value).toBe(false))
    expect(second.count.value).toBe(0)
    _mocks.maybeSignedIn.mockReturnValue(false)
    expect(useCollection(true).count.value).toBe(0)
    expect(_mocks.loadProfile).not.toHaveBeenCalled()
    expect(_mocks.recordResult).not.toHaveBeenCalled()
  })
  it('ブラウザ保存不可でもメモリ上で集計を続ける', () => {
    const fail = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail })
    _mocks.maybeSignedIn.mockReturnValue(false)
    const saved = useCollection()
    saved.record(_metrics, _score, 1)
    saved.record(_metrics, _score, 2)
    expect(saved.localError.value).toBe(true)
    expect(saved.count.value).toBe(2)
    expect(_mocks.recordResult).not.toHaveBeenCalled()
  })
  it('壊れたゲスト記録は次の保存で復旧し、再訪後も最短タイムを維持する', () => {
    let json = 'invalid'
    vi.stubGlobal('localStorage', {
      getItem: () => json,
      setItem: (_key: string, value: string) => {
        json = value
      }
    })
    _mocks.maybeSignedIn.mockReturnValue(false)
    const saved = useCollection()
    saved.record(_metrics, _score, 1)
    expect(saved.localError.value).toBe(false)
    const restored = useCollection()
    expect(restored.count.value).toBe(1)
    expect(entry(restored.book.value, 'infusion-pump').bestMs).toBe(11255)
    const faster = { ..._metrics, elapsedMs: 9860 }
    const partial = { ...faster, remaining: 1 }
    expect(restored.record(partial, cleaningGamification.score(partial), 2)).toMatchObject({
      best: false,
      gainMs: 0
    })
    expect(restored.record(faster, _score, 3)).toEqual({ added: false, best: true, gainMs: 1395 })
    expect(restored.record(faster, _score, 4)).toMatchObject({ best: false, gainMs: 0 })
    expect(_mocks.loadProfile).not.toHaveBeenCalled()
  })
})
