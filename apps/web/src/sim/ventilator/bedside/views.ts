import {
  Box3,
  MathUtils,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  type Vector2,
  Vector3,
  type Object3D
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Site } from '@/sim/ventilator/types'

export type ScreenView = 'monitor' | 'control' | 'exam'
export type BedsideView = 'room' | 'patient' | 'device' | ScreenView
type _Screens = Record<ScreenView, { panel: Object3D }>

export type CameraView = BedsideView | 'overview'

export function isScreen(view: CameraView): view is ScreenView {
  return view === 'monitor' || view === 'control' || view === 'exam'
}

/** 重ねて表示する操作パネルを除いた注視領域(CSS px)。 */
export interface CameraFrame {
  x: number
  y: number
  width: number
  height: number
}

interface _Pose {
  eye: Vector3
  at: Vector3
}

/**
 * 自由に動かせる視点(2026-12-16 オーナー決定)。液晶の視点は操作のために正面に固定する。
 * 動かせるのは病室の中だけ: カメラは壁・床・天井の内側(と、その視点の決まった位置)、注視点は部屋の中
 */
export const FREE_VIEWS: ReadonlySet<BedsideView> = new Set(['room', 'patient', 'device'])
const _EYE_BOUNDS = new Box3(new Vector3(-1.9, 0.12, -1.15), new Vector3(1.9, 2.7, 4.0))
const _TARGET_BOUNDS = new Box3(new Vector3(-1.8, 0.2, -1.1), new Vector3(1.8, 2.2, 3.5))

const _FOV = 39
const _TAN = Math.tan(MathUtils.degToRad(_FOV / 2))
const _DURATION = 0.85

/** 視点の幅と高さを両方収める。画面には液晶の法線に沿って近づく。 */
function _pose(view: BedsideView, aspect: number, screens: _Screens): _Pose {
  if (isScreen(view)) {
    const panel = screens[view].panel
    const at = panel.getWorldPosition(new Vector3())
    const forward = new Vector3(0, 0, 1).applyQuaternion(panel.getWorldQuaternion(new Quaternion()))
    const distance = Math.max(panel.scale.y / 0.9, panel.scale.x / (0.94 * aspect)) / (2 * _TAN)
    return { eye: at.clone().addScaledVector(forward, distance), at }
  }
  const portrait = aspect < 1.1
  if (view === 'patient')
    return _fit(new Vector3(0.026, 1.035, -0.35), new Vector3(-0.24, 1.05, 0.7), 0.82, 0.81, aspect)
  if (view === 'device')
    return _fit(
      new Vector3(0.679, 0.87, -0.211),
      new Vector3(-0.15, 0.32, 1.3),
      1.795,
      1.52,
      aspect
    )
  // スマホの縦長の画面は、ベッドと患者が大きく見えるように寄る。電子カルテと呼吸器の端は欠けてよい(2026-12-16 オーナー指示)
  return _fit(
    new Vector3(portrait ? 0.063 : 0.018, portrait ? 0.98 : 0.993, -0.19),
    new Vector3(0.15, portrait ? 1.26 : 0.98, 2.53),
    portrait ? 2.3 : 3.225,
    1.87,
    aspect
  )
}

function _fit(
  at: Vector3,
  direction: Vector3,
  width: number,
  height: number,
  aspect: number
): _Pose {
  const distance = Math.max(height, width / aspect) / (2 * _TAN)
  return { at, eye: at.clone().addScaledVector(direction.normalize(), distance) }
}

/** 出発点は切り替え時の実際の姿勢。別の液晶へはベッドの上を弧を描いて移動する。 */
export class BedsideCamera {
  readonly camera = new PerspectiveCamera(_FOV, 1, 0.045, 16)
  private _view: BedsideView = 'room'
  private _from: _Pose | null = null
  private _to: _Pose | null = null
  private _at = new Vector3()
  private _started: number | null = null
  private _arc = 0
  private readonly _ray = new Raycaster()
  private _controls: OrbitControls | null = null
  private _eyeBounds = _EYE_BOUNDS.clone()
  /** 自由に動かせるのを止める(並べる表示の間など) */
  private _locked = false
  /** 決まった位置から指・マウスで動かした */
  private _moved = false
  /** 自由に動かせるようにしたときの決まった位置(動かしたかの判定に使う) */
  private readonly _enabledEye = new Vector3()
  private readonly _enabledAt = new Vector3()
  progress = 1

  constructor(private readonly _displays: _Screens) {}

  /** 指・マウスでカメラを動かせるようにする(OrbitControls)。ドラッグで回す・ピンチ/ホイールで寄る・2 本指/右ドラッグで平行に動かす */
  attach(element: HTMLElement): void {
    const controls = new OrbitControls(this.camera, element)
    controls.enabled = false
    controls.enableDamping = true
    controls.dampingFactor = 0.14
    controls.zoomToCursor = true
    controls.screenSpacePanning = true
    controls.rotateSpeed = 0.55
    controls.zoomSpeed = 0.9
    controls.panSpeed = 0.8
    controls.minDistance = 0.22
    // 水平より少し下まで(ベッドの下をのぞき込みすぎない)
    controls.maxPolarAngle = Math.PI * 0.6
    // 押しただけ(OrbitControls は pointerdown で start を送る)では動かしたことにしない。決まった位置から実際に離れたときだけ
    controls.addEventListener('change', () => {
      this._clamp()
      if (
        this.camera.position.distanceTo(this._enabledEye) > 0.02 ||
        controls.target.distanceTo(this._enabledAt) > 0.02
      )
        this._moved = true
    })
    this._controls = controls
    element.style.touchAction = ''
  }

