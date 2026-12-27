/**
 * 胸部の背景: BodyParts3D の骨(胸椎・肋骨・胸骨・鎖骨・肩甲骨)と気管、胸郭に合わせた体幹(軟部)、
 * 胸腔の表から作る肺(空気)。肺は縦隔の構造(mediastinum.ts)を抜き、心臓の影に合わせて作り直す(lungs.ts)。
 * 肺紋理: BodyParts3D の肺の中の血管(肺動脈・肺静脈)と、その先に伸ばした細い枝(lungTree.ts)を、肺の空気を軟部に戻す重みで足す。
 * 肺紋理は切り替えられる(setLungMarkings。切っている間は細い枝を伸ばさない)。
 * 出典の表示: BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International
 */
import { SphereGeometry, type Scene } from 'three'
import airwayUrl from '@/sim/shared/xray/assets/airway.glb?url'
import cavityData from '@/sim/shared/xray/assets/cavity.json'
import lungVesselsUrl from '@/sim/shared/xray/assets/lung-vessels.glb?url'
import vesselInfo from '@/sim/shared/xray/assets/lung-vessels.json'
import ribsUrl from '@/sim/shared/xray/assets/ribs.glb?url'
import shoulderUrl from '@/sim/shared/xray/assets/shoulder.glb?url'
import spineUrl from '@/sim/shared/xray/assets/spine.glb?url'
import spineInfo from '@/sim/shared/xray/assets/spine.json'
import { createThicknessMesh } from '@/sim/shared/xray/backgroundLayer'
import { createLungShadow } from '@/sim/cath/spike/heartShadow'
import { addBone, loadBoneAsset } from '@/sim/shared/xray/boneLayer'
import { ribMotion } from '@/sim/cath/anatomy/ribMotion'
import type { AortaSpec } from '../aortaCore'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'
import { fitDiaphragm, type DiaphragmFit } from './diaphragm'
import { breathWeights, moveTargets, surfaceTarget, type BreathTarget } from './lungBreath'
import { buildLungGeometry, heartColumns, lungLayers, type Cavity } from './lungs'
import { growLungTree, insideLung, type Inside } from './lungTree'
import { mediastinumBalls } from './mediastinum'
import type { Ball } from './tubes'

/** 肺の空気の割合の基準。心陰影と重なる部分の実効厚は投影時に求める */
export const AIR_FRACTION = 0.82
/** 胸郭の外の、胸壁の軟部の厚み(mm): 横・前後・上下 */
const _BODY_WALL_MM = [18, 25, 0]

const _cavity = cavityData as unknown as Cavity & { ribBounds: [number, number][] }
/** 胸腔の表の範囲 [最小, 最大](肺紋理の誘いの点をばらまく所) */
const _box = [
  [_cavity.x0, _cavity.y0, Math.min(..._cavity.bottom)],
  [
    _cavity.x0 + (_cavity.nx - 1) * _cavity.stepMm,
    _cavity.y0 + (_cavity.ny - 1) * _cavity.stepMm,
    Math.max(..._cavity.top)
  ]
] as const

export interface Thorax {
  triangles: number
  /** 心臓の影の頂点(拡張末期)と大動脈の形から、肺を作り直す */
  rebuildLungs(heartVertices: Float32Array, aorta: AortaSpec, projection: Scene): void
  /** 肺紋理を入れるか(既定は入れる) */
  setLungMarkings(on: boolean): void
  /** 横隔膜の下がり(mm。尾側が正)に合わせて、胸郭・肺・肺の血管を動かす */
  breathe(diaphragmMm: number): void
}

