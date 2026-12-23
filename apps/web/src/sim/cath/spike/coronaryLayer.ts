/**
 * 冠動脈の木と、木に合わせた心臓の影の層。木の指定(優位の型・種など)を変えたら、作り直す。
 * 拍動は、心臓の影の頂点と冠動脈・冠静脈の点に、コアの同じ式(HeartMotion)を当てる
 */
import type { BufferAttribute, Scene } from 'three'
import type { AortaModel, VesselName } from '../aortaCore'
import { SEGMENT_LABELS, type TreeSpec } from '../coronaryCore'
import { HeartMotion, type HeartFrame, type Rhythm } from '../core'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'
import { branchOverlaps } from '@/sim/cath/xray/branchOverlap'
import { prepareArteries } from '@/sim/cath/spike/cineArteries'
import { cineContrast } from '@/sim/cath/spike/arterialContrast'
import { arterialProjection } from '@/sim/cath/spike/arterialProjection'
import { createOstialBlend, type OstialStates } from '@/sim/cath/spike/ostialBlend'
import { createHeartShadow } from '@/sim/cath/spike/heartShadow'
import type { Sphere } from './pericardium'
import { AIR_FRACTION } from '../anatomy/thorax'
import {
  fillContrastFrom,
  coronaryCenter,
  segmentRuns,
  INLET_STEP_MS,
  type ContrastSources,
  type TestTree
} from './testTree'
import { createLesionLayer } from './lesionLayer'
import { createBlushLayer, tissueCurve } from './blushLayer'
import { createVeinLayer } from '@/sim/cath/spike/veinLayer'

export interface CoronaryLayer {
  tree: TestTree
  shadow: ReturnType<typeof createHeartShadow>
  frame: HeartFrame
  /** 心臓の影の頂点(拡張末期)。肺を心臓に合わせて作るのに使う */
  heartVertices: Float32Array
  triangles: { vessels: number; heart: number }
  /**
   * 時刻 ms の位置と、造影している冠動脈ごとの入口の濃さ・流れで進む時間 sources から造影剤を入れる。
   * vessel はカテーテルをかけた側(静脈相と心筋の染まりは、この側から)
   */
  update(
    ms: number,
    seconds: number,
    vessel: VesselName,
    sources: ContrastSources,
    states: OstialStates
  ): void
  /** 時刻 ms の、点 position の拍動と呼吸による動き(mm) */
  shiftAt(position: readonly number[], ms: number): number[]
  /** 時刻 ms の横隔膜の下がり(mm。尾側が正) */
  breathAt(ms: number): number
  setRhythm(rhythm: Rhythm): void
  /** 冠動脈(0: 左・1: 右)の点の中心(拡張末期)。寝台の位置にあたる、視野の中ほどに置く点 */
  center(side: number): [number, number, number]
  /** 左室の AHA 17 区域ごとの収縮の倍率(正常 1) */
  wallSegments: number[]
  /** 冠動脈(0: 左・1: 右)ごとの、注入を受け入れられる割合(病変が無ければ 1。CoronaryTree.acceptance) */
  acceptance: readonly [number, number]
  /** AHA の区域ごとの、いまの位置(区域の中ほど。番号を重ねて確かめるため) */
  segmentMarks(): { label: string; position: number[] }[]
  dispose(): void
}

/** 区域ごとに、最初に見つかる枝の中ほどの点の番号 */
function _segmentMiddles(tree: TestTree): { label: string; index: number }[] {
  return [...segmentRuns(tree)].map(([code, list]) => ({
    label: SEGMENT_LABELS[code]!,
    index: list[Math.floor(list.length / 2)]!
  }))
}

export { vesselSpheres } from '@/sim/cath/spike/cineArteries'

