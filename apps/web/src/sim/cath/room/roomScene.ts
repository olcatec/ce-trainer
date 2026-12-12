/**
 * カテ室の 3D(床置きの C アーム・寝台・覆布をかけた患者・X 線の範囲)。C アームの角度を変えたときだけ描く。
 * 見る位置は、患者の右・足側の術者の立つ所から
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
  PCFSoftShadowMap,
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
import type { CarmAngles } from '../xray/carmCamera'
import { createCarmModel, DETECTOR_ACTIVE, ISO } from './carmModel'
import { createPatientModel } from './patientModel'

/** 見る位置(患者の右・足側・少し高い所)と、見る点 */
export const ROOM_CAMERA = {
  position: new Vector3(-3.6, 2.7, -2.4),
  target: new Vector3(0, 0.85, 0.55)
}
/** X 線の範囲の角錐の底(検出器の有効の面)の一辺の半分 */
const FIELD = DETECTOR_ACTIVE / 2

export class CathRoom {
  readonly renderer: WebGLRenderer
  private readonly _scene = new Scene()
  private readonly _camera = new PerspectiveCamera(32, 4 / 3, 0.1, 30)
  private readonly _carm = createCarmModel()
  private readonly _patient = createPatientModel()
  private readonly _beam: Mesh
  private readonly _disposables: { dispose(): void }[] = []

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFSoftShadowMap
    const pmrem = new PMREMGenerator(this.renderer)
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this._scene.environment = environment
    this._scene.background = new Color(0xdde3e8)
    this._disposables.push(environment)

    this._scene.add(new HemisphereLight(0xffffff, 0x8a939c, 0.9))
    const sun = new DirectionalLight(0xffffff, 1.6)
    sun.position.set(-2.5, 5, 1.5)
    sun.target.position.copy(ISO)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.camera.left = -2.5
    sun.shadow.camera.right = 2.5
    sun.shadow.camera.top = 3
    sun.shadow.camera.bottom = -3
    sun.shadow.bias = -0.0005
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

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false)
    this._camera.aspect = width / Math.max(1, height)
    this._camera.updateProjectionMatrix()
  }

  render(): void {
    this.renderer.render(this._scene, this._camera)
  }

  dispose(): void {
    for (const item of this._disposables) item.dispose()
    this.renderer.dispose()
  }
}
