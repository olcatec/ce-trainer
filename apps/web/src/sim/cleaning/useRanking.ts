import type { MessageKey } from '@/i18n'
import { useStandings } from '@/sim/cleaning/useStandings'
import { ref, shallowRef, watch, type Ref } from 'vue'
import type { Board } from '@/sim/cleaning/board'
import { rankError } from '@/sim/cleaning/rankError'
import { rankTrace } from '@/sim/cleaning/rankTrace'
import type { RushReport } from '@/sim/cleaning/rush'

type Action = 'read' | 'join' | 'leave' | 'joinResult'
type Offer = {
  id: string
  report: { version: number; points: number; rows: ReturnType<typeof rankTrace>['rows'] }
}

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
  const offer = shallowRef<Offer>()
  let trace: ReturnType<typeof rankTrace> | undefined
  let ticket: Promise<{ id: string; trial: boolean } | undefined> | undefined
  let pending: Promise<unknown> = Promise.resolve()
  let turn = 0
  function discard() {
    turn++
    trace = ticket = offer.value = undefined
    status.value = 'idle'
  }
  async function call(request: Record<string, unknown>) {
    const uid = owner.value
    const { rankCall } = await import('@/sim/cleaning/rankClient')
    return rankCall(uid, request)
  }
  const standings = useStandings(call)
  async function configure(action: Action, nickname?: string) {
    if (!owner.value || busy.value || saving.value) return
    return (pending = _configure(action, nickname))
  }
  async function _configure(action: Action, nickname?: string) {
    const result = action === 'joinResult' ? offer.value : undefined
    if (action === 'joinResult' && !result) return false
    const round = turn,
      uid = owner.value
    busy.value = true
    failed.value = undefined
    try {
      const profile = await call({ action, ...(nickname ? { nickname } : {}), ...result })
      if (uid !== owner.value) return false
      if (result && profile.points !== result.report.points) throw Error('score')
      standings.clear(result ? profile.acceptedAt : undefined)
      if (profile.nickname === null) {
        name.value = ''
        draw = undefined
        status.value = 'idle'
      } else {
        if (typeof profile.nickname !== 'string' || !profile.nickname) throw Error('nickname')
        draw = _draw(profile.draw)
        name.value = profile.nickname
        if (result && round === turn) status.value = 'accepted'
      }
      if (action !== 'read' || name.value) offer.value = undefined
      if (trace?.opening()) {
        trace.assign(draw)
        prepare?.()
      }
      return true
    } catch (error) {
      const issue = rankError(error, action)
      if (issue.discard) offer.value = undefined
      failed.value = issue.message
      return false
    } finally {
      busy.value = false
      if (uid !== owner.value && owner.value) void configure('read')
    }
  }
  async function start(round: number) {
    // 初参加・設定確認・前回の送信が確定してから開始方法を選ぶ。清拭自体は待たせない。
    await pending
    if (round !== turn) return
    const seed = draw
    try {
      if (seed !== undefined && !trace?.at(1)) {
        if (!trace?.assign(seed)) return
        prepare?.()
      }
      const response = await call(
        seed === undefined ? { action: 'startTrial' } : { action: 'start', draw: seed }
      )
      if (typeof response.id !== 'string') throw Error('id')
      if (seed === undefined) {
        if (round !== turn || !trace?.assign(_draw(response.draw))) return
        prepare?.()
      } else if (draw === seed) draw = _draw(response.draw)
      return { id: response.id, trial: seed === undefined }
    } catch {
      if (seed !== undefined && draw === seed) void configure('read')
    }
  }
  function observe(board: Board, step: number | undefined) {
    if (step === undefined) return discard()
    if (!step) {
      discard()
      trace = rankTrace(
        remaining,
        () => {
          if (!owner.value) return
          ticket = start(turn)
        },
        () => !!owner.value
      )
    }
    trace?.observe(board)
    if (!step) trace?.assign(draw)
  }
  // 1台目をすぐ拭き終えたときだけ、搬出と並行して出題順の到着を待つ。
  async function waitForOrder() {
    if (!ticket || trace?.at(1) || trace?.rows.length !== 1) return
    await Promise.race([ticket, new Promise(resolve => setTimeout(resolve, 1500))])
  }
  async function _submit(report: RushReport) {
    if (!ticket || !trace || !report.points) {
      if (name.value) status.value = 'missed'
      return
    }
    const round = turn
    const current = trace
    const payload = { version: report.version, points: report.points, rows: current.rows }
    status.value = 'sending'
    saving.value++
    try {
      const session = await ticket
      if (!session || !current.valid()) throw Error('start')
      const { id, trial } = session
      if (trial) {
        const result = await call({ action: 'hold', id })
        if (result.held !== true) throw Error('hold')
        if (round === turn) {
          offer.value = { id, report: payload }
          status.value = 'idle'
        }
        return
      }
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
    (uid, prev) => {
      if (prev) {
        discard()
        draw = undefined
        name.value = ''
        standings.clear()
      }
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
    waitForOrder,
    offer,
    observe,
    finish(report: RushReport) {
      return (pending = _submit(report))
    },
    at: (step: number) => trace?.at(step)
  }
}
export type Ranking = ReturnType<typeof useRanking>
