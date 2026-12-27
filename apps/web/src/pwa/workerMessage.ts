export function askWorker(
  worker: ServiceWorker,
  request: string,
  timeout = 5000
): Promise<unknown> {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const finish = (value: unknown) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), timeout)
    channel.port1.onmessage = (event: MessageEvent<unknown>) => finish(event.data)
    try {
      worker.postMessage(request, [channel.port2])
    } catch {
      finish(null)
    }
  })
}

/** 一時的な読み込みや応答待ちだけを再試行する。演習や保存の終了は待ち続けない。 */
export async function tryUpdate(
  worker: ServiceWorker,
  safe: () => boolean
): Promise<'busy' | 'retry' | 'updating'> {
  for (const delay of [0, 500, 1500]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    if (!safe() || worker.state !== 'installed') return 'busy'
    const result = await askWorker(worker, 'ce:try-update', 10000)
    if (result === 'updating') return result
    if (result !== 'retry' && result !== null) return 'busy'
  }
  return 'retry'
}