/** aortaRoot は、心膜の中に入れる大動脈の基部(aortaRootSpheres) */
export function createCoronaryLayer(
  scene: Scene,
  aorta: AortaModel,
  aortaRoot: readonly Sphere[],
  spec: TreeSpec,
  reference: number,
  rhythm: Rhythm
): CoronaryLayer {
  const coronary = aorta.coronaryTree(spec)
  const { tree, shape, cine: arteries } = prepareArteries(coronary, spec, aortaRoot)
  const cine = cineContrast(arteries, coronary.branchOrigins, spec.lesions)
  const { lumen, gain } = arterialProjection(cine, coronary.branchOrigins)
  const frame = coronary.heart.frame
  const heart = shape.buildGeometry()
  const shadow = createHeartShadow(heart.geometry, heart.base, frame, reference, AIR_FRACTION)
  const overlaps = branchOverlaps(arteries, coronary.branchOrigins)
  const vessels = new VesselLayer(cine.branches, 'iodine', 'coronary', overlaps)
  const ostia = createOstialBlend(scene, aorta, coronary)
  scene.add(shadow.mesh, vessels.mesh)
  const veins = createVeinLayer(scene, coronary.veins)
  const blush = createBlushLayer(scene, tree, cine)
  const lesions = createLesionLayer(scene, tree, gain)
  let perfusion: { inlet: Float32Array; tissue: Float32Array } | undefined
  const heartPositions = heart.geometry.getAttribute('position') as BufferAttribute
  const points = new Float32Array(cine.base.length)
  const main = points.subarray(0, tree.base.length)
  let motion = new HeartMotion(frame, rhythm)
  motion.setWall(coronary.wall.map)
  let lastMs = 0
  const moveFeatures = (base: Float32Array, out: Float32Array) =>
    motion.displace(base, POINT_STRIDE, lastMs, out)
  const middles = _segmentMiddles(tree)
  const from = new Float32Array(3)
  const to = new Float32Array(3)
  return {
    tree,
    shadow,
    frame,
    heartVertices: heart.base,
    wallSegments: coronary.wall.segments,
    acceptance: coronary.acceptance,
    triangles: {
      vessels: (vessels.segments + ostia.segments + lesions.segments + veins.segments) * 12,
      heart: heart.geometry.index!.count / 3
    },
    update(ms, seconds, vessel, sources, states) {
      motion.displace(heart.base, 3, ms, heartPositions.array as Float32Array)
      heartPositions.needsUpdate = true
      motion.displace(cine.base, POINT_STRIDE, ms, points)
      fillContrastFrom(lumen, sources, seconds, points)
      lastMs = ms
      lesions.update(moveFeatures, main, sources, seconds)
      const { inlet, flowTime } = sources[vessel]!
      if (perfusion?.inlet !== inlet)
        perfusion = { inlet, tissue: tissueCurve(inlet, INLET_STEP_MS) }
      veins.update(motion, ms, seconds, sources)
      blush.update(main, vessel, perfusion.tissue, flowTime, seconds)
      ostia.update(points, states)
      vessels.update(points)
    },
    shiftAt(position, ms) {
      from.set(position.slice(0, 3))
      motion.displace(from, 3, ms, to)
      return [0, 1, 2].map(k => to[k]! - from[k]!)
    },
    breathAt(ms) {
      return motion.phases(ms)[4]!
    },
    setRhythm(next) {
      motion.dispose()
      motion = new HeartMotion(frame, next)
      motion.setWall(coronary.wall.map)
    },
    center(side) {
      return coronaryCenter(tree, side)
    },
    segmentMarks() {
      return middles.map(({ label, index }) => ({
        label,
        position: [...points.subarray(index * POINT_STRIDE, index * POINT_STRIDE + 3)]
      }))
    },
    dispose() {
      scene.remove(shadow.mesh, vessels.mesh)
      veins.dispose()
      blush.dispose()
      lesions.dispose()
      motion.dispose()
      ostia.dispose()
      vessels.dispose()
      heart.geometry.dispose()
      shadow.dispose()
    }
  }
}
