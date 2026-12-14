import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FromWorker, ToWorker } from '../protocol'
import { SessionClosedError, VentilatorSession } from '../session'
import { ReadyQueue } from '../workerQueue'

/** Worker の代わり(送られたメッセージを残し、返事は手で流す) */
class FakeWorker {
  static last: FakeWorker | null = null
  readonly sent: ToWorker[] = []
  terminated = false
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null

  constructor() {
    FakeWorker.last = this
  }

  postMessage(message: ToWorker): void {
    this.sent.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  reply(message: FromWorker): void {
    this.onmessage?.({ data: message } as MessageEvent<FromWorker>)
  }
}

describe('Worker の準備の間のメッセージ(ReadyQueue)', () => {
  it('準備ができるまでためて、できたら届いた順に流す。以後はすぐ流す', () => {
    const queue = new ReadyQueue<string>()
    const handled: string[] = []
    queue.push('command')
    queue.push('speed')
    queue.push('finish')
    expect(queue.size).toBe(3)
    expect(handled).toEqual([])
    queue.open(message => handled.push(message))
    expect(handled).toEqual(['command', 'speed', 'finish'])
    expect(queue.size).toBe(0)
    queue.push('skip')
    expect(handled).toEqual(['command', 'speed', 'finish', 'skip'])
  })
})

describe('VentilatorSession の dispose', () => {
  beforeEach(() => {
    vi.stubGlobal('Worker', FakeWorker)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('待っている操作・早送り・終えるを SessionClosedError で reject し、Worker を止める', async () => {
    const session = new VentilatorSession('{}', '1', {
      onReady: () => {},
      onFrame: () => {},
      onView: () => {},
      onError: () => {}
    })
    const worker = FakeWorker.last!
    expect(worker.sent[0]?.type).toBe('init')
    const sent = session.send({ type: 'finish' })
    const skipped = session.skipTo(1000)
    const finished = session.finish()
    session.dispose()
    expect(worker.terminated).toBe(true)
    await expect(sent).rejects.toBeInstanceOf(SessionClosedError)
    await expect(skipped).rejects.toBeInstanceOf(SessionClosedError)
    await expect(finished).rejects.toBeInstanceOf(SessionClosedError)
    // 捨てた後の呼び出しも、すぐ失敗する(解決しないまま残さない)
    await expect(session.send({ type: 'finish' })).rejects.toBeInstanceOf(SessionClosedError)
    await expect(session.finish()).rejects.toBeInstanceOf(SessionClosedError)
  })

  it('返事が来た操作はふつうに解決する(dispose の後に reject し直さない)', async () => {
    const session = new VentilatorSession('{}', '1', {
      onReady: () => {},
      onFrame: () => {},
      onView: () => {},
      onError: () => {}
    })
    const worker = FakeWorker.last!
    const sent = session.send({ type: 'draw_abg' })
    const command = worker.sent[1]
    expect(command?.type).toBe('command')
    const id = command?.type === 'command' ? command.id : -1
    worker.reply({ type: 'command_result', id, view: {} as never })
    await expect(sent).resolves.toBeUndefined()
    session.dispose()
  })
})
