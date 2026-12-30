import { onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import init from '@/wasm/sim-cleaning/sim_cleaning'
import type { Device } from '@/sim/cleaning/devices'
import { useTips, type Tip } from '@/sim/cleaning/tips'
import { makeStage, type Stage } from '@/sim/cleaning/stage'
import { bindGestures, type Point } from '@/sim/cleaning/gestures'
import { makeSound } from '@/sim/cleaning/sound'
import { useResults } from '@/sim/cleaning/results'
import { useRanking } from '@/sim/cleaning/useRanking'
import { useRush } from '@/sim/cleaning/rush'
import { workClock } from '@/sim/cleaning/clock'
import { useWork } from '@/sim/cleaning/useWork'
import { dayNumber, useEvents, type EventKind } from '@/sim/cleaning/events'
import { t } from '@/i18n'
import type { Rules } from '@/sim/cleaning/soil'
import type { Board } from '@/sim/cleaning/board'
import type { Face } from '@/sim/cleaning/faces'

export type CleaningPlayProps = { tips: Tip[]; rules: Rules; mode: 'rush' | 'normal' }
export function useCleaning(canvas: Ref<HTMLCanvasElement | null>, props: CleaningPlayProps) {
  const phase = ref<'loading' | 'swap' | 'live' | 'error'>('loading')
  const index = ref(0)
  const draw = crypto.getRandomValues(new Uint32Array(1))[0]!
  const results = useResults()
  const { history, count, bonus, rushBest, rankOwner } = results
  const work = useWork()
  const { started, time, rate, sync, sound, manual, agent } = work
  const events = useEvents(results.book, draw, results.pending, step => ranking.at(step))
  const { current, print, hunt, trial } = events
  if (props.mode === 'rush') events.pick('rush', false)
  const rush = useRush(current, rate, started)
  const { active, running } = rush
  const ranking = useRanking(rankOwner, rush.remainingMs, () => active.value && void _prepare())
  const menu = ref<'options' | 'summary' | 'collection' | 'events' | 'rush' | null>(null)
  const guide = useTips(props.tips, draw)
  let stage: Stage | undefined, board: Board | undefined
  let closed = false
  let gestures: ReturnType<typeof bindGestures> | undefined
  const audio = makeSound()
  const live = () => phase.value === 'live' && !menu.value && !document.hidden
  const clock = workClock(time, live, rush, b => {
    const row = b.started ? { ...b.metrics, tip: guide.tip.value } : b.metrics
    const report = rush.end(row, rushBest.value)
    results.recordRush(report)
    void ranking.finish(report)
    _clearInput()
    menu.value = 'rush'
    if (sound.value) audio.play('result')
  })
  function _fail(error: unknown) {
    console.error(error)
    phase.value = 'error'
  }
  async function _swap(perfect: boolean, combo = 0) {
    phase.value = 'swap'
    clock.exchange(true)
    _clearInput()
    await Promise.all([stage?.leave(perfect, combo), ranking.waitForOrder()])
    await _arrive()
  }
  async function _arrive() {
    if (!stage || closed) return
    try {
      index.value = active.value ? current.value!.step : history.value.length
      if (active.value && !index.value) rush.reset()
      const slot = events.slot(count.value)
      started.value = false
      time.value = rate.value = 0
      board = await stage.show(slot, events.mode(count.value, bonus.value))
      if (closed || !board) return
      ranking.observe(board, active.value ? index.value : undefined)
      events.shown(board.device)
      if (slot.device !== board.device)
        results.notify([t('機器を読み込めなかったため、生体情報モニタで続けます')])
      guide.show(index.value, board)
      sync(board)
      clock.exchange(false)
      clock.reset()
      phase.value = 'live'
      void _prepare()
    } catch (error) {
      _fail(error)
    }
  }
  const _prepare = () => stage?.prepare(events.upcoming(count.value, rush.canLookAhead.value))
  watch(rush.canLookAhead, on => (on ? void _prepare() : stage?.stopLookahead()))
  function _lift() {
    stage?.lift()
    work.track(false, -1, 0)
  }
  function _move(x: number, y: number, scale: number, wheelAt?: Point) {
    if (!live() || !stage || !board) return false
    const old = board.index
    if (!stage.move(x, y, scale, wheelAt)) return false
    if (old !== board.index) sync(board)
    return true
  }
  function _clearInput() {
    gestures?.clear()
    _lift()
    clock.reset()
  }
  function toggle(value: typeof menu.value) {
    if (clock.tick(board) || running.value) return
    _clearInput()
    if (value === 'events') events.day.value = dayNumber(new Date())
    if (value === 'summary' && history.value.length && !active.value && sound.value)
      audio.play('result')
    menu.value = value
  }
  async function choose(kind?: EventKind, id?: Device, part = 0) {
    if (!stage || phase.value !== 'live' || clock.tick(board)) return
    if (running.value && (kind || id)) return
    if (kind === 'rush' && menu.value !== 'rush') {
      if (current.value || events.queued.value) return
      guide.hold()
      stage.hold()
    }
    menu.value = null
    _clearInput()
    const swap = id
      ? events.request(id, started.value, part)
      : events.pick(kind, kind !== 'rush' && started.value && !hunt.value && !active.value)
    if (!swap) {
      if (id) results.notify([t('次の清拭に予約しました')])
      return _prepare()
    }
    results.notify([])
    await _swap(false)
  }
  async function finish(fromSummary = false) {
    if (!board || !live() || !board.started || !stage) return
    if (rate.value < 1000 && (active.value || clock.tick(board))) return
    const combo = results.finalize(board, guide.tip.value, draw, events, rush)
    if (!fromSummary && sound.value) audio.finish(rate.value === 1000, active.value ? combo : 0)
    await _swap(rate.value === 1000, combo)
  }
  function _wipe(points: Point[], touch: boolean) {
    if (!live() || !board || !stage || clock.tick(board)) return
    const old = board.index
    const change = active.value
      ? stage.wipe(points, 2, 1, false, -1, print.value, touch)
      : stage.wipe(points, count.value, manual.value, trial.value, agent.value, print.value, touch)
    if (!change) return
    work.track(touch, change.tool, points.at(-1)?.x ?? 0)
    if (change.worked || board.index !== old) sync(board)
    if (!change.worked) return
    guide.read()
    if (touch && change.cleared) work.buzz(rate.value === 1000)
    if (rate.value === 1000) void finish()
    else if (sound.value)
      audio.play(change.cleared ? 'panel' : 'wipe', change.stain, change.usedTool)
  }
  function _focus(target?: Face | 'detail') {
    if (!board || !live() || clock.tick(board)) return
    _clearInput()
    if (target === 'detail') {
      board.next()
      stage?.hint(active.value ? 2 : count.value, active.value ? 1 : manual.value, trial.value)
    } else stage?.reset(target)
    sync(board)
  }
  onMounted(async () => {
    try {
      await Promise.all([init(), results.ready()])
      if (closed || !canvas.value || !work.area.value || !work.preview.value) return
      stage = makeStage(canvas.value, work.area.value, props.rules, work.preview.value, work.guide)
      const actions = { enabled: live, wipe: _wipe, lift: _lift, move: _move }
      gestures = bindGestures(canvas.value, { ...actions, learned: work.learned })
      clock.start(stage.render, () => board, _clearInput)
      await _arrive()
    } catch (error) {
      _fail(error)
    }
  })
  onUnmounted(() => {
    closed = true
    clock.stop()
    gestures?.dispose()
    stage?.dispose()
    void audio.dispose()
  })
  return {
    ...results,
    ...work,
    ...events,
    rush,
    ranking,
    choose,
    phase,
    index,
    menu,
    tip: guide.tip,
    toggle,
    clearInput: _clearInput,
    review: () => _focus('detail'),
    reset: (face?: Face) => _focus(face),
    finish
  }
}
