/**
 * 結果の画面の、冠動脈を強調した 3D(部品は reviewMeshes.ts)。
 * 向きは C アームの角度に合わせ、透視の表示と同じ向き(検出器の側から見た向き)で描く。角度などを変えたときだけ描く
 */
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Material,
  type Mesh
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { CathCaseDoc } from '../quiz/caseDoc'
import { beamDirection, type CarmAngles } from '@/sim/shared/xray/carmCamera'
import { buildReviewMeshes, type ReviewMeshes } from './reviewMeshes'

const FOV = 30
/** 近づける倍率の範囲 */
export const ZOOM_RANGE = [1, 5] as const

export interface ScreenLabel {
  text: string
  x: number
  y: number
  lesion: boolean
}

export class CoronaryModel3D {
  readonly renderer: WebGLRenderer
  private readonly _scene = new Scene()
  private readonly _camera = new PerspectiveCamera(FOV, 1, 1, 3000)
  private readonly _light = new DirectionalLight(0xffffff, 1.6)
  private readonly _parts: ReviewMeshes
  private readonly _disposables: { dispose(): void }[] = []
  private _angles: CarmAngles = { lao: 0, cranial: 0 }
  private _zoom = 1
  private _width = 1
  private _height = 1

  /** コア(loadCathCore)を読み込んでから作る */
  constructor(canvas: HTMLCanvasElement, doc: CathCaseDoc) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.toneMapping = ACESFilmicToneMapping
    const pmrem = new PMREMGenerator(this.renderer)
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this._disposables.push(environment)
    this._scene.environment = environment
    // 画面の地(slate-950)と同じ色にして、正方形の縁を見せない
    this._scene.background = new Color(0x020617)
    this._camera.up.set(0, 0, 1)
    this._scene.add(new HemisphereLight(0xffffff, 0x1e293b, 0.6), this._light, this._light.target)

    this._parts = buildReviewMeshes(doc)
    const { vessels, mainVessels, heart, aorta, halo } = this._parts
    for (const mesh of [vessels, mainVessels, heart, aorta, halo]) if (mesh) this._add(mesh)
  }

  private _add(mesh: Mesh): void {
    this._scene.add(mesh)
    this._disposables.push(mesh.geometry, mesh.material as Material)
  }

  setAngles(angles: CarmAngles): void {
    this._angles = { ...angles }
  }

  /** 近づける倍率(1 で全体。大きくすると責任病変に寄る) */
  setZoom(zoom: number): void {
    this._zoom = Math.min(ZOOM_RANGE[1], Math.max(ZOOM_RANGE[0], zoom))
  }

  /** 主要な血管(AHA の区域の番号のある枝)だけを出すか */
  setMainOnly(mainOnly: boolean): void {
    this._parts.vessels.visible = !mainOnly
    this._parts.mainVessels.visible = mainOnly
  }

  /** 心臓と大動脈の基部を出すか */
  setHeartVisible(visible: boolean): void {
    this._parts.heart.visible = visible
    this._parts.aorta.visible = visible
  }

  resize(width: number, height: number): void {
    this._width = Math.max(1, width)
    this._height = Math.max(1, height)
    this.renderer.setSize(this._width, this._height, false)
    this._camera.aspect = this._width / this._height
    this._camera.updateProjectionMatrix()
  }

  render(): void {
    const { bounds, lesion } = this._parts
    // 2 倍ほどまでに、見る点を責任病変へ寄せきる(それより近づけるときは病変が真ん中のまま)
    const toward = Math.min(1, (this._zoom - ZOOM_RANGE[0]) / 1.5)
    const target = bounds.center.clone().lerp(lesion?.position ?? bounds.center, toward)
    // 縦長の枠では横の画角の方が狭いので、狭い方に収める
    const half = (FOV / 2) * (Math.PI / 180)
    const narrow = Math.min(half, Math.atan(Math.tan(half) * this._camera.aspect))
    const fit = (bounds.radius * 1.1) / Math.sin(narrow)
    // 検出器の側から見る(透視の表示と同じ、左右を反転した向き)
    this._camera.position
      .copy(target)
      .addScaledVector(beamDirection(this._angles), fit / this._zoom)
    this._camera.lookAt(target)
    this._camera.updateMatrixWorld()
    this._parts.halo?.quaternion.copy(this._camera.quaternion)
    // 光は見る人の少し上・左から
    const up = new Vector3().setFromMatrixColumn(this._camera.matrixWorld, 1)
    const right = new Vector3().setFromMatrixColumn(this._camera.matrixWorld, 0)
    this._light.position
      .copy(this._camera.position)
      .addScaledVector(up, 120)
      .addScaledVector(right, -80)
    this._light.target.position.copy(target)
    this._light.target.updateMatrixWorld()
    this.renderer.render(this._scene, this._camera)
  }

  /**
   * 画面の上の、責任病変の文字と区域の番号(numbers のとき)の位置(CSS の画素)。
   * カメラの後ろのものと、先に置いた文字に重なる番号は省く(責任病変の文字を先に置く)
   */
  labels(numbers: boolean): ScreenLabel[] {
    const project = (position: Vector3) => {
      const p = position.clone().project(this._camera)
      return { x: ((p.x + 1) / 2) * this._width, y: ((1 - p.y) / 2) * this._height, z: p.z }
    }
    const { lesion, lesionText, marks, haloRadius } = this._parts
    const up = new Vector3().setFromMatrixColumn(this._camera.matrixWorld, 1)
    const candidates: ScreenLabel[] = []
    const add = (position: Vector3, text: string, isLesion: boolean) => {
      const p = project(position)
      if (p.z < 1) candidates.push({ text, x: p.x, y: p.y, lesion: isLesion })
    }
    if (lesion) add(lesion.position.clone().addScaledVector(up, haloRadius), lesionText, true)
    if (numbers) for (const mark of marks) add(mark.position, `#${mark.label}`, false)
    const placed: ScreenLabel[] = []
    for (const label of candidates) {
      const clash = placed.some(
        other =>
          Math.abs(other.x - label.x) < (other.lesion ? 46 : 26) &&
          Math.abs(other.y - label.y) < (other.lesion ? 26 : 16)
      )
      if (!clash) placed.push(label)
    }
    return placed
  }

  dispose(): void {
    for (const item of this._disposables) item.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