  get moved(): boolean {
    return this._moved
  }

  /** 自由に動かせるのを止める・戻す */
  lock(locked: boolean): void {
    this._locked = locked
    if (locked) this._enable(false)
  }

  private _enable(on: boolean): void {
    const controls = this._controls
    if (!controls || controls.enabled === on) return
    controls.enabled = on
    controls.domElement!.style.touchAction = on ? 'none' : ''
    if (!on) return
    // 決まった位置から始める。部屋の外に決まった位置がある視点(縦長の画面の病室)は、そこまでを範囲に入れる
    controls.target.copy(this._at)
    this._enabledEye.copy(this.camera.position)
    this._enabledAt.copy(this._at)
    this._eyeBounds = _EYE_BOUNDS.clone().expandByPoint(this.camera.position)
    controls.maxDistance = Math.max(4.5, this.camera.position.distanceTo(this._at) * 1.15)
    controls.update()
  }

  private _clamp(): void {
    const controls = this._controls
    if (!controls) return
    _TARGET_BOUNDS.clampPoint(controls.target, controls.target)
    this._eyeBounds.clampPoint(this.camera.position, this.camera.position)
    this._at.copy(controls.target)
  }

  dispose(): void {
    this._controls?.dispose()
    this._controls = null
  }

  get view(): BedsideView {
    return this._view
  }

  move(view: BedsideView, animate: boolean): void {
    this._enable(false)
    this._moved = false
    const fromScreen = isScreen(this._view)
    this._from = { eye: this.camera.position.clone(), at: this._at.clone() }
    this._arc = fromScreen && isScreen(view) ? 0.74 : 0
    this._view = view
    this._to = _pose(view, this.camera.aspect, this._displays)
    this._started = null
    this.progress = animate ? 0 : 1
    if (!animate) this.update(0)
  }

  resize(width: number, height: number, frame?: CameraFrame): void {
    if (frame && frame.width > 0 && frame.height > 0) {
      this.camera.setViewOffset(frame.width, frame.height, -frame.x, -frame.y, width, height)
    } else {
      this.camera.aspect = width / height
      this.camera.clearViewOffset()
    }
    this._to = _pose(this._view, this.camera.aspect, this._displays)
    // 指で動かした後は、操作部の開け閉めで決まった位置に戻さない
    if (this.progress === 1 && !this._moved) this.move(this._view, false)
  }

  update(timeS: number): void {
    const free = FREE_VIEWS.has(this._view) && !this._locked && !this._from
    this._enable(free)
    if (free && this._controls) {
      this._controls.update()
      this._at.copy(this._controls.target)
    }
    if (!this._from || !this._to) return
    this._started ??= timeS
    this.progress = Math.max(this.progress, Math.min(1, (timeS - this._started) / _DURATION))
    const t = MathUtils.smootherstep(this.progress, 0, 1)
    const arc = this._arc * 4 * t * (1 - t)
    this.camera.position.lerpVectors(this._from.eye, this._to.eye, t)
    this.camera.position.z += arc
    this.camera.position.y += arc * 0.48
    this._at.lerpVectors(this._from.at, this._to.at, t)
    this.camera.lookAt(this._at)
    this.camera.updateMatrixWorld()
    if (this.progress === 1) {
      this._from = null
      if (FREE_VIEWS.has(this._view) && !this._locked) this._enable(true)
    }
  }

  /** NDC で機器の筐体までを対象にする。点検の輪は CSS px で判定。 */
  target(point: Vector2, objects: Partial<Record<BedsideView, Object3D>>): BedsideView | null {
    this._ray.setFromCamera(point, this.camera)
    let nearest = Infinity
    let choice: BedsideView | null = null
    for (const view of Object.keys(objects) as BedsideView[]) {
      const obj = objects[view]
      if (!obj || !obj.visible) continue
      // 症例に合う筐体へ交換した直後は、最初の描画より先にタップされることがある。
      obj.updateWorldMatrix(true, true)
      const hit = this._ray.intersectObject(obj, true)[0]
      if (hit && hit.distance < nearest) {
        nearest = hit.distance
        choice = view
      }
    }
    return choice
  }

  pickSite(
    markers: Array<[Site, Object3D]>,
    point: Vector2,
    width: number,
    height: number
  ): Site | null {
    let nearest = 32
    let choice: Site | null = null
    for (const [site, mesh] of markers) {
      const p = mesh.position.clone().project(this.camera)
      if (Math.abs(p.z) > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) continue
      const distance = Math.hypot(((point.x - p.x) * width) / 2, ((point.y - p.y) * height) / 2)
      if (distance < nearest) {
        nearest = distance
        choice = site
      }
    }
    return choice
  }
}
