/**
 * 冠動脈を強調した 3D(部品は reviewMeshes.ts)。結果の画面と「バーチャル冠動脈」で使う。
 * 向きは C アームの角度に合わせ、透視の表示と同じ向き(検出器の側から見た向き)で描く。角度などを変えたときだけ描く。
 * shared を渡すと、そのレンダラー(造影の)を借りて 2D のキャンバスに描く(スマホで WebGL のコンテキストを増やさない)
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
import type { CoronaryTree } from '../coronaryCore'
import type { CathCaseDoc } from '../quiz/caseDoc'
import { SharedCanvasOutput } from '../room/sharedOutput'
import { POINT_STRIDE } from '../xray/vesselLayer'
import { beamDirection, type CarmAngles } from '@/sim/shared/xray/carmCamera'
import {
  buildLesionMarkers,
  buildReviewMeshes,
  type LesionMarking,
  type ReviewMeshes
} from './reviewMeshes'
import { hitVessel, segmentGroup, type VesselFocus } from '@/sim/cath/review/vesselFocus'
import { CoronaryDepth } from '@/sim/cath/review/coronaryDepth'
import { segmentPositions, type SegmentPosition } from './vesselTubes'

const FOV = 30
/** 近づける倍率の範囲 */
export const ZOOM_RANGE = [1, 5] as const
/** 画面の地(slate-950)。正方形の縁を見せない */
const BACKGROUND = new Color(0x020617)
/** 借りて描くときの画素の倍率の上限(読み出しの量を抑える) */
const SHARED_PIXEL_RATIO = 1.5

export interface ScreenLabel {
  text: string
  x: number
  y: number
  lesion: boolean
  /** 選んでいる病変(結果の画面の責任病変も) */
  selected?: boolean
}

/** 押した位置にある血管(AHA の区域の番号のある所だけ) */
export interface VesselPick {
  /** 区域("1"〜"15"・"4AV"・"4PD") */
  segment: string
  /** 区域の中の位置(0〜100。病変の position_pct と同じ数え方) */
  positionPct: number
  /** 木の点の番号 */
  index: number
  /** 画面の上の位置(CSS の画素)と、押した位置からの距離 */
  x: number
  y: number
  distance: number
}

export interface CoronaryModel3DOptions {
  /** 借りるレンダラー(省くと自分で作る) */
  shared?: WebGLRenderer | null
  /** 印を付ける病変(省くと責任病変) */
  marking?: LesionMarking
}

export class CoronaryModel3D {
  readonly renderer: WebGLRenderer
  /** 借りて描くときだけ */
  private readonly _output: SharedCanvasOutput | null
  private readonly _scene = new Scene()
  private readonly _camera = new PerspectiveCamera(FOV, 1, 1, 3000)
  private readonly _light = new DirectionalLight(0xffffff, 2.15)
  private readonly _depth = new CoronaryDepth()
  private _parts: ReviewMeshes
  /** 部品(木を作り直すと捨てる) */
  private _partDisposables: { dispose(): void }[] = []
  /** 病変の印(印だけを替えるときにも捨てる) */
  private _markerDisposables: { dispose(): void }[] = []
  /** 環境光(作り直さない) */
  private readonly _disposables: { dispose(): void }[] = []
  /** 区域の番号のある点の番号と、区域・区域の中の位置(押して選ぶ) */
  private _pickable: SegmentPosition[] = []
  private _angles: CarmAngles = { lao: 0, cranial: 0 }
  private _focus: VesselFocus = null
  private _zoom = 1
  private _width = 1
  private _height = 1

  /** コア(loadCathCore)を読み込んでから作る */
  constructor(
    private readonly _canvas: HTMLCanvasElement,
    doc: CathCaseDoc,
    options: CoronaryModel3DOptions = {}
  ) {
    if (options.shared) {
      this.renderer = options.shared
      this._output = new SharedCanvasOutput(options.shared, _canvas)
    } else {
      this.renderer = new WebGLRenderer({ canvas: _canvas, antialias: true, alpha: false })
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
      this.renderer.outputColorSpace = SRGBColorSpace
      this.renderer.toneMapping = ACESFilmicToneMapping
      this._output = null
      this._scene.background = BACKGROUND
    }
    const pmrem = new PMREMGenerator(this.renderer)
    const room = new RoomEnvironment()
    const environment = pmrem.fromScene(room, 0.04).texture
    pmrem.dispose()
    room.dispose()
    this._disposables.push(environment)
    this._scene.environment = environment
    this._scene.environmentIntensity = 0.72
    this._camera.up.set(0, 0, 1)
    this._scene.add(new HemisphereLight(0xffffff, 0x1e293b, 0.6), this._light, this._light.target)

    this._parts = this._build(doc, options.marking)
  }

