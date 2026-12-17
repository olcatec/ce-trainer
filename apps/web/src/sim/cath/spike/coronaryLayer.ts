/**
 * 冠動脈の木と、木に合わせた心臓の影の層。木の指定(優位の型・種など)を変えたら、作り直す。
 * 拍動は、心臓の影の頂点と冠動脈・冠静脈の点に、コアの同じ式(HeartMotion)を当てる
 */
import type { BufferAttribute, Scene } from 'three'
import type { AortaModel, VesselName } from '../aortaCore'
import { SEGMENT_LABELS, type TreeSpec } from '../coronaryCore'
import { HeartMotion, type HeartFrame, type Rhythm } from '../core'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'
import { createHeartShadow } from '@/sim/cath/spike/heartShadow'
import { createHeartShape } from '@/sim/cath/spike/heartShape'
import type { Sphere } from './pericardium'
import { AIR_FRACTION } from '../anatomy/thorax'
import {
  fillContrastFrom,
  INLET_STEP_MS,
  LOOP_SECONDS,
  treeFromCore,
  type ContrastSources,
  type TestTree
} from './testTree'
import { createLesionLayer } from './lesionLayer'
import { createBlushLayer, tissueCurve } from './blushLayer'
import { createVeinLayer, venousCurve } from './veinLayer'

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
  update(ms: number, seconds: number, vessel: VesselName, sources: ContrastSources): void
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

/** 区域(SEGMENT_LABELS の番号)ごとに、最初に見つかる枝の、その区域のひと続きの点の番号 */
export function segmentRuns(tree: Pick<TestTree, 'branches' | 'segments'>): Map<number, number[]> {
  const found = new Map<number, number[]>()
  for (const branch of tree.branches) {
    for (let i = branch.first; i < branch.first + branch.count; i++) {
      const code = tree.segments[i]!
      if (!code) continue
      const list = found.get(code)
      // 区域の点は、最初に見つかった枝のものだけを使う
      if (!list) found.set(code, [i])
      else if (list[list.length - 1] === i - 1) list.push(i)
    }
  }
  return found
}

/** 区域ごとに、最初に見つかる枝の中ほどの点の番号 */
function _segmentMiddles(tree: TestTree): { label: string; index: number }[] {
  return [...segmentRuns(tree)].map(([code, list]) => ({
    label: SEGMENT_LABELS[code]!,
    index: list[Math.floor(list.length / 2)]!
  }))
}

/** 木の点を、心膜の中に入れる球にする */
export function vesselSpheres(tree: TestTree): Sphere[] {
  const spheres: Sphere[] = []
  for (let i = 0; i < tree.points; i++) {
    const at = i * POINT_STRIDE
    spheres.push({ center: [...tree.base.subarray(at, at + 3)], radius: tree.base[at + 3]! })
  }
  return spheres
}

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
  const tree = treeFromCore(coronary)
  const frame = coronary.heart.frame
  const contain = [...vesselSpheres(tree), ...aortaRoot]
  const heart = createHeartShape(frame, coronary.heart.girthMm, contain).buildGeometry()
  const shadow = createHeartShadow(heart.geometry, heart.base, frame, reference, AIR_FRACTION)
  const vessels = new VesselLayer(tree.branches, 'iodine')
  scene.add(shadow.mesh, vessels.mesh)
  const veins = createVeinLayer(scene, coronary.veins)
  const blush = createBlushLayer(scene, tree)
  const lesions = createLesionLayer(scene, tree)
  // 入口の濃さから作る、静脈の入口と心筋の中の濃さ(入口が変わったら作り直す)
  let venous: { inlet: Float32Array; curve: Float32Array; tissue: Float32Array } = {
    inlet: new Float32Array(0),
    curve: new Float32Array(0),
    tissue: new Float32Array(0)
  }
  const heartPositions = heart.geometry.getAttribute('position') as BufferAttribute
  const points = new Float32Array(tree.base.length)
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
      vessels:
        (vessels.segments + lesions.segments + coronary.veins.points.length / POINT_STRIDE) * 12,
      heart: heart.geometry.index!.count / 3
    },
    update(ms, seconds, vessel, sources) {
      motion.displace(heart.base, 3, ms, heartPositions.array as Float32Array)
      heartPositions.needsUpdate = true
      motion.displace(tree.base, POINT_STRIDE, ms, points)
      fillContrastFrom(tree, sources, seconds, points)
      vessels.update(points)
      lastMs = ms
      lesions.update(moveFeatures, points, sources, seconds)
      const { inlet, flowTime } = sources[vessel]!
      if (venous.inlet !== inlet)
        venous = {
          inlet,
          curve: venousCurve(inlet, INLET_STEP_MS),
          tissue: tissueCurve(inlet, INLET_STEP_MS)
        }
      veins.update(motion, ms, seconds % LOOP_SECONDS, vessel, venous.curve, INLET_STEP_MS)
      blush.update(points, vessel, venous.tissue, flowTime, seconds)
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
      const sum = [0, 0, 0]
      let count = 0
      for (let i = 0; i < tree.points; i++) {
        if (tree.side[i] !== side) continue
        for (let k = 0; k < 3; k++) sum[k]! += tree.base[i * POINT_STRIDE + k]!
        count++
      }
      return sum.map(v => v / Math.max(1, count)) as [number, number, number]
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
      vessels.dispose()
      heart.geometry.dispose()
      shadow.dispose()
    }
  }
}
