import { effectScope, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCinePlayback } from '@/components/cath/play/useCinePlayback'

function _player() {
  const scope = effectScope()
  const active = ref(true)
  const frames: number[] = []
  let id = 0
  const queue = new Map<number, FrameRequestCallback>()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queue.set(++id, callback)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => queue.delete(key))
  function tick(now: number): void {
    const callbacks = [...queue.values()]
    queue.clear()
    for (const callback of callbacks) callback(now)
  }
  const playback = scope.run(() => useCinePlayback(active, frame => frames.push(frame)))!
  return { ...playback, active, frames, queue, tick, scope }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('透視の一時停止', () => {
  it('操作しない間は描かず、回転しても同じコマを描き、次のコマから再開する', async () => {
    const player = _player()
    player.tick(0)
    player.tick(16)
    player.tick(67)
    player.paused.value = true
    await nextTick()
    player.tick(140)
    expect(player.frames).toEqual([1, 2])
    expect(player.queue.size).toBe(0)

    player.invalidate()
    player.invalidate()
    player.tick(210)
    expect(player.frames).toEqual([1, 2, 2])
    expect(player.queue.size).toBe(0)

    player.paused.value = false
    await nextTick()
    player.tick(5000)
    expect(player.frames).toEqual([1, 2, 2, 3])
    player.scope.stop()
    expect(player.queue.size).toBe(0)
  })

  it('3D だけの表示から透視に戻っても、造影側を替えても、停止したコマを保つ', async () => {
    const player = _player()
    player.tick(0)
    player.tick(100)
    player.paused.value = true
    player.active.value = false
    await nextTick()
    player.invalidate()
    player.tick(200)
    expect(player.frames).toEqual([1, 2])

    player.active.value = true
    await nextTick()
    player.tick(300)
    player.restartInjection()
    player.tick(400)
    expect(player.frames).toEqual([1, 2, 2, 2])

    player.paused.value = false
    await nextTick()
    player.restartInjection()
    player.tick(500)
    expect(player.frames.at(-1)).toBe(1)
    player.scope.stop()
  })
})
