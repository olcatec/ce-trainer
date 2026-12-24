/**
 * 心カテの透視場面。心臓・冠動脈・大動脈の基部は同じ HeartMotion で動かす。
 * 通常はカテーテル側だけ、両側同時造影では左右の注入を独立に描く。
 */
import { AortaModel, type AortaSpec } from '@/sim/cath/aortaCore'
import { Vector3 } from 'three'
import { addThorax } from '../anatomy/thorax'
import { DEFAULT_TREE } from '../coronaryCore'
import { posedAorta, samePose } from '../heartPose'
import { loadCathCore, type Rhythm } from '../core'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import { CINE_PARAMS } from '@/sim/cath/xray/cineParams'
import { XrayRenderer } from '@/sim/shared/xray/XrayRenderer'
import { createEngagement } from './engagement'
import { createCoronaryLayer } from './coronaryLayer'
import type { OstialStates } from '@/sim/cath/spike/ostialBlend'
import {
  aortaRootSpheres,
  sameOstia,
  DEFAULT_CATHETER,
  defaultInjection,
  TEST_AORTA,
  withAcceptance
} from '@/sim/cath/spike/testAorta'
import { LOOP_SECONDS, type ContrastSources } from '@/sim/cath/spike/testTree'
import type { SpikeScene } from '@/sim/cath/spike/sceneTypes'
import { planApexPan, tableOffset, type TableTransition } from '@/sim/cath/spike/tablePan'
import { contrastSource, createSecondInjection, type SecondInjection } from './dualInjection'

export type { SpikeScene } from '@/sim/cath/spike/sceneTypes'

/** 既定: 心拍 70・息止め(2026-12-12 オーナー決定)・RR のゆらぎ ±15 ms */
export const DEFAULT_RHYTHM: Rhythm = { heartRateBpm: 70, rrJitterMs: 15, breath: 'hold', seed: 1 }

