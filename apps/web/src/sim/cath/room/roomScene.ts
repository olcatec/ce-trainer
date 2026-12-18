/**
 * カテ室の 3D(床置きの C アーム・寝台・覆布をかけた患者・X 線の範囲)。C アームの角度を変えたときだけ描く。
 * 患者の右・足側から見て、画面の左に頭と C アーム、右に足を置く。
 * 造影のレンダラーを渡すと、それを借りて 2D のキャンバスに描く(WebGL のコンテキストを 1 つに保つ)。
 * 渡さないとき(造影を描けない端末)だけ、自分のレンダラーを作る
 */
import {
  ACESFilmicToneMapping,
  Color,
  ConeGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import { createCarmModel, DETECTOR_ACTIVE, ISO } from './carmModel'
import { createPatientModel } from './patientModel'
import { SharedCanvasOutput } from './sharedOutput'

/** 見る位置(患者の右・足側・少し高い所)と、見る点 */
export const ROOM_CAMERA = {
  position: new Vector3(3.6, 2.4, -3.2),
  target: new Vector3(0, 1.22, -0.13)
}
/** X 線の範囲の角錐の底(検出器の有効の面)の一辺の半分 */
const FIELD = DETECTOR_ACTIVE / 2
const BACKGROUND = new Color(0xdde3e8)
/** 借りて描くときの画素の倍率の上限(読み出しの量を抑える) */
const SHARED_PIXEL_RATIO = 1.5
/** 胸元と検出器を大きく映す縦の画角(度)と基準の縦横比。足先や管球の端は見切れてよい */
const FOV = 20.5
const FOV_ASPECT = 4 / 3

/** 正方形の小窓でも横の画角を保つ。非表示で幅が 0 のときに 180 度にならないようにする。 */
export function roomFieldOfView(aspect: number): number {
  const fit = Math.max(aspect, 0.5)
  return fit >= FOV_ASPECT
    ? FOV
    : (2 * Math.atan((Math.tan((FOV * Math.PI) / 360) * FOV_ASPECT) / fit) * 180) / Math.PI
}

export class CathRoom {
  private readonly _renderer: WebGLRenderer
  /** 借りて描くときだけ */
  private readonly _output: SharedCanvasOutput | null
  private readonly _scene = new Scene()
  private readonly _camera = new PerspectiveCamera(FOV, FOV_ASPECT, 0.1, 30)
  private readonly _carm = createCarmModel()
  private readonly _patient = createPatientModel()
  private readonly _beam: Mesh
  private readonly _disposables: { dispose(): void }[] = []

  constructor(canvas: HTMLCanvasElement, shared: WebGLRenderer | null = null) {
    if (shared) {
      this._renderer = shared
      this._output = new SharedCanvasOutput(shared, canvas)
    } else {
      this._renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false })
      this._renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      this._renderer.outputColorSpace = SRGBColorSpace
      this._renderer.toneMapping = ACESFilmicToneMapping
      this._renderer.shadowMap.enabled = true
      this._renderer.setClearColor(BACKGROUND, 1)
      this._output = null
    }
    // 影の種類は影の描き方だけに効く(造影の場面に影を落とす光は無い)
    this._renderer.shadowMap.type = PCFShadowMap
    const pmrem = new PMREMGenerator(this._renderer)
    const room = new RoomEnvironment()
    const environment = pmrem.fromScene(room, 0.04).texture
    pmrem.dispose()
    room.dispose()
    this._scene.environment = environment
    this._disposables.push(environment)

    this._scene.add(new HemisphereLight(0xffffff, 0x8a939c, 0.9))
    const sun = new DirectionalLight(0xffffff, 1.6)
    sun.position.set(2.5, 5, 1.5)
    sun.target.position.copy(ISO)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.camera.left = -2.5
    sun.shadow.camera.right = 2.5
    sun.shadow.camera.top = 3
    sun.shadow.camera.bottom = -3
    sun.shadow.bias = -0.0005
    // 影のテクスチャは借りたレンダラーに残るので、捨てるときに消す
    this._disposables.push(sun.shadow)
    this._scene.add(sun, sun.target)

    const floorGeometry = new PlaneGeometry(12, 12)
    const floorMaterial = new MeshStandardMaterial({ color: 0xc9cfd4, roughness: 0.85 })
    const floor = new Mesh(floorGeometry, floorMaterial)
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this._scene.add(floor, this._carm.root, this._patient.root)
    this._disposables.push(floorGeometry, floorMaterial, this._carm, this._patient)

    // X 線の範囲(焦点から検出器の面への角錐)
    const beamGeometry = new ConeGeometry(FIELD * Math.SQRT2, 1, 4, 1, true)
    beamGeometry.rotateY(Math.PI / 4)
    const beamMaterial = new MeshBasicMaterial({
      color: 0xffd54f,
      transparent: true,
      opacity: 0.22,
      depthWrite: false
    })
    this._beam = new Mesh(beamGeometry, beamMaterial)
    this._scene.add(this._beam)
    this._disposables.push(beamGeometry, beamMaterial)

    this._camera.position.copy(ROOM_CAMERA.position)
    this._camera.lookAt(ROOM_CAMERA.target)
  }

  setAngles(angles: CarmAngles): void {
    this._carm.setAngles(angles)
    const { source, detector } = this._carm.beam()
    const axis = detector.clone().sub(source)
    const length = axis.length()
    // 角錐の頂点(上)を焦点に、底を検出器に置く
    this._beam.scale.set(1, length, 1)
    this._beam.position.copy(source).addScaledVector(axis, 0.5)
    this._beam.quaternion.copy(
      new Quaternion().setFromUnitVectors(new Vector3(0, -1, 0), axis.normalize())
    )
  }

  /** CSS の大きさで */
  resize(width: number, height: number): void {
    if (this._output) {
      const ratio = Math.min(window.devicePixelRatio, SHARED_PIXEL_RATIO)
      this._output.setSize(width * ratio, height * ratio)
    } else {
      this._renderer.setSize(width, height, false)
    }
    const aspect = width / Math.max(1, height)
    this._camera.aspect = aspect
    this._camera.fov = roomFieldOfView(aspect)
    this._camera.updateProjectionMatrix()
  }

  render(): void {
    if (this._output) this._output.render(this._scene, this._camera, BACKGROUND)
    else this._renderer.render(this._scene, this._camera)
  }

  /** 借りたレンダラーは捨てない。自分のものは、コンテキストもすぐ手放す */
  dispose(): void {
    for (const item of this._disposables) item.dispose()
    this._output?.dispose()
    if (this._output) return
    this._renderer.dispose()
    this._renderer.forceContextLoss()
  }
}
