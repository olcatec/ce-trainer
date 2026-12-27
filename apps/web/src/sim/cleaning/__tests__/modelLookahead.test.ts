import { shallowRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { allowLookahead, ModelLookahead } from '@/sim/cleaning/modelLookahead'
import { useEvents } from '@/sim/cleaning/events'

describe('返却ラッシュの2台先の読み込み', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('通信量節約や低速の申告があれば追加分を取得しない', () => {
    expect(allowLookahead()).toBe(true)
    expect(allowLookahead({ effectiveType: '4g' })).toBe(true)
    expect(allowLookahead({ saveData: true })).toBe(false)
    for (const effectiveType of ['slow-2g', '2g', '3g'])
      expect(allowLookahead({ effectiveType })).toBe(false)
  })

  it('先読みで出題を進めず、ランキングの順番が確定したら差し替える', () => {
    const assigned =
      vi.fn<(step: number) => { device: 'thermometer' | 'infusion-pump' } | undefined>()
    const events = useEvents(shallowRef({}), 42, () => false, assigned)
    expect(events.upcoming(0, true).following).toBeUndefined()
    events.pick('rush', false)
    const first = events.slot(0)
    const next = events.upcoming(0, true)
    expect(events.upcoming(0, false).following).toBeUndefined()
    expect(events.slot(0)).toEqual(first)
    expect(events.upcoming(0, true)).toEqual(next)
    assigned.mockImplementation(step => ({ device: step === 1 ? 'infusion-pump' : 'thermometer' }))
    expect(events.upcoming(0, true)).toMatchObject({
      device: 'infusion-pump',
      following: 'thermometer'
    })
    assigned.mockReturnValue(undefined)
    events.advance(true)
    expect(events.slot(0).device).toBe(next.device)
    expect(events.upcoming(0, true).device).toBe(next.following)
  })

  it('同じファイルは一度だけ取得し、消費後は次の候補に変わっても中断しない', async () => {
    const request = vi
      .fn<(url: string, options: RequestInit) => Promise<Response>>()
      .mockResolvedValue(new Response('glTF'))
    vi.stubGlobal('fetch', request)
    const ahead = new ModelLookahead()
    ahead.prepare('a')
    ahead.prepare('a')
    expect(request).toHaveBeenCalledTimes(1)
    const result = ahead.take('a')
    expect(ahead.take('a')).toBeUndefined()
    ahead.prepare('b')
    ahead.prepare()
    expect(request.mock.calls[0]![1].signal?.aborted).toBe(false)
    expect(request.mock.calls[1]![1].signal?.aborted).toBe(true)
    expect(new TextDecoder().decode(await result)).toBe('glTF')
  })

  it('取得できなければ通常の読み込みに戻せる', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
    )
    const ahead = new ModelLookahead()
    for (const url of ['a', 'b']) {
      ahead.prepare(url)
      expect(await ahead.take(url)).toBeUndefined()
    }
  })
})