  private _build(doc: CathCaseDoc, marking?: LesionMarking): ReviewMeshes {
    const parts = buildReviewMeshes(doc, marking)
    this._depth.attach(parts)
    const { vessels, mainVessels, heart, aorta, lesions } = parts
    for (const mesh of [vessels, mainVessels, heart, aorta]) this._add(mesh, this._partDisposables)
    for (const lesion of lesions) this._add(lesion.halo, this._markerDisposables)
    this._pickable = segmentPositions(parts.tree)
    return parts
  }

  private _add(mesh: Mesh, list: { dispose(): void }[]): void {
    this._scene.add(mesh)
    list.push(mesh.geometry, mesh.material as Material)
  }

  private _removeMarkers(): void {
    for (const lesion of this._parts.lesions) this._scene.remove(lesion.halo)
    for (const item of this._markerDisposables) item.dispose()
    this._markerDisposables = []
  }

  /** 病変の印だけを替える(選んだ病変を変えたとき。木は作り直さない) */
  setMarking(marking: LesionMarking): void {
    this._removeMarkers()
    const lesions = buildLesionMarkers(this._parts.tree, marking)
    for (const lesion of lesions) this._add(lesion.halo, this._markerDisposables)
    this._parts = { ...this._parts, lesions }
  }

  /** 木(走行・病変)を替える。主要血管のみの設定は今のまま */
  setDoc(doc: CathCaseDoc, marking?: LesionMarking): void {
    const mainOnly = this._parts.mainVessels.visible
    const { vessels, mainVessels, aorta } = this._parts
    for (const mesh of [vessels, mainVessels, this._parts.heart, aorta]) this._scene.remove(mesh)
    this._removeMarkers()
    for (const item of this._partDisposables) item.dispose()
    this._partDisposables = []
    this._parts = this._build(doc, marking)
    this.setMainOnly(mainOnly)
  }

  /** 管にした木(病変を入れたもの。よく見える角度を選ぶのに使う) */
  get tree(): CoronaryTree {
    return this._parts.tree
  }

  setAngles(angles: CarmAngles): void {
    this._angles = { ...angles }
  }

  /** 近づける倍率(1 で全体。大きくすると選んだ病変に寄る) */
  setZoom(zoom: number): void {
    this._zoom = Math.min(ZOOM_RANGE[1], Math.max(ZOOM_RANGE[0], zoom))
  }

  setFocus(group: VesselFocus): void {
    this._focus = group
    this._depth.setFocus(group)
  }

  /** 3D 上の CSS 画素。細い血管を押しやすいよう、近くの区域も拾う。 */
  pickGroup(x: number, y: number): VesselFocus {
    if (x < 0 || y < 0 || x >= this._width || y >= this._height) return null
    const { vessels, mainVessels } = this._parts
    const mesh = mainVessels.visible ? mainVessels : vessels
    const group = hitVessel(mesh, this._camera, x / this._width, y / this._height)
    if (group) return group
    const pick = this.pick(x, y, 10)
    return pick ? segmentGroup(pick.segment) : null
  }

  /** 主要な血管(AHA の区域の番号のある枝)だけを出すか */
  setMainOnly(mainOnly: boolean): void {
    this._parts.vessels.visible = !mainOnly
    this._parts.mainVessels.visible = mainOnly
  }

  /** CSS の大きさで */
  resize(width: number, height: number): void {
    this._width = Math.max(1, width)
    this._height = Math.max(1, height)
    if (this._output) {
      const ratio = Math.min(window.devicePixelRatio, SHARED_PIXEL_RATIO)
      this._output.setSize(this._width * ratio, this._height * ratio)
    } else this.renderer.setSize(this._width, this._height, false)
    this._depth.resize(this._canvas.width, this._canvas.height)
    this._camera.aspect = this._width / this._height
    this._camera.updateProjectionMatrix()
  }