export async function addThorax(scene: Scene, reference: number): Promise<Thorax> {
  const [spine, ribs, shoulder, airway, vessels] = await Promise.all(
    [spineUrl, ribsUrl, shoulderUrl, airwayUrl, lungVesselsUrl].map(loadBoneAsset)
  )
  // シネで目立つ皮質の縁を抑える。胸骨・鎖骨・肩甲骨は一つの素材。
  const triangles =
    addBone(scene, spine!, reference, spineInfo.bone.cancellous, 0.8) +
    addBone(scene, ribs!, reference, 0.26, 0.54) +
    addBone(scene, shoulder!, reference, 0.26, 0.4)
  const moveRibs = ribMotion(ribs!, shoulder!, _cavity.midlineX)
  // 気管の空気
  scene.add(createThicknessMesh(airway!.outer, 'soft', reference, -1))
  // 肺紋理: 血管のある所は空気ではなく軟部(血液)
  const vesselMesh = createThicknessMesh(vessels!.outer, 'soft', reference, AIR_FRACTION * 0.68)
  const vesselPositions = vessels!.outer.getAttribute('position')
  const vesselBase = new Float32Array(vesselPositions.array)
  const vesselTriangles = vessels!.outer.index!.count / 3
  // 体幹(軟部): 胸郭の外まわりに合わせた楕円体
  const torso = createThicknessMesh(new SphereGeometry(1, 64, 40), 'soft', reference)
  const bounds = _cavity.ribBounds
  torso.scale.set(
    (bounds[0]![1] - bounds[0]![0]) / 2 + _BODY_WALL_MM[0]!,
    (bounds[1]![1] - bounds[1]![0]) / 2 + _BODY_WALL_MM[1]!,
    280
  )
  torso.position.set(
    (bounds[0]![0] + bounds[0]![1]) / 2,
    (bounds[1]![0] + bounds[1]![1]) / 2,
    (bounds[2]![0] + bounds[2]![1]) / 2
  )
  torso.updateMatrixWorld()
  scene.add(torso)
  let lungs: ReturnType<typeof createLungShadow> | null = null
  let twigs: VesselLayer | null = null
  let balls: { aorta: AortaSpec; list: Ball[] } | null = null
  let markings = true
  /** 呼吸で動かすもの(肺・肺の中の血管・細い枝)。肺を作り直すたびに重みを求め直す */
  let moving: BreathTarget[] = []
  let diaphragm = 0
  /** いまの肺の中(細い枝を伸ばす所)。切っている間に作り直しても、入れたときに伸ばせるように残す */
  let inside: Inside | null = null
  const removeTwigs = () => {
    moving = moving.filter(m => m.stride === 3)
    if (!twigs) return
    twigs.mesh.removeFromParent()
    twigs.dispose()
    twigs = null
  }
  // 肺紋理の細い枝(心臓に合わせて伸ばし直す)
  const growTwigs = () => {
    removeTwigs()
    if (!markings || !inside || !lungs?.parent) return
    const tree = growLungTree(inside, _box, vesselInfo.tips, vesselBase, AIR_FRACTION * 1.84)
    const layer = new VesselLayer(tree.branches, 'soft')
    twigs = layer
    layer.update(tree.points)
    lungs.parent.add(layer.mesh)
    if (fit) {
      const out = new Float32Array(tree.points)
      moving.push({
        base: tree.points,
        weights: breathWeights(_cavity, fit, tree.points, POINT_STRIDE),
        stride: POINT_STRIDE,
        out,
        apply: () => layer.update(out)
      })
    }
  }
  let fit: DiaphragmFit | null = null
  const move = () => moveTargets(moving, diaphragm)
  return {
    triangles: triangles * 2 + 600 + vesselTriangles + 64 * 40 * 2,
    rebuildLungs(heartVertices, aorta, projection) {
      if (lungs) {
        lungs.removeFromParent()
        lungs.geometry.dispose()
        lungs.material.dispose()
      }
      if (balls?.aorta !== aorta) {
        const airwayPoints = airway!.outer.getAttribute('position').array
        const spinePoints = spine!.outer.getAttribute('position').array
        balls = {
          aorta,
          list: mediastinumBalls(aorta, airwayPoints, spinePoints, _cavity.midlineX)
        }
      }
      const heart = heartColumns(_cavity, heartVertices)
      fit = fitDiaphragm(_cavity, heartVertices)
      const layers = lungLayers(_cavity, heart, balls.list, fit.bottom)
      const geometry = buildLungGeometry(_cavity, layers)
      lungs = createLungShadow(geometry, reference)
      // 心膜・肺と同じ投影で肺血管の重なりを求める。B は肺紋理専用。
      projection.add(lungs, vesselMesh)
      const lungBase = new Float32Array(geometry.getAttribute('position').array)
      moving = [
        surfaceTarget(geometry, lungBase, breathWeights(_cavity, fit, lungBase, 3)),
        surfaceTarget(vessels!.outer, vesselBase, breathWeights(_cavity, fit, vesselBase, 3))
      ]
      inside = insideLung(_cavity, layers, heart)
      growTwigs()
      move()
    },
    breathe(diaphragmMm) {
      moveRibs(diaphragmMm)
      // 動きが 0.2 mm 未満なら書き直さない(画面で 1 画素に満たない。2026-12-17 に全症例が安静の呼吸になり、
      // 0.05 mm ではほぼ毎コマ肺を CPU で動かし直していた)
      if (Math.abs(diaphragmMm - diaphragm) < 0.2) return
      diaphragm = diaphragmMm
      move()
    },
    setLungMarkings(on) {
      if (on === markings) return
      markings = on
      vesselMesh.visible = on
      growTwigs()
      // 吸気の途中で入れ直しても肺の血管と末梢枝を同じ位置に戻す。
      if (on) move()
    }
  }
}
