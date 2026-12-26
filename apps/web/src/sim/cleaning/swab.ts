import { Raycaster, Vector2, type Group, type OrthographicCamera } from 'three'
import type { Board } from '@/sim/cleaning/board'
import type { Dirt } from '@/sim/cleaning/dirt'
import { contact } from '@/sim/cleaning/contact'
import { makeCloth } from '@/sim/cleaning/cloth'
import { makeLens } from '@/sim/cleaning/lens'
import type { makePolish } from '@/sim/cleaning/polish'
import type { Point } from '@/sim/cleaning/gestures'

export function makeSwab(
  canvas: HTMLCanvasElement,
  preview: HTMLCanvasElement,
  local: Group,
  camera: OrthographicCamera,
  dirt: Dirt,
  polish: ReturnType<typeof makePolish>
) {
  const cloth = makeCloth(),
    lens = makeLens(canvas, preview)
  const ray = new Raycaster(),
    cursor = new Vector2()
  function lift(board?: Board) {
    polish.lift()
    cloth.group.visible = false
    board?.lift()
    lens.track()
  }
  function wipe(
    board: Board,
    touch: boolean,
    points: Point[],
    count: number,
    tool: number,
    trial: boolean,
    agent: number,
    print: number
  ) {
    cloth.print(print)
    local.updateWorldMatrix(true, false)
    dirt.inverse.copy(local.matrixWorld).invert()
    let worked = 0,
      active = -1,
      cleared = false
    let stain = board.soil.stain,
      usedTool = 0
    const panels = board.panels
    for (const point of points) {
      ray.setFromCamera(cursor.set(point.x, point.y), camera)
      const hit = contact(ray.ray.applyMatrix4(dirt.inverse), panels)
      if (!hit) {
        lift(board)
        active = -1
        continue
      }
      board.focus(hit.index)
      const change = board.wipe(hit.x, hit.y, count, tool, trial, agent)
      if (!change) {
        active = -1
        continue
      }
      if (change.worked) {
        stain = board.soil.stain
        usedTool = change.tool
      }
      worked += change.worked
      if (change.removed && board.cleared) cleared = true
      active = change.tool
      cloth.show(
        board.panel,
        change.x,
        change.y,
        change.radius,
        active,
        change.agent,
        board.boosted,
        touch
      )
      if (change.worked)
        polish.mark(
          board,
          { index: hit.index, x: change.x, y: change.y },
          cloth.frame,
          change.radius,
          change.removed
        )
    }
    cloth.group.visible = active >= 0
    lens.track(active >= 0 && touch ? points.at(-1) : undefined)
    return { tool: active, worked, cleared, stain, usedTool }
  }

  return { frame: cloth.frame, wipe, lift, preview: lens.draw, dispose: () => cloth.dispose() }
}