  render(): void {
    const { bounds, lesions } = this._parts
    const focus = lesions.find(lesion => lesion.selected)
    // 2 倍ほどまでに、見る点を選んだ病変へ寄せきる(それより近づけるときは病変が真ん中のまま)
    const toward = Math.min(1, (this._zoom - ZOOM_RANGE[0]) / 1.5)
    const target = bounds.center.clone().lerp(focus?.point.position ?? bounds.center, toward)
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
    for (const lesion of lesions) lesion.halo.quaternion.copy(this._camera.quaternion)
    // 拡大しても光の方向は一定。見る人の左上から照らす。
    const up = new Vector3().setFromMatrixColumn(this._camera.matrixWorld, 1)
    const right = new Vector3().setFromMatrixColumn(this._camera.matrixWorld, 0)
    this._light.position
      .copy(target)
      .addScaledVector(beamDirection(this._angles), 1)
      .addScaledVector(up, 0.63)
      .addScaledVector(right, -0.42)
    this._light.target.position.copy(target)
    this._light.target.updateMatrixWorld()
    this._depth.render(this.renderer, this._camera, this._parts)
    if (this._output) this._output.render(this._scene, this._camera, BACKGROUND)
    else this.renderer.render(this._scene, this._camera)
  }

  /** 3D の点の、画面の上の位置(CSS の画素)。z が 1 以上ならカメラの後ろ */
  private _project(position: Vector3): { x: number; y: number; z: number } {
    const p = position.clone().project(this._camera)
    return { x: ((p.x + 1) / 2) * this._width, y: ((1 - p.y) / 2) * this._height, z: p.z }
  }

  /**
   * 画面の上の、病変の文字と区域の番号(numbers のとき)の位置(CSS の画素)。
   * カメラの後ろのものと、先に置いた文字に重なる番号は省く(選んだ病変・ほかの病変の文字を先に置く)
   */
  labels(numbers: boolean): ScreenLabel[] {
    const { lesions, marks } = this._parts
    const up = new Vector3().setFromMatrixColumn(this._camera.matrixWorld, 1)
    const candidates: ScreenLabel[] = []
    const add = (position: Vector3, text: string, isLesion: boolean, selected = false) => {
      const p = this._project(position)
      if (p.z < 1) candidates.push({ text, x: p.x, y: p.y, lesion: isLesion, selected })
    }
    const ordered = [...lesions].sort((a, b) => Number(b.selected) - Number(a.selected))
    for (const lesion of ordered)
      add(
        lesion.point.position.clone().addScaledVector(up, lesion.radius),
        lesion.text,
        true,
        lesion.selected
      )
    if (numbers)
      for (const mark of marks) {
        if (!this._focus || segmentGroup(mark.label) === this._focus)
          add(mark.position, `#${mark.label}`, false)
      }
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

  /**
   * 画面の位置 (x, y)(CSS の画素。キャンバスの左上から)に一番近い、区域の番号のある血管の点。
   * maxPx より遠ければ null。近さが同じくらい(4 px 以内)なら、カメラに近い(手前の)方
   */
  pick(x: number, y: number, maxPx = 18): VesselPick | null {
    const points = this._parts.tree.points
    const position = new Vector3()
    let best: (VesselPick & { depth: number }) | null = null
    for (const item of this._pickable) {
      const at = item.index * POINT_STRIDE
      position.set(points[at]!, points[at + 1]!, points[at + 2])
      const p = this._project(position)
      if (p.z >= 1) continue
      const distance = Math.hypot(p.x - x, p.y - y)
      if (distance > maxPx) continue
      const better =
        !best ||
        distance < best.distance - 4 ||
        (Math.abs(distance - best.distance) <= 4 && p.z < best.depth)
      if (better)
        best = {
          segment: item.segment,
          positionPct: item.positionPct,
          index: item.index,
          x: p.x,
          y: p.y,
          distance,
          depth: p.z
        }
    }
    if (!best) return null
    const { segment, positionPct, index, distance } = best
    return { segment, positionPct, index, x: best.x, y: best.y, distance }
  }

  /** 借りたレンダラーは捨てない。自分のものは、コンテキストもすぐ手放す */
  dispose(): void {
    for (const item of this._partDisposables) item.dispose()
    for (const item of this._markerDisposables) item.dispose()
    for (const item of this._disposables) item.dispose()
    this._depth.dispose()
    this._output?.dispose()
    if (this._output) return
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
