import { Group, Mesh, OrthographicCamera, Vector3, type Object3D } from 'three'
import { CLOTH_UNITS } from '@/sim/cleaning/part'
import { wipeRadius } from '@/sim/cleaning/devices'
import { gripAim } from '@/sim/cleaning/grip'
import { viewFor } from '@/sim/cleaning/exterior'
import { arcAngle, faceAngle, facing, panelPoint, type Face } from '@/sim/cleaning/faces'
import type { Board } from '@/sim/cleaning/board'
import type { Point } from '@/sim/cleaning/gestures'

/** 拡大中も回転中心は機器に固定する。角度を変えるのはユーザーの操作時だけ。 */
export function makeView(canvas: HTMLCanvasElement, area: HTMLElement = canvas) {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 8000)
  const pivot = new Group(),
    local = new Group()
  pivot.add(local)
  let zoom = 1,
    width = 1,
    height = 1
  let offsetY = 0
  const bounds = new WeakMap<Object3D, Map<string, { width: number; height: number }>>()
  // 初期角度とショートカットごとに一度だけ測る。自由回転中に倍率は変えない。
  function measure(model: Object3D, angle: string) {
    const sizes = bounds.get(model) ?? new Map<string, { width: number; height: number }>()
    const cached = sizes.get(angle)
    if (cached) return cached
    local.updateWorldMatrix(true, true)
    const p = new Vector3()
    let x = 0,
      y = 0
    model.traverseVisible(mesh => {
      if (!(mesh instanceof Mesh)) return
      const positions = mesh.geometry.getAttribute('position')
      if (!positions) return
      // 外装の切り出しで除外した付属品の頂点は参照されなくなっても残っている。
      const index = mesh.geometry.getIndex()
      const used = index ? new Uint8Array(positions.count) : undefined
      for (let j = 0; j < (index?.count ?? positions.count); j++) {
        const i = index ? index.getX(j) : j
        if (used?.[i]) continue
        if (used) used[i] = 1
        p.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld)
        x = Math.max(x, Math.abs(p.x - pivot.position.x))
        y = Math.max(y, Math.abs(p.y - pivot.position.y))
      }
    })
    const size = {
      width: Math.max(width * 0.85, x * 2.06),
      height: Math.max(height * 0.85, y * 2.06)
    }
    sizes.set(angle, size)
    bounds.set(model, sizes)
    return size
  }

  function fit() {
    // 描画と入力は全面。初期倍率だけを上下の操作パネルの間に合わせる。
    const ratio = canvas.clientWidth / Math.max(1, canvas.clientHeight)
    const portrait = canvas.clientWidth < canvas.clientHeight
    const available = area.clientHeight - (area === canvas ? 0 : portrait ? 56 : 16)
    const units = Math.max(height / Math.max(1, available), width / Math.max(1, area.clientWidth))
    const half = (units * canvas.clientHeight) / 2 / zoom
    camera.left = -half * ratio
    camera.right = half * ratio
    camera.top = half
    camera.bottom = -half
    // 標準倍率で上部の案内にかかる分だけ機器を下げる。描画と清拭位置に同じ投影を使う。
    if (area !== canvas && canvas.clientHeight && canvas.clientWidth) {
      const top = area.getBoundingClientRect().top - canvas.getBoundingClientRect().top
      const shift = Math.max(0, top + 8 - (canvas.clientHeight - height / units) / 2)
      const { clientWidth: w, clientHeight: h } = canvas
      offsetY = (2 * shift) / h
      camera.setViewOffset(w, h, 0, -shift, w, h)
    } else camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  function reset(board: Pick<Board, 'device'> & { rush?: boolean; unit?: number }, face?: Face) {
    const view = viewFor(board.device, board.unit)
    local.position.set(...view.center).negate()
    if (face) pivot.rotation.set(face === 'top' ? Math.PI / 2 : 0, faceAngle(face), 0)
    else pivot.rotation.set(0.12, -0.19, 0)
    camera.position.set(0, 0, 3500)
    width = view.width
    height = view.height
    // ラッシュは1区画だけ。操作部の狭い機器も1台目と同じ位置から拭ける。
    if (board.rush) {
      const panel = view.panels[0]!
      pivot.rotation.set(0, 0, 0)
      local.position.x = -panel.x
      local.position.y = -panel.y
      width = panel.contour ? panel.width * 1.1 : Math.max(panel.width * 1.25, width * 0.64)
      height = panel.contour ? panel.height * 1.1 : Math.max(panel.height * 1.35, height * 0.64)
      // 正面の上に取っ手がある機器でも、清拭面を大きく保ちながら上端に余白を取る。
      if (!panel.contour && local.children[0])
        height = Math.max(
          height,
          Math.min(height * 1.15, measure(local.children[0], 'rush').height)
        )
    } else if (local.children[0]) {
      const size = measure(local.children[0], face ?? 'initial')
      width = size.width
      height = size.height
    }
    zoom = 1
    fit()
  }
  function move(dx: number, dy: number, scale: number, wheelAt?: Point) {
    const next = Math.min(10, Math.max(0.65, zoom * scale))
    const sensitivity = 0.009 / Math.sqrt(Math.max(1, (zoom + next) / 2))
    const pitch = Math.max(-1.1, Math.min(Math.PI / 2, pivot.rotation.x + dy * sensitivity))
    if (!dx && pitch === pivot.rotation.x && next === zoom) return false
    pivot.rotation.y += dx * sensitivity
    pivot.rotation.x = pitch
    if (next === zoom) return true
    // 指の位置には追従しない。PCのホイールだけカーソルの位置を保つ。
    if (wheelAt) {
      const shift = 1 - zoom / next
      camera.position.x += wheelAt.x * camera.right * shift
      camera.position.y += (wheelAt.y + offsetY) * camera.top * shift
    }
    // 等倍に戻すときに中心へ飛ばず、拡大で生じた余白に合わせて徐々に中央へ戻す。
    const clamp = (v: number, span: number, half: number) => {
      if (next <= 1) return 0
      const limit = Math.min(span * 0.52, half * zoom * (1 - 1 / next))
      return Math.max(-limit, Math.min(limit, v))
    }
    camera.position.x = clamp(camera.position.x, width, camera.right)
    camera.position.y = clamp(camera.position.y, height, camera.top)
    zoom = next
    fit()
    return true
  }
  function hint(board: Board, finished = 0, manual = -1, trial = false) {
    reset(board)
    const p = board.panel
    const [x, dirtyY] = board.target()
    const y = gripAim(p, dirtyY)
    const angle = arcAngle(p, y)
    if (p.underside) pivot.rotation.set(-0.09, p.underside === 'back' ? Math.PI : 0, 0)
    else if (p.face === 'top')
      pivot.rotation.set(Math.PI / 2 - Math.abs(angle), angle < 0 ? Math.PI : 0, 0)
    else pivot.rotation.set(0, faceAngle(p.face), 0)
    const target = new Vector3(...panelPoint(p, x, y))
      .add(local.position)
      .applyEuler(pivot.rotation)
    camera.position.set(target.x, target.y, 3500)
    // 小さな支柱や操作部を案内するときも、布で画面が埋まらないようにする。
    const radius =
      (board.baseRadius * wipeRadius(finished, manual, trial, board.boosted)) / (10 * CLOTH_UNITS)
    const limit = Math.max(
      1,
      (Math.min(area.clientWidth, area.clientHeight) * camera.top * 0.5) /
        canvas.clientHeight /
        radius
    )
    zoom = Math.min(
      10,
      limit,
      Math.max(
        1.5,
        (camera.top * 2 * area.clientHeight) / (canvas.clientHeight * Math.max(p.height, p.width))
      )
    )
    fit()
    // 拭き残しへのショートカットは従来どおり画面中央を狙う。
    camera.position.y -= offsetY * camera.top
    camera.updateMatrixWorld()
  }
  function snapshot() {
    const rotation = pivot.rotation.clone(),
      position = camera.position.clone()
    const saved = { zoom, width, height }
    return () => {
      pivot.rotation.copy(rotation)
      camera.position.copy(position)
      zoom = saved.zoom
      width = saved.width
      height = saved.height
      fit()
    }
  }
  return {
    snapshot,
    camera,
    pivot,
    local,
    fit,
    move,
    reset,
    hint,
    get face() {
      return facing(pivot.rotation.y, pivot.rotation.x)
    }
  }
}
