import { Vector3, type PerspectiveCamera } from 'three'
import { SEGMENT_LABELS } from '@/sim/cath/coronaryCore'
import type { CoronaryLayer } from '@/sim/cath/spike/coronaryLayer'
import { contrastReader, LOOP_SECONDS, type ContrastSources } from '@/sim/cath/spike/testTree'
import { POINT_STRIDE } from '@/sim/cath/xray/vesselLayer'

/** 心尖の近くを走る前下行枝と後下行枝だけを対象にする。 */
const _APICAL = new Set(['8', '4PD', '15'])
const _MAX_DISTANCE_MM = 15
const _MOVE_SECONDS = 0.9
const _smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

export interface ApexPan {
  /** 拡張末期の心尖、造影が届いた時点の心尖と血管(患者座標、mm) */
  rest: Vector3
  apex: Vector3
  artery: Vector3
  /** 造影中の呼吸で画面外へ戻らないよう、移動量を決めるときにだけ使う位置。 */
  positions: Vector3[]
  startSeconds: number
}

/** 造影を替えたときだけ計算する。閉塞・側副血行路も含めて、実際に染まる経路を使う。 */
export function planApexPan(
  coronary: Pick<CoronaryLayer, 'tree' | 'frame' | 'shiftAt'>,
  sources: ContrastSources
): ApexPan | null {
  const { frame, tree } = coronary
  const rest = new Vector3(...frame.apex)
  const source = [sources.lca, sources.rca]
  let closest = _MAX_DISTANCE_MM
  let index = -1
  const point = new Vector3()
  for (let i = 0; i < tree.points; i++) {
    if (!_APICAL.has(SEGMENT_LABELS[tree.segments[i]!]!)) continue
    const side = tree.side[i]!
    const slot = i * POINT_STRIDE
    const direct = source[side] && tree.base[slot + 4]! < 1e8 && tree.density[i]! > 0
    const cross = source[1 - side] && tree.cross[i * 2]! < 1e8 && tree.cross[i * 2 + 1]! > 0
    if (!direct && !cross) continue
    const distance = point.fromArray(tree.base, slot).distanceTo(rest)
    if (distance < closest) {
      closest = distance
      index = i
    }
  }
  if (index < 0) return null
  const slot = index * POINT_STRIDE
  const own = source[tree.side[index]!]
  const other = source[1 - tree.side[index]!]
  // 主流か側副から造影が届き始める時刻。1 コマずつの再生にも、途中へのシークにも同じ値を使う。
  for (let ms = 0; ms < LOOP_SECONDS * 1000; ms += 50) {
    const seconds = ms / 1000
    const direct = own
      ? contrastReader(own, seconds)(tree.base[slot + 4]!) * tree.density[index]!
      : 0
    const cross = other
      ? contrastReader(other, seconds)(tree.cross[index * 2]!) * tree.cross[index * 2 + 1]!
      : 0
    if (Math.max(direct, cross) < 0.08) continue
    const moved = (p: Vector3, at: number) =>
      p.clone().add(new Vector3().fromArray(coronary.shiftAt(p.toArray(), at)))
    const artery = point.fromArray(tree.base, slot)
    const positions: Vector3[] = []
    for (
      let at = ms + _MOVE_SECONDS * 1000;
      at <= Math.min(ms + 3500, LOOP_SECONDS * 1000);
      at += 200
    ) {
      positions.push(moved(rest, at), moved(artery, at))
    }
    return {
      rest,
      apex: moved(rest, ms),
      artery: moved(artery, ms),
      positions,
      startSeconds: seconds
    }
  }
  return null
}

/** 同じ辺から心尖と血管が切れる軸だけを補正する。ふちに近いだけでは動かさない。 */
function _direction(rest: number, apex: number, artery: number, edge: number): number {
  const sign = Math.sign(apex)
  return Math.min(sign * rest, sign * apex, sign * artery) > edge ? sign : 0
}

/** 角度を変えたときだけ、寝台の補正量の変化を 0.5 秒に分散する。映像の時刻を使い、各画面で独立させる。 */
export class TableTransition {
  private _plan: ApexPan | null = null
  private _history: { t: number; x: number; y: number }[] = []

  reset(): void {
    this._plan = null
    this._history.length = 0
  }

  /** 検出器の面内で絶対位置を補間する。カメラを回しても奥行き方向への移動は生じない。 */
  position(plan: ApexPan, t: number, target: Vector3): Vector3 {
    const history = this._history
    const last = history.at(-1)
    if (this._plan !== plan || (last && t <= last.t)) this.reset()
    this._plan = plan
    history.push({ t, x: target.x, y: target.y })
    while (history.length > 1 && t - history[1]!.t >= 0.5) history.shift()
    let previous = history[0]!
    target.set(previous.x, previous.y, 0)
    // 個々の角度変更の差を重ねる。連続ドラッグでも途中で補間を最初からやり直さない。
    for (let i = 1; i < history.length; i++) {
      const step = history[i]!
      const weight = _smooth((t - step.t) / 0.5)
      target.x += (step.x - previous.x) * weight
      target.y += (step.y - previous.y) * weight
      previous = step
    }
    return target
  }
}

/** 元の寝台位置からの移動量(mm)。向き・倍率は保ち、造影後は次のループまでに元に戻す。 */
export function tableOffset(
  camera: PerspectiveCamera,
  collimator: number,
  plan: ApexPan | null,
  seconds: number,
  transition?: TableTransition
): Vector3 | null {
  if (!plan) {
    transition?.reset()
    return null
  }
  const t = seconds % LOOP_SECONDS
  const weight =
    _smooth((t - plan.startSeconds) / _MOVE_SECONDS) * _smooth((LOOP_SECONDS - t) / _MOVE_SECONDS)
  if (weight === 0) {
    transition?.reset()
    return null
  }
  const edge = Math.min(1, collimator)
  const rest = plan.rest.clone().project(camera)
  const apex = plan.apex.clone().project(camera)
  const artery = plan.artery.clone().project(camera)
  const x = _direction(rest.x, apex.x, artery.x, edge)
  const y = _direction(rest.y, apex.y, artery.y, edge)
  if (!x && !y && !transition) return null

  // 見切れた方向にだけ余白を画面幅の 2 % とる。呼吸を追跡せず、奥行きごとの必要量の最大値を使う。
  const limit = edge - 0.04
  let dx = 0
  let dy = 0
  const local = new Vector3()
  if (x || y)
    for (const p of [plan.apex, plan.artery, ...plan.positions]) {
      local.copy(p).applyMatrix4(camera.matrixWorldInverse)
      const halfWidthMm = -local.z / camera.projectionMatrix.elements[0]
      dx = Math.max(dx, x * local.x - limit * halfWidthMm)
      dy = Math.max(dy, y * local.y - limit * halfWidthMm)
    }
  local.set(dx * x, dy * y, 0)
  transition?.position(plan, t, local)
  return local.lengthSq() < 1e-12
    ? null
    : local.applyQuaternion(camera.quaternion).multiplyScalar(weight)
}
