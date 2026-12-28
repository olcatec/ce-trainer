export function allowLookahead(connection?: unknown) {
  if (!connection || typeof connection !== 'object') return true
  if ('saveData' in connection && connection.saveData) return false
  const speed = 'effectiveType' in connection ? connection.effectiveType : undefined
  return speed !== 'slow-2g' && speed !== '2g' && speed !== '3g'
}

/** ラッシュの2台先だけを圧縮状態で保持。次の候補になったときに展開する。 */
export class ModelLookahead {
  private _pending?: {
    url: string
    abort: AbortController
    bytes: Promise<ArrayBuffer | undefined>
  }

  prepare(url?: string) {
    if (url && this._pending?.url === url) return
    this._pending?.abort.abort()
    this._pending = undefined
    if (!url) return
    const abort = new AbortController()
    const bytes = fetch(url, { signal: abort.signal, priority: 'low' })
      .then(response => (response.ok ? response.arrayBuffer() : undefined))
      .catch(() => undefined)
    this._pending = { url, abort, bytes }
  }

  take(url: string) {
    if (this._pending?.url !== url) return
    const { bytes } = this._pending
    this._pending = undefined
    return bytes
  }
}
