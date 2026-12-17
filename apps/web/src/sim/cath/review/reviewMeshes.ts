/**
 * 結果の画面の 3D の部品: 症例の冠動脈の木の管・半透明の心臓と大動脈の基部・病変の印(輪)。
 * 印は、結果の画面では責任病変だけ(黄色)。「バーチャル冠動脈」では置いた病変すべて(選んだものが黄色、ほかは白)。
 * 形は拡張末期で止めたもの(拍動・造影剤は入れない)。コア(loadCathCore)を読み込んでから作る
 */
import {
  BufferAttribute,
  CatmullRomCurve3,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry
} from 'three'
import { AortaModel, type AortaSpec } from '../aortaCore'
import { posedAorta } from '../heartPose'
import type { CoronaryTree } from '../coronaryCore'
import type { LesionSpec } from '../lesionSpec'
import { caseAorta, caseTree, responsibleLesion, type CathCaseDoc } from '../quiz/caseDoc'
import { vesselSpheres } from '../spike/coronaryLayer'
import { createHeartShape } from '../spike/heartShape'
import { aortaRootSpheres } from '../spike/testAorta'
import { treeFromCore } from '../spike/testTree'
import {
  buildVesselGeometry,
  lesionPoint,
  segmentLabelPoints,
  treeBounds,
  type TreePoint
} from './vesselTubes'

/** 病変の印(見る向きに向ける輪と、その上の文字) */
export interface LesionMarker {
  point: TreePoint
  halo: Mesh
  /** 輪の外側の半径(mm。文字を輪の上に置く) */
  radius: number
  /** 「#7 90%」 */
  text: string
  /** 選んでいる病変(黄色。近づけるとこの病変へ寄る) */
  selected: boolean
}

/** 印を付ける病変と、選んでいる病変(list の番号。無ければ null) */
export interface LesionMarking {
  list: readonly LesionSpec[]
  selected: number | null
}

export interface ReviewMeshes {
  vessels: Mesh<BufferGeometry, MeshStandardMaterial>
  /** 主要な血管だけの管(「主要血管のみ」のとき vessels の代わりに出す) */
  mainVessels: Mesh
  heart: Mesh<BufferGeometry, MeshStandardMaterial>
  aorta: Mesh<BufferGeometry, MeshStandardMaterial>
  /** 病変の印(区域が木に無い病変は省く) */
  lesions: LesionMarker[]
  marks: { label: string; position: Vector3 }[]
  bounds: { center: Vector3; radius: number }
  /** 管にした木(押した位置から血管を選ぶ) */
  tree: CoronaryTree
}

const SELECTED_COLOR = 0xfde047
const OTHER_COLOR = 0xe2e8f0

/** 病変の印の輪。中の狭窄を隠さず、奥にあっても見える(coronaryModel3d が毎回カメラに向ける) */
function _halo(lesion: TreePoint, selected: boolean): { mesh: Mesh; radius: number } {
  const r = Math.max(5, lesion.radius * 3 + 3)
  const mesh = new Mesh(
    new RingGeometry(r, r * 1.22, 48),
    new MeshBasicMaterial({
      color: selected ? SELECTED_COLOR : OTHER_COLOR,
      transparent: true,
      opacity: selected ? 0.9 : 0.65,
      depthTest: false,
      depthWrite: false,
      side: DoubleSide
    })
  )
  mesh.position.copy(lesion.position)
  mesh.renderOrder = selected ? 4 : 3
  return { mesh, radius: r * 1.22 }
}

/** 上行大動脈の基部(弁輪から上行大動脈の始まりまで)の管 */
function _aortaRootGeometry(spec: AortaSpec): BufferGeometry {
  const length = Math.hypot(...spec.axis)
  const axis = new Vector3(...spec.axis).divideScalar(length)
  const annulus = new Vector3(...spec.annulus)
  const stj = annulus.clone().addScaledVector(axis, spec.sinus_height_mm)
  const curve = new CatmullRomCurve3([
    annulus,
    stj,
    new Vector3(...spec.centerline[0]!),
    new Vector3(...spec.centerline[1]!)
  ])
  return new TubeGeometry(curve, 32, spec.stj_radius_mm, 24, false)
}

