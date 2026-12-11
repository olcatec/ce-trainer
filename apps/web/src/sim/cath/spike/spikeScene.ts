/**
 * 測定用の仮の場面(心臓の影・冠動脈・大動脈にかかったカテーテル・背景)を組み立てて、時刻ごとに描く。
 * 測定(runSpike.ts)・調整の画面・見本の動画の書き出しが同じものを使う。
 * 拍動は、心臓の影の頂点・冠動脈の点・大動脈の基部(入口部)に、コアの同じ式(HeartMotion)を当てる。
 * 造影されるのは、カテーテルをかけた側の冠動脈だけ(左右が同時に造影されることは、基本ない)
 */
import type { BufferAttribute } from 'three'
import {
  AortaModel,
  InjectionModel,
  type CatheterSpec,
  type RefluxSpec,
  type VesselName
} from '../aortaCore'
import { addBone, loadBoneAsset } from '../anatomy/boneLayer'
import spineUrl from '../assets/spine.glb?url'
import spineInfo from '../assets/spine.json'
import { HeartMotion, loadCathCore } from '../core'
import { createThicknessMesh } from '../xray/backgroundLayer'
import type { CarmAngles } from '../xray/carmCamera'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'
import { XrayRenderer } from '../xray/XrayRenderer'
import { createEngagement } from './engagement'
import { buildHeartGeometry, HEART_FRAME } from './heartShape'
import { DEFAULT_CATHETER, defaultInjection, TEST_AORTA } from './testAorta'
import { addTestBackground, AIR_FRACTION } from './testBackground'
import { buildTestTree, fillContrast, INLET_STEP_MS, LOOP_SECONDS } from './testTree'

export interface SpikeScene {
  xray: XrayRenderer
  triangles: { vessels: number; heart: number; background: number }
  /** 1 回の造影の長さ(秒)。この長さで繰り返す */
  loopSeconds: number
  /** 時刻(秒)を角度 view で描く。frame はノイズの乱数に使うコマの番号 */
  renderAt(seconds: number, view: CarmAngles, frame: number): void
  /** 明るさの基準を、角度 view の造影前の画面に合わせる(自動露出にあたる)。測った透過の平均を返す */
  calibrate(view: CarmAngles): number
  setHeartRate(bpm: number): void
  /** カテーテルを替える(かけられない組み合わせは例外)。注入は、その冠動脈の既定の値に戻る */
  setCatheter(spec: CatheterSpec): void
  /** 注入と逆流の値を替える */
  setInjection(spec: RefluxSpec): void
  /** いまのカテーテルの、かかっている冠動脈と、腕と対側の壁の角度(度。JR には無い) */
  engagement(): { vessel: VesselName; contactAngleDeg: number | null }
}

export async function createSpikeScene(canvas: HTMLCanvasElement): Promise<SpikeScene> {
  const xray = new XrayRenderer(canvas)
  const [spine] = await Promise.all([loadBoneAsset(spineUrl), loadCathCore()])
  const reference = xray.params.sourceToIso
  const aorta = new AortaModel(TEST_AORTA)
  const ostia = { lca: aorta.ostium('lca'), rca: aorta.ostium('rca') }
  const tree = buildTestTree(ostia)
  const vessels = new VesselLayer(tree.branches, 'iodine')
  const heart = buildHeartGeometry()
  const heartMesh = createThicknessMesh(heart.geometry, 'soft', reference, AIR_FRACTION)
  const background =
    addTestBackground(xray.scene, reference) +
    addBone(xray.scene, spine, reference, spineInfo.bone.cancellous)
  xray.scene.add(heartMesh, vessels.mesh)
  const heartPositions = heart.geometry.getAttribute('position') as BufferAttribute
  const points = new Float32Array(tree.base.length)

  let heartRate = 70
  let motion = new HeartMotion(HEART_FRAME, heartRate)
  let engaged = createEngagement(xray.scene, aorta, DEFAULT_CATHETER, reference)
  let injectionSpec = defaultInjection(engaged.shape.vessel)
  let injection = new InjectionModel(injectionSpec, heartRate)
  let inlet: Float32Array = new Float32Array(0)
  const refreshInjection = () => {
    injection.dispose()
    injection = new InjectionModel(injectionSpec, heartRate)
    inlet = injection.inletCurve(INLET_STEP_MS, Math.ceil((LOOP_SECONDS * 1000) / INLET_STEP_MS))
  }
  refreshInjection()
  const ostiumBase = new Float32Array(3)
  const ostiumNow = new Float32Array(3)

  /** 時刻(秒)の位置と濃さを、層に入れる */
  const update = (seconds: number) => {
    const ms = seconds * 1000
    const vessel = engaged.shape.vessel
    // 心臓の影と冠動脈を、同じ式で動かす
    motion.displace(heart.base, 3, ms, heartPositions.array as Float32Array)
    heartPositions.needsUpdate = true
    motion.displace(tree.base, POINT_STRIDE, ms, points)
    fillContrast(tree, vessel, inlet, seconds, points)
    vessels.update(points)
    // カテーテルの先とカスプは、入口部の動きについていく
    ostiumBase.set(ostia[vessel].position)
    motion.displace(ostiumBase, 3, ms, ostiumNow)
    const shift = [0, 1, 2].map(k => ostiumNow[k]! - ostiumBase[k]!)
    engaged.update(injection.state((seconds % LOOP_SECONDS) * 1000), shift)
  }
  return {
    xray,
    triangles: {
      vessels: (vessels.segments + engaged.segments) * 12,
      heart: heart.geometry.index!.count / 3,
      background
    },
    loopSeconds: LOOP_SECONDS,
    renderAt(seconds, view, frame) {
      update(seconds)
      xray.setView(view)
      xray.render(frame)
    },
    calibrate(view) {
      // 造影前(時刻 0)の場面で測る
      update(0)
      xray.setView(view)
      return xray.calibrateExposure()
    },
    setHeartRate(bpm) {
      heartRate = bpm
      motion.dispose()
      motion = new HeartMotion(HEART_FRAME, bpm)
      refreshInjection()
    },
    setCatheter(spec) {
      // 先に作ってみる(かけられない組み合わせなら、いまの形を残したまま例外になる)
      const next = createEngagement(xray.scene, aorta, spec, reference)
      const changedVessel = next.shape.vessel !== engaged.shape.vessel
      engaged.dispose()
      engaged = next
      if (changedVessel) {
        injectionSpec = defaultInjection(next.shape.vessel)
        refreshInjection()
      }
    },
    setInjection(spec) {
      injectionSpec = { ...spec }
      refreshInjection()
    },
    engagement() {
      return { vessel: engaged.shape.vessel, contactAngleDeg: engaged.shape.contactAngleDeg }
    }
  }
}