export async function createSpikeScene(canvas: HTMLCanvasElement): Promise<SpikeScene> {
  const xray = new XrayRenderer(canvas, { ...CINE_PARAMS })
  const reference = xray.params.sourceToIso
  const [thorax] = await Promise.all([addThorax(xray.scene, reference), loadCathCore()])
  const background = thorax.triangles
  // 大動脈の基部は、心臓の姿勢を当てたもの(姿勢が変わると作り直す)
  let pose = DEFAULT_TREE.heart
  let aortaBase: AortaSpec = TEST_AORTA
  let aortaSpec = posedAorta(aortaBase, pose)
  let aorta = new AortaModel(aortaSpec)
  let ostia = { lca: aorta.ostium('lca'), rca: aorta.ostium('rca') }
  let aortaRoot = aortaRootSpheres(aortaSpec)

  let rhythm: Rhythm = DEFAULT_RHYTHM
  let coronary = createCoronaryLayer(xray.scene, aorta, aortaRoot, DEFAULT_TREE, reference, rhythm)
  thorax.rebuildLungs(coronary.heartVertices, aortaSpec, coronary.shadow.projection)
  let catheterSpec = DEFAULT_CATHETER
  let engaged = createEngagement(xray.scene, aorta, catheterSpec)
  let injectionSpec = defaultInjection(engaged.shape.vessel)
  /** 病変で受け入れられない分を減らした、いまの冠動脈への注入 */
  const effectiveInjection = () =>
    withAcceptance(injectionSpec, coronary.acceptance[engaged.shape.vessel === 'rca' ? 1 : 0])
  let { model: injection, source } = contrastSource(effectiveInjection(), rhythm)
  const refreshInjection = () => {
    injection.dispose()
    ;({ model: injection, source } = contrastSource(effectiveInjection(), rhythm))
  }
  // 両側同時の造影の、反対側のカテーテルと注入(無ければ null)
  let second: SecondInjection | null = null
  const framing = () => {
    const vessel = engaged.shape.vessel
    const sources: ContrastSources = { [vessel]: source }
    if (second) sources[second.vessel] = second.source
    const center = coronary.center(vessel === 'rca' ? 1 : 0)
    return { sources, center, pan: planApexPan(coronary, sources) }
  }
  let shot = framing()
  let time = 0
  const aim = (view: CarmAngles, transition?: TableTransition) => {
    xray.setView(view, shot.center)
    const offset = tableOffset(xray.camera, xray.params.collimator, shot.pan, time, transition)
    if (offset) xray.setView(view, offset.add(new Vector3(...shot.center)).toArray())
    coronary.shadow.prepare(xray.renderer, xray.camera)
  }
  const refreshSecond = (on: boolean) => {
    second?.dispose()
    second = on
      ? createSecondInjection(
          xray.scene,
          aorta,
          { ...catheterSpec, vessel: engaged.shape.vessel },
          rhythm,
          coronary.acceptance
        )
      : null
    shot = framing()
  }
  /** 時刻(秒)の位置と濃さを、層に入れる */
  const update = (seconds: number) => {
    const ms = seconds * 1000
    const vessel = engaged.shape.vessel
    time = seconds
    // 左右それぞれで、カテーテル・入口部・カスプに同じ注入の状態を使う。
    const state = injection.state((seconds % LOOP_SECONDS) * 1000)
    const states: OstialStates = { [vessel]: state }
    engaged.update(state, coronary.shiftAt(ostia[vessel].position, ms), seconds)
    if (second) {
      const shift = coronary.shiftAt(ostia[second.vessel].position, ms)
      states[second.vessel] = second.update(seconds, shift)
    }
    coronary.update(ms, seconds, vessel, shot.sources, states)
    const diaphragmMm = coronary.breathAt(ms)
    thorax.breathe(diaphragmMm)
    coronary.shadow.breathe(diaphragmMm)
  }
  return {
    xray,
    triangles: {
      vessels: coronary.triangles.vessels + engaged.segments * 12,
      heart: coronary.triangles.heart,
      background
    },
    loopSeconds: LOOP_SECONDS,
    renderAt(seconds, view, frame, seed = 1, transition) {
      update(seconds)
      aim(view, transition)
      xray.render(frame, seed)
    },
    renderView(view, frame, output, seed, transition) {
      aim(view, transition)
      xray.render(frame, seed, output)
    },
    calibrate(view) {
      // 造影前(時刻 0)の場面で測る
      update(0)
      aim(view)
      return xray.calibrateExposure()
    },
    setRhythm(next) {
      rhythm = { ...next }
      coronary.setRhythm(rhythm)
      refreshInjection()
      refreshSecond(second !== null)
    },
    setCatheter(spec) {
      // 先に作ってみる(かけられない組み合わせなら、いまの形を残したまま例外になる)
      const next = createEngagement(xray.scene, aorta, spec)
      const changedVessel = next.shape.vessel !== engaged.shape.vessel
      engaged.dispose()
      engaged = next
      catheterSpec = spec
      if (changedVessel) {
        injectionSpec = defaultInjection(next.shape.vessel)
        refreshInjection()
      }
      refreshSecond(second !== null)
    },
    setDual(on) {
      refreshSecond(on)
    },
    setInjection(spec) {
      injectionSpec = { ...spec }
      refreshInjection()
      shot = framing()
    },
    engagement() {
      return { vessel: engaged.shape.vessel, contactAngleDeg: engaged.shape.contactAngleDeg }
    },
    segmentMarks() {
      const v = new Vector3()
      // 造影している側の冠動脈の区域だけ(1〜4PD が右)
      const right = new Set(['1', '2', '3', '4AV', '4PD'])
      const wanted = (label: string) => right.has(label) === (engaged.shape.vessel === 'rca')
      return coronary
        .segmentMarks()
        .filter(mark => wanted(mark.label))
        .map(({ label, position }) => {
          v.set(position[0]!, position[1]!, position[2]).project(xray.camera)
          // 表示の段で左右を反転している(post.glsl.ts)
          return { label, x: (1 - v.x) / 2, y: (1 - v.y) / 2 }
        })
    },
    setLungMarkings(on) {
      thorax.setLungMarkings(on)
    },
    wallSegments: () => coronary.wallSegments,
    setAnatomy(spec, base = TEST_AORTA) {
      if (!samePose(spec.heart, pose) || !sameOstia(base, aortaBase)) {
        // 心臓の姿勢か入口部が変わると、大動脈の基部・入口部・かかったカテーテルも作り直す
        pose = { ...spec.heart }
        aortaBase = base
        aortaSpec = posedAorta(base, pose)
        aorta.dispose()
        aorta = new AortaModel(aortaSpec)
        ostia = { lca: aorta.ostium('lca'), rca: aorta.ostium('rca') }
        aortaRoot = aortaRootSpheres(aortaSpec)
        engaged.dispose()
        engaged = createEngagement(xray.scene, aorta, catheterSpec)
      }
      coronary.dispose()
      coronary = createCoronaryLayer(xray.scene, aorta, aortaRoot, spec, reference, rhythm)
      thorax.rebuildLungs(coronary.heartVertices, aortaSpec, coronary.shadow.projection)
      // 病変で、注入を受け入れられる割合が変わる
      refreshInjection()
      refreshSecond(second !== null)
    }
  }
}
