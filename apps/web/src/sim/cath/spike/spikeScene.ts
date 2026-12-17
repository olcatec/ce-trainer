/**
 * 測定用の仮の場面(心臓の影・冠動脈・大動脈にかかったカテーテル・背景)を組み立てて、時刻ごとに描く。
 * 測定(runSpike.ts)・調整の画面・見本の動画の書き出しが同じものを使う。
 * 拍動は、心臓の影の頂点・冠動脈の点・大動脈の基部(入口部)に、コアの同じ式(HeartMotion)を当てる。
 * 造影されるのは、カテーテルをかけた側の冠動脈だけ(左右が同時に造影されることは、基本ない)
 */
import {
  AortaModel,
  type AortaSpec,
  type CatheterSpec,
  type RefluxSpec,
  type VesselName
} from '../aortaCore'
import { Vector3, type WebGLRenderTarget } from 'three'
import { addThorax } from '../anatomy/thorax'
import { DEFAULT_TREE, type TreeSpec } from '../coronaryCore'
import { posedAorta, samePose } from '../heartPose'
import { loadCathCore, type Rhythm } from '../core'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import { CINE_PARAMS } from '@/sim/cath/xray/cineParams'
import { XrayRenderer } from '@/sim/shared/xray/XrayRenderer'
import { createEngagement } from './engagement'
import { createCoronaryLayer } from './coronaryLayer'
import {
  aortaRootSpheres,
  DEFAULT_CATHETER,
  defaultInjection,
  TEST_AORTA,
  withAcceptance
} from './testAorta'
import { LOOP_SECONDS, type ContrastSources } from './testTree'
import { contrastSource, createSecondInjection, type SecondInjection } from './dualInjection'

export interface SpikeScene {
  xray: XrayRenderer
  triangles: { vessels: number; heart: number; background: number }
  /** 1 回の造影の長さ(秒)。この長さで繰り返す */
  loopSeconds: number
  /** 時刻(秒)を角度 view で描く。frame はノイズの乱数に使うコマの番号 */
  renderAt(seconds: number, view: CarmAngles, frame: number, seed?: number): void
  /**
   * いまの時刻のまま(直前の renderAt と同じ場面)、別の角度 view で描く(心カテクイック判定の 2 方向。output を省くとキャンバスへ)。
   * 残像と明るさの基準は、呼ぶ前に xray.useChannel で替えておく。seed はノイズの乱数(2 方向で粒をそろえない)
   */
  renderView(view: CarmAngles, frame: number, output: WebGLRenderTarget | null, seed: number): void
  /** 明るさの基準を、角度 view の造影前の画面に合わせる(自動露出にあたる)。測った透過の平均を返す */
  calibrate(view: CarmAngles): number
  /** 心拍・RR のゆらぎ・呼吸を替える */
  setRhythm(rhythm: Rhythm): void
  /** カテーテルを替える(かけられない組み合わせは例外)。注入は、その冠動脈の既定の値に戻る */
  setCatheter(spec: CatheterSpec): void
  /**
   * 注入と逆流の値を替える。冠動脈の流れは、病変で注入を受け入れられない分を減らして使う
   * (強い狭窄・近位の閉塞ほど、カスプへの逆流が増える)
   */
  setInjection(spec: RefluxSpec): void
  /** いまのカテーテルの、かかっている冠動脈と、腕と対側の壁の角度(度。JR には無い) */
  engagement(): { vessel: VesselName; contactAngleDeg: number | null }
  /**
   * 冠動脈の木を作り直す(優位の型・蛇行・ばらつき・種)。base は姿勢を当てる前の大動脈
   * (入口部の高さ・向きを症例のパターンで変えるとき。省くと TEST_AORTA)
   */
  setAnatomy(spec: TreeSpec, base?: AortaSpec): void
  /** 左室の AHA 17 区域ごとの収縮の倍率(正常 1。木を作り直すと変わる) */
  wallSegments(): number[]
  /** 反対側の冠動脈にも同時に造影するか(CTO の両側同時の造影) */
  setDual(on: boolean): void
  /** 肺紋理を入れるか(既定は入れる) */
  setLungMarkings(on: boolean): void
  /** 最後に描いたコマの、造影している冠動脈の AHA の区域の番号の位置(画面の左上を 0、右下を 1。表示の左右の反転も入れた値) */
  segmentMarks(): { label: string; x: number; y: number }[]
}

/** 既定: 心拍 70・息止め(2026-12-12 オーナー決定)・RR のゆらぎ ±15 ms */
export const DEFAULT_RHYTHM: Rhythm = { heartRateBpm: 70, rrJitterMs: 15, breath: 'hold', seed: 1 }

/** 入口部の高さ・向き・開きが同じか(症例のパターンで変える所) */
function _sameOstia(a: AortaSpec, b: AortaSpec): boolean {
  return (
    a.left_ostium_height_mm === b.left_ostium_height_mm &&
    a.right_ostium_height_mm === b.right_ostium_height_mm &&
    a.right_ostium_angle_deg === b.right_ostium_angle_deg &&
    a.ostia_separation_deg === b.ostia_separation_deg
  )
}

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
  thorax.rebuildLungs(coronary.heartVertices, aortaSpec)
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
  }

  /** 時刻(秒)の位置と濃さを、層に入れる */
  const update = (seconds: number) => {
    const ms = seconds * 1000
    const vessel = engaged.shape.vessel
    const sources: ContrastSources = { [vessel]: source }
    if (second) sources[second.vessel] = second.source
    // 心臓の影と冠動脈を、同じ式で動かす。肺と横隔膜は呼吸に合わせる
    coronary.update(ms, seconds, vessel, sources)
    thorax.breathe(coronary.breathAt(ms))
    // カテーテルの先とカスプは、入口部の動きについていく
    const shift = coronary.shiftAt(ostia[vessel].position, ms)
    engaged.update(injection.state((seconds % LOOP_SECONDS) * 1000), shift, seconds)
    second?.update(seconds, coronary.shiftAt(ostia[second.vessel].position, ms))
  }
  return {
    xray,
    triangles: {
      vessels: coronary.triangles.vessels + engaged.segments * 12,
      heart: coronary.triangles.heart,
      background
    },
    loopSeconds: LOOP_SECONDS,
    renderAt(seconds, view, frame, seed = 1) {
      update(seconds)
      xray.setView(view, coronary.center(engaged.shape.vessel === 'rca' ? 1 : 0))
      xray.render(frame, seed)
    },
    renderView(view, frame, output, seed) {
      xray.setView(view, coronary.center(engaged.shape.vessel === 'rca' ? 1 : 0))
      xray.render(frame, seed, output)
    },
    calibrate(view) {
      // 造影前(時刻 0)の場面で測る
      update(0)
      xray.setView(view, coronary.center(engaged.shape.vessel === 'rca' ? 1 : 0))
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
      if (!samePose(spec.heart, pose) || !_sameOstia(base, aortaBase)) {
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
      thorax.rebuildLungs(coronary.heartVertices, aortaSpec)
      // 病変で、注入を受け入れられる割合が変わる
      refreshInjection()
      refreshSecond(second !== null)
    }
  }
}
