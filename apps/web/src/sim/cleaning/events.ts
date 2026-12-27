import { computed, ref, shallowRef, type Ref } from 'vue'
import { rushQueue } from '@/sim/cleaning/rushQueue'
import { UNITS } from '@/sim/cleaning/units'
import { jstDay } from '@/gamification/day'
import { normalScope } from '@/sim/cleaning/scope'
import { lineup, recentDevices, rememberDevice } from '@/sim/cleaning/lineup'
import { deviceAt, type Device } from '@/sim/cleaning/devices'
import { printFor, ownsPrint, type Collection } from '@/sim/cleaning/collection'

export type EventKind = 'cart' | 'hunt' | 'rush'
export interface Round {
  kind: EventKind
  day: number
  step: number
  finished: number
}
export type Slot = { device: Device; unit?: number; seed: number }
const _devices = ['patient-monitor', 'infusion-pump', 'defibrillator'] as const

// 日付は開始時に外から渡して固定する。日本時間の暦日を1970年からの日数に変換。
export function dayNumber(date: Date) {
  return Math.floor(Date.parse(jstDay(date) + 'T00:00:00Z') / 86400000)
}
export function eventDevice(round: Round, queue: ReturnType<typeof rushQueue>): Slot {
  const { kind, day, step } = round
  if (kind === 'rush') return { ...queue.at(step), seed: step + 1 }
  const seed = 7 + ((day * 37 + step * 61) % 991)
  if (kind === 'hunt') return { device: 'patient-monitor', seed }
  const offset = day % 2 === 0 ? step : 2 * step
  return { device: _devices[(day + offset) % 3]!, seed }
}

export function useEvents(
  book: Ref<Collection>,
  draw: number,
  pending = () => false,
  ranked?: (step: number) => Omit<Slot, 'seed'> | undefined
) {
  const day = ref(dayNumber(new Date()))
  const current = shallowRef<Round>()
  const queued = shallowRef<Round>()
  const normal = ref(0)
  let sequence = 0
  let regular = false
  let order: Device[] | undefined
  const rush = rushQueue(draw)
  let chosen: { device: Device; unit: number } | undefined, waiting: typeof chosen
  function request(device: Device, started: boolean, unit = 0) {
    if (started) waiting = { device, unit }
    else chosen = { device, unit }
    return !started
  }
  const selected = ref<number>()
  const print = computed(() => {
    const chosen = selected.value ?? (book.value.cartDay ? printFor(book.value.cartDay) : 0)
    return ownsPrint(book.value, chosen) ? chosen : 0
  })
  function pick(kind: EventKind | undefined, started: boolean) {
    if (kind === 'rush') rush.start()
    if (!started && (kind === 'rush' || current.value?.kind === 'rush')) {
      current.value = kind ? { kind, day: day.value, step: 0, finished: 0 } : undefined
      return true
    }
    waiting = undefined
    if (!started) chosen = undefined
    const next = kind ? { kind, day: day.value, step: 0, finished: 0 } : undefined
    if (started) {
      queued.value = next
      return false
    }
    queued.value = undefined
    current.value = next
    return true
  }
  // 順番を進めずに候補を取得する。2台先もランキングの確定順を優先する。
  function upcoming(count: number, lookAhead: boolean): Slot & { following?: Device } {
    const next = slot(count + Number(!hunt.value), true)
    const round = current.value
    if (round?.kind !== 'rush' || !lookAhead) return next
    const step = round.step + 2
    return { ...next, following: (ranked?.(step) ?? rush.at(step)).device }
  }
  function slot(count: number, next = false): Slot {
    const round = current.value
    if (round?.kind === 'rush') {
      const step = round.step + Number(next)
      const assigned = step && ranked?.(step)
      if (assigned) return { ...assigned, seed: step + 1 }
    }
    if (!next && round) return eventDevice(round, rush)
    if (next && queued.value) return eventDevice(queued.value, rush)
    if (next && (round?.kind === 'rush' || (round?.kind === 'cart' && round.step < 2)))
      return eventDevice({ ...round, step: round.step + 1 }, rush)
    const n = normal.value + Number(next && !round && !chosen)
    const manual = next ? waiting : chosen
    if (manual) return { ...manual, seed: 7 + ((draw + n) % 991) }
    order ??= lineup(book.value, draw, recentDevices(), pending())
    const device = deviceAt(
      n,
      count,
      draw,
      sequence + Number(next && !round && !chosen && regular),
      order
    )
    if (!next) regular = order.includes(device)
    const units = UNITS[device]
    if (units)
      return { device, seed: n + 1, unit: (book.value['plays_' + device] ?? 0) % units.length }
    return { device, seed: n + 1 }
  }
  function shown(id: Device) {
    if (current.value?.kind === 'rush') rush.shown(current.value.step)
    if (!current.value && !chosen) rememberDevice(id)
  }
  function scope() {
    return current.value || chosen ? ('full' as const) : normalScope(normal.value, draw)
  }
  function mode(count: number, bonus: boolean) {
    const racing = current.value?.kind === 'rush'
    const standard = !racing && !hunt.value
    return {
      light: standard && count >= 8,
      boosted: standard && bonus,
      hunt: hunt.value,
      rush: racing,
      scope: scope()
    }
  }
  function advance(success: boolean) {
    const round = current.value
    if (round?.kind === 'rush') {
      current.value = { ...round, step: round.step + 1, finished: round.finished + 1 }
      return
    }
    if (!round && !chosen) {
      normal.value++
      if (regular) sequence++
    }
    chosen = waiting
    waiting = undefined
    current.value = queued.value
    queued.value = undefined
    if (round?.kind === 'cart') {
      const finished = round.finished + Number(success)
      if (round.step < 2) current.value = { ...round, step: round.step + 1, finished }
      else if (finished === 3) return round.day
    }
    return undefined
  }
  const hunt = computed(() => current.value?.kind === 'hunt')
  return {
    day,
    current,
    queued,
    normal,
    trial: computed(() => !current.value && normal.value === 2 && (book.value.finished ?? 0) < 2),
    print,
    selected,
    pick,
    request,
    slot,
    upcoming,
    advance,
    hunt,
    scope,
    mode,
    shown
  }
}
