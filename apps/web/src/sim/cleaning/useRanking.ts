import type { MessageKey } from '@/i18n'
import { useStandings } from '@/sim/cleaning/useStandings'
import { ref, watch, type Ref } from 'vue'
import type { Board } from '@/sim/cleaning/board'
import { rankedOrder } from '@/sim/cleaning/rushQueue'
import { RUSH_MS, type RushReport } from '@/sim/cleaning/rush'
import type { RushItem } from '@/sim/cleaning/rushStart'

type Action = 'read' | 'join' | 'leave'
type Trace = RushItem & { inputs: number[] }

function _draw(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0xffffffff)
    throw Error('draw')
  return value
}

export function useRanking(owner: Ref<string>, remaining: () => number, prepare?: () => void) {
  const name = ref('')
  const busy = ref(false),
    failed = ref<MessageKey>(),
    saving = ref(0)
  const status = ref<'idle' | 'sending' | 'accepted' | 'missed'>('idle')
  let draw: number | undefined
  let rows: Trace[] = []
  let order: RushItem[] | undefined
  let opening = false
  let ticket: Promise<string | undefined> | undefined
  let pending = Promise.resolve()
  let turn = 0,
    samples = 0
  async function call(request: Record<string, unknown>) {
    const uid = owner.value
    const { rankCall } = await import('@/sim/cleaning/rankClient')
    return rankCall(uid, request)
  }
  const standings = useStandings(call)
  async function configure(action: Action, nickname?: string) {
    if (!owner.value || busy.value || saving.value) return
    busy.value = true
    failed.value = undefined
    try {
      const profile = await call({ action, ...(nickname ? { nickname } : {}) })
      standings.clear()
      if (profile.nickname === null) {
        name.value = ''
        draw = undefined
        status.value = 'idle'
      } else {
        if (typeof profile.nickname !== 'string' || !profile.nickname) throw Error('nickname')
        draw = _draw(profile.draw)
        name.value = profile.nickname
      }
      if (opening) {
        assign()
        prepare?.()
      }
      return true
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
      if (code === 'functions/unauthenticated' || code === 'functions/permission-denied')
        failed.value = 'ランキングの認証に失敗しました。ページを開き直してお試しください。'
      else if (typeof navigator !== 'undefined' && navigator.onLine === false)
        failed.value = 'オフラインです。接続後に再読み込みしてください。'
      else
        failed.value =
          action === 'read'
            ? 'ランキング設定を読み込めませんでした。少し待ってから再読み込みしてください。'
            : 'ランキング設定の変更を確認できませんでした。再読み込みして設定をご確認ください。'
      return false
    } finally {
      busy.value = false
    }
  }
  async function start(seed: number) {
    try {
      // 再挑戦の画面はすぐ開く。直前の送信が確定するまで次の開始通知だけを待つ。
      await pending
      const response = await call({ action: 'start', draw: seed })
      if (typeof response.id !== 'string') throw Error('id')
      if (draw === seed) draw = _draw(response.draw)
      return response.id
    } catch {
      if (draw === seed) void configure('read')
    }
  }
  // 先読みと検証に同じ出題順を使う。開始通知は最初の有効な清拭まで送らない。
  function assign() {
    const first = rows[0]
    order = first && draw !== undefined ? rankedOrder(draw, first.device, first.unit) : undefined
  }
  function observe(board: Board, step: number) {
    const row: Trace = { device: board.device, unit: board.unit, inputs: [] }
    opening = step === 0
    if (!step) {
      turn++
      status.value = 'idle'
      samples = 0
      rows = [row]
      ticket = undefined
      assign()
    } else rows.push(row)
    let ended = false
    board.trace = (index, worked) => {
      if (opening && worked) {
        opening = false
        if (order && draw !== undefined) ticket = start(draw)
      }
      if (!order || !name.value || !remaining() || ended || samples >= 24001) return
      if (index === -1 && (!row.inputs.length || row.inputs.at(-1) === -1)) return
      if (row.inputs.at(-1) === index) return
      samples++
      row.inputs.push(RUSH_MS - remaining(), index)
      if (worked && board.cleared) ended = true
    }
  }
  async function _submit(report: RushReport) {
    if (!ticket || samples > 24000 || !report.points) {
      if (name.value) status.value = 'missed'
      return
    }
    const round = turn
    const payload = { version: report.version, points: report.points, rows }
    status.value = 'sending'
    saving.value++
    try {
      const id = await ticket
      if (!id) throw Error('start')
      const result = await call({ action: 'finish', id, report: payload })
      if (result.points !== report.points) throw Error('score')
      if (round === turn) {
        standings.clear(result.acceptedAt)
        status.value = 'accepted'
      } else standings.clear()
    } catch {
      if (round === turn) status.value = 'missed'
    } finally {
      saving.value--
    }
  }
  watch(
    owner,
    uid => {
      if (uid) void configure('read')
    },
    { immediate: true }
  )
  return {
    name,
    standings,
    owner,
    busy,
    failed,
    status,
    saving,
    configure,
    observe,
    finish(report: RushReport) {
      return (pending = _submit(report))
    },
    at: (step: number) => order?.[step]
  }
}
export type Ranking = ReturnType<typeof useRanking>
