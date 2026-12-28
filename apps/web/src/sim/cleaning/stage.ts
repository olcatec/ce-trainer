import { DirectionalLight, HemisphereLight, Scene, WebGLRenderer } from 'three'
import type { Scope } from '@/sim/cleaning/scope'
import type { Face } from '@/sim/cleaning/faces'
import type { Rules } from '@/sim/cleaning/soil'
import { Board } from '@/sim/cleaning/board'
import { makeSwab } from '@/sim/cleaning/swab'
import { guideFor, type Direction } from '@/sim/cleaning/guidance'
import { PixelBudget } from '@/sim/cleaning/quality'
import { Dirt } from '@/sim/cleaning/dirt'
import type { Point } from '@/sim/cleaning/gestures'
import { viewFor } from '@/sim/cleaning/exterior'
import type { Slot } from '@/sim/cleaning/events'
import { EXTRA, type Device } from '@/sim/cleaning/devices'
import { makeAssist } from '@/sim/cleaning/assist'
import { makePolish } from '@/sim/cleaning/polish'
import { makeView } from '@/sim/cleaning/view'
import { Models } from '@/sim/cleaning/models'

type Mode = { light: boolean; boosted: boolean; hunt: boolean; rush: boolean; scope: Scope }
/** 1度に作業台に出す機器は1台だけ。外装のローカル座標を拭き取り格子と共有する。 */
export function makeStage(
  canvas: HTMLCanvasElement,
  area: HTMLElement,
  rules: Rules,
  preview: HTMLCanvasElement,
  guide: (dir: Direction | undefined, face: Face) => void
) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const view = makeView(canvas, area)
  const { camera, pivot, local } = view
  const scene = new Scene()
  const key = new DirectionalLight(0xfffaf2, 2.0)
  key.position.set(4, 8, 6)
  const rim = new DirectionalLight(0xbfeaff, 1.2)
  rim.position.set(-3, 3, -2)
  scene.add(pivot, key, rim, new HemisphereLight(0xffffff, 0xbdd2df, 2))
  const dirt = new Dirt(),
    polish = makePolish(dirt),
    assist = makeAssist(),
    models = new Models(dirt),
    swab = makeSwab(canvas, preview, local, camera, dirt, polish)
  const budget = new PixelBudget()
  let board: Board | undefined
  let paused: { board: Board; restore: () => void } | undefined
  let dirty = true,
    frame = 0,
    stopped = false
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const ratio = budget.ratio(w, h, window.devicePixelRatio)
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio)
    renderer.setSize(w, h, false)
    view.fit()
    dirty = true
  }
  function reset(face?: Face) {
    if (!board) return
    view.reset(board, face)
    board.select(view.face)
    dirty = true
  }
  function render() {
    if (stopped || !board || !dirty) {
      budget.pause()
      return
    }
    const now = performance.now()
    if (frame === 0 && budget.sample(now)) resize()
    board.flush()
    local.updateWorldMatrix(true, false)
    dirt.inverse.copy(local.matrixWorld).invert()
    const units = (2 * camera.top) / Math.max(1, canvas.clientHeight)
    const sparkling = assist.sync(board, dirt.inverse, units, now)
    guide(guideFor(board.guide, pivot, local, camera), view.face)
    const animating = polish.step()
    renderer.render(scene, camera)
    dirty = swab.preview(now) || animating || sparkling
  }
  function slide(out: boolean, perfect = false, streak = 0) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    return new Promise<void>(resolve => {
      const start = performance.now()
      function _step(now: number) {
        if (stopped) return resolve()
        const t = reduce
          ? 1
          : Math.min(1, Math.max(0, (now - start) / (out ? (perfect ? 245 : 90) : 95)))
        if (board)
          dirt.finish(
            perfect && !reduce ? Math.min(1, t * 1.42) : -1,
            viewFor(board.device, board.unit),
            streak
          )
        pivot.position.x =
          (out ? (perfect ? Math.max(0, (t - 0.42) / 0.58) ** 2 : t * t) : -((1 - t) ** 2)) *
          camera.right *
          2
        dirty = true
        render()
        if (t === 1) {
          frame = 0
          resolve()
        } else frame = requestAnimationFrame(_step)
      }
      _step(start)
    })
  }
  async function show(slot: Slot, mode: Mode) {
    const { light, boosted, hunt, rush, scope } = mode
    const resume = !rush ? paused : undefined
    let { device, unit = 0 } = resume?.board ?? slot
    const model = await models.get(device, unit).catch((error: unknown) => {
      if (resume || stopped || !EXTRA.some(id => id === device)) throw error
      device = 'patient-monitor'
      unit = 0
      return models.get(device)
    })
    if (stopped) return
    if (board !== paused?.board) board?.dispose()
    local.clear()
    polish.reset()
    local.add(model, swab.frame, polish.group, assist.group)
    if (resume) {
      board = resume.board
      paused = undefined
      board.flush(true)
      view.reset(board)
      resume.restore()
    } else {
      board = new Board(device, dirt, slot.seed, light, rules, boosted, hunt, rush, scope, unit)
      reset()
    }
    await slide(false)
    return board
  }
  function move(dx: number, dy: number, scale: number, wheelAt?: Point) {
    if (!view.move(dx, dy, scale, wheelAt)) return false
    board?.select(view.face)
    dirty = true
    return true
  }
  function lift() {
    swab.lift(board)
    dirty = true
  }
  function wipe(
    points: Point[],
    count: number,
    tool: number,
    trial: boolean,
    agent: number,
    print: number,
    touch: boolean
  ) {
    if (!board) return
    dirty = true
    return swab.wipe(board, touch, points, count, tool, trial, agent, print)
  }
  function hint(count: number, tool: number, trial: boolean) {
    if (!board) return
    view.hint(board, count, tool, trial)
    dirty = true
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  observer.observe(area)
  resize()
  return {
    hold() {
      if (board && !board.rush) paused = { board, restore: view.snapshot() }
    },
    show,
    render,
    move,
    wipe,
    lift,
    reset,
    hint,
    leave: (perfect: boolean, streak = 0) => slide(true, perfect, streak),
    prepare: (next: Slot & { following?: Device }) =>
      !stopped && board && models.prepare(next, board).catch(() => undefined),
    stopLookahead: () => models.stopLookahead(),
    dispose() {
      stopped = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      if (paused?.board !== board) paused?.board.dispose()
      board?.dispose()
      models.dispose()
      swab.dispose()
      polish.dispose()
      assist.dispose()
      dirt.dispose()
      renderer.dispose()
    }
  }
}
export type Stage = ReturnType<typeof makeStage>
