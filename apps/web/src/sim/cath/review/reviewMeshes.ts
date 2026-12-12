/**
 * 結果の画面の 3D の部品: 症例の冠動脈の木の管・半透明の心臓と大動脈の基部・責任病変の印(黄色の輪)。
 * 形は拡張末期で止めたもの(拍動・造影剤は入れない)。コア(loadCathCore)を読み込んでから作る
 */
import {
  CatmullRomCurve3,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Material
} from 'three'
import { AortaModel, type AortaSpec } from '../aortaCore'
import { posedAorta } from '../heartPose'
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

export interface ReviewMeshes {
  vessels: Mesh
  /** 主要な血管だけの管(「主要血管のみ」のとき vessels の代わりに出す) */
  mainVessels: Mesh
  heart: Mesh
  aorta: Mesh
  /** 責任病変の印(黄色の輪。区域が木に無ければ null) */
  halo: Mesh | null
  lesion: TreePoint | null
  /** 輪の外側の半径(mm。文字を輪の上に置く) */
  haloRadius: number
  /** 責任病変の文字(「#7 90%」) */
  lesionText: string
  marks: { label: string; position: Vector3 }[]
  bounds: { center: Vector3; radius: number }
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
function _glass(color: number, opacity: number): Material {
  return new MeshStandardMaterial({
    color,
    roughness: 0.6,
    transparent: true,
    opacity,
    depthWrite: false
  })
}

export function buildReviewMeshes(doc: CathCaseDoc): ReviewMeshes {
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

  const vessels = new Mesh(
    buildVesselGeometry(coronary),
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.05 })
  )
  const mainVessels = new Mesh(buildVesselGeometry(coronary, true), vessels.material)
  mainVessels.visible = false
  const heart = new Mesh(heartGeometry, _glass(0xe8a0a0, 0.2))
  const aorta = new Mesh(_aortaRootGeometry(aortaSpec), _glass(0xd9b8b8, 0.16))
  heart.renderOrder = 1
  aorta.renderOrder = 1

  const spec = responsibleLesion(doc)!
  const lesion = lesionPoint(coronary, spec)
  let halo: Mesh | null = null
  let haloRadius = 0
  if (lesion) {
    // 見る向きに向ける輪(coronaryModel3d が毎回カメラに向ける)。中の狭窄を隠さず、奥にあっても見える
    const r = Math.max(5, lesion.radius * 3 + 3)
    haloRadius = r * 1.22
    halo = new Mesh(
      new RingGeometry(r, r * 1.22, 48),
      new MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide
      })
    )
    halo.position.copy(lesion.position)
    halo.renderOrder = 3
  }
  return {
    vessels,
    mainVessels,
    heart,
    aorta,
    halo,
    lesion,
    haloRadius,
    lesionText: `#${spec.segment} ${spec.severity_pct}%`,
    marks: segmentLabelPoints(coronary),
    bounds: treeBounds(coronary)
  }
}
