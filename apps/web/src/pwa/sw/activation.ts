/** false は演習・保存中。応答がない場合は null を返して再試行できるようにする。 */
function _canUpdate(
  client: WindowClient | ServiceWorker,
  request: string
): Promise<boolean | null> {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const finish = (ready: boolean | null) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(ready)
    }
    const timer = setTimeout(() => finish(null), 2500)
    channel.port1.onmessage = event => finish(typeof event.data === 'boolean' ? event.data : null)
    try {
      client.postMessage(request, [channel.port2])
    } catch {
      finish(null)
    }
  })
}

async function _tabs(): Promise<WindowClient[]> {
  const clients = await _sw.clients.matchAll({ type: 'window', includeUncontrolled: true })
  return clients.filter(client => client.frameType !== 'nested')
}

let _switching: ReturnType<typeof _apply> | undefined

async function _apply(probe: boolean): Promise<'busy' | 'retry' | 'updating'> {
  // 保存後に端末から削除された教材があれば、タブの操作を止める前に補う。
  await _prepare()
  const windows = await _tabs()
  let responsive = windows
  if (probe) {
    // 応答がないタブのタイムアウトを待つ間も、ほかのタブは操作可能にしておく。
    const state = await Promise.all(windows.map(client => _canUpdate(client, 'ce:probe')))
    if (state.includes(false)) return 'busy'
    // OS がバックグラウンドのタブを凍結すると応答できない。再開時も画面は残す。
    if (windows.some((client, i) => state[i] === null && client.visibilityState !== 'hidden'))
      return 'retry'
    responsive = windows.filter((_, i) => state[i] === true)
  }

  let activated = false
  try {
    const ready = await Promise.all(
      responsive.map(client => _canUpdate(client, 'ce:prepare-update'))
    )
    if (ready.includes(false)) return 'busy'
    const active = _sw.registration.active
    if (ready.includes(null) || !active || !(await _canUpdate(active, 'ce:idle'))) return 'retry'
    const ids = new Set(windows.map(client => client.id))
    const locked = new Set(responsive.map(client => client.id))
    if (
      (await _tabs()).some(
        client =>
          !ids.has(client.id) || (!locked.has(client.id) && client.visibilityState !== 'hidden')
      )
    )
      return 'retry'
    await _sw.skipWaiting()
    activated = true
    return 'updating'
  } finally {
    if (!activated) {
      for (const client of responsive) client.postMessage('ce:cancel-update')
    }
  }
}

async function _request(port: MessagePort, probe: boolean): Promise<void> {
  // 各タブの自動更新が重なっても、確認と切り替えは一度だけ行う。
  _switching ??= _apply(probe).finally(() => {
    _switching = undefined
  })
  try {
    port.postMessage(await _switching)
  } catch {
    port.postMessage('retry')
  }
}

_sw.addEventListener('message', event => {
  const port = event.ports[0]
  if (!port) return
  // 旧版のページは ce:probe に応答しないため、従来の確認手順を使う。
  if (event.data === 'ce:apply' || event.data === 'ce:try-update') {
    event.waitUntil(_request(port, event.data === 'ce:try-update'))
  }
})