/** 中が透けて見える面(奥の冠動脈を隠さない) */
function _glass(color: number, opacity: number): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    roughness: 0.72,
    transparent: true,
    opacity,
    depthWrite: false
  })
}

/** 病変の印(輪)。選んだ病変だけを替えるときは、木を作り直さずにこれだけ作る */
export function buildLesionMarkers(coronary: CoronaryTree, marking: LesionMarking): LesionMarker[] {
  const lesions: LesionMarker[] = []
  marking.list.forEach((spec, n) => {
    const point = lesionPoint(coronary, spec)
    if (!point) return
    const selected = n === marking.selected
    const { mesh, radius } = _halo(point, selected)
    lesions.push({
      point,
      halo: mesh,
      radius,
      text: `#${spec.segment} ${spec.severity_pct}%`,
      selected
    })
  })
  return lesions
}

/** 心尖から心基部へ明るくする。心臓の向きが変わっても色の位置は変わらない。 */
function _shadeApex(geometry: BufferGeometry, frame: CoronaryTree['heart']['frame']): void {
  const apex = new Vector3(...frame.apex)
  const axis = new Vector3(...frame.base).sub(apex)
  const position = geometry.getAttribute('position')
  const colors = new BufferAttribute(new Float32Array(position.count * 3), 3)
  const point = new Vector3()
  for (let i = 0; i < position.count; i++) {
    const h = point.fromBufferAttribute(position, i).sub(apex).dot(axis) / axis.lengthSq()
    const light = 0.5 + 0.65 * Math.min(1, Math.max(0, h))
    colors.setXYZ(i, light, light, light)
  }
  geometry.setAttribute('color', colors)
}

/** marking を省くと、症例の責任病変だけに印を付ける(結果の画面) */
export function buildReviewMeshes(
  doc: CathCaseDoc,
  marking: LesionMarking = { list: [responsibleLesion(doc)!], selected: 0 }
): ReviewMeshes {
  const aortaSpec = posedAorta(caseAorta(doc), doc.anatomy.heart)
  const model = new AortaModel(aortaSpec)
  const coronary = model.coronaryTree(caseTree(doc))
  model.dispose()
  const contain = [...vesselSpheres(treeFromCore(coronary)), ...aortaRootSpheres(aortaSpec)]
  const heartGeometry = createHeartShape(
    coronary.heart.frame,
    coronary.heart.girthMm,
    contain
  ).buildGeometry().geometry
  heartGeometry.computeVertexNormals()
  _shadeApex(heartGeometry, coronary.heart.frame)

  const vessels = new Mesh(
    buildVesselGeometry(coronary),
    new MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      roughness: 0.35,
      metalness: 0.05
    })
  )
  const mainVessels = new Mesh(buildVesselGeometry(coronary, true), vessels.material)
  // 心膜を描いた上に、奥行きで濃さを変えた血管を重ねる。病変の輪はその上。
  mainVessels.renderOrder = vessels.renderOrder = 2
  mainVessels.visible = false
  const heart = new Mesh(heartGeometry, _glass(0x793f50, 0.5))
  heart.material.vertexColors = true
  const aorta = new Mesh(_aortaRootGeometry(aortaSpec), _glass(0xbc8582, 0.4))
  heart.renderOrder = 1
  aorta.renderOrder = 1

  return {
    vessels,
    mainVessels,
    heart,
    aorta,
    lesions: buildLesionMarkers(coronary, marking),
    marks: segmentLabelPoints(coronary),
    bounds: treeBounds(coronary),
    tree: coronary
  }
}
