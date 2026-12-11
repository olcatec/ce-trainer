/**
 * 測定用の仮の場面(心臓の影・冠動脈・カテーテル・背景)を組み立てて、時刻ごとに描く。
 * 測定(runSpike.ts)と見本の動画の書き出し(stepSpike.ts)が同じものを使う。
 * 拍動は、心臓の影の頂点と冠動脈の点に、コアの同じ式(HeartMotion)を当てる
 */
import type { BufferAttribute } from 'three'
import { HeartMotion, loadCathCore } from '../core'
import { createThicknessMesh } from '../xray/backgroundLayer'
import type { CarmAngles } from '../xray/carmCamera'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'
import { XrayRenderer } from '../xray/XrayRenderer'
import { buildHeartGeometry, HEART_FRAME } from './heartShape'
import { addTestBackground, AIR_FRACTION } from './testBackground'
import { buildTestTree, fillContrast, LOOP_SECONDS } from './testTree'

const _HEART_RATE = 70
/** カテーテルの先から何点を、入口部の動きに合わせて動かすか */
const _CATHETER_FOLLOW = 24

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
}

export async function createSpikeScene(canvas: HTMLCanvasElement): Promise<SpikeScene> {
  const xray = new XrayRenderer(canvas)
  await loadCathCore()
  let motion = new HeartMotion(HEART_FRAME, _HEART_RATE)
  const tree = buildTestTree()
  const vessels = new VesselLayer(tree.branches, 'iodine')
  const catheterCount = tree.catheter.length / POINT_STRIDE
  const catheter = new VesselLayer([{ first: 0, count: catheterCount }], 'catheter')
  const heart = buildHeartGeometry()
  const heartMesh = createThicknessMesh(
    heart.geometry,
    'soft',
    xray.params.sourceToIso,
    AIR_FRACTION
  )
  const background = addTestBackground(xray.scene, xray.params.sourceToIso)
  xray.scene.add(heartMesh, vessels.mesh, catheter.mesh)
  const heartPositions = heart.geometry.getAttribute('position') as BufferAttribute
  const points = new Float32Array(tree.base.length)
  const catheterPoints = tree.catheter.slice()
  /** 時刻(秒)の位置と濃さを、層に入れる */
  const update = (seconds: number) => {
    const ms = seconds * 1000
    // 心臓の影と冠動脈を、同じ式で動かす
    motion.displace(heart.base, 3, ms, heartPositions.array as Float32Array)
    heartPositions.needsUpdate = true
    motion.displace(tree.base, POINT_STRIDE, ms, points)
    fillContrast(tree, seconds, points)
    vessels.update(points)
    // カテーテルの先は、入口部(木の最初の点)の動きについていく
    const shift = [0, 1, 2].map(k => points[k]! - tree.base[k]!)
    for (let i = 0; i < catheterCount; i++) {
      const weight =
        Math.max(0, (i - (catheterCount - 1 - _CATHETER_FOLLOW)) / _CATHETER_FOLLOW) ** 2
      for (let k = 0; k < 3; k++) {
        catheterPoints[i * POINT_STRIDE + k] =
          tree.catheter[i * POINT_STRIDE + k]! + shift[k]! * weight
      }
    }
    catheter.update(catheterPoints)
  }
  return {
    xray,
    triangles: {
      vessels: (vessels.segments + catheter.segments) * 12,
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
      motion.dispose()
      motion = new HeartMotion(HEART_FRAME, bpm)
    }
  }
}
