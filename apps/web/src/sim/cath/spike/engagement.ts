/**
 * 冠動脈にかかったカテーテルと、注入であふれた造影剤(カスプの溜まり・上行大動脈へ流れる分)の層。
 * カテーテルの道筋はコア(AortaModel.catheter)が作る。ここでは、それを厚みの層にして、毎コマ動かす:
 * - カテーテルの壁(catheter の層)と、内腔の造影剤(iodine の層)
 * - カスプの溜まり: 入口部のある洞の、入口部より下の楕円体の中の雲(refluxCloud。拡張期は洞の底へ溜まり、駆出で上へ吸い出される)
 * - 上行大動脈へ流れる分: 入口部から上への、太く薄い筋の雲(駆出の間だけ、むらが上へ流れる)
 * 拍動では、先とカスプは大動脈の基部と一緒に動き、弓のあたりはほぼ動かない(先からの距離で重みを付ける)
 */
import { Matrix4, Vector3, type Scene } from 'three'
import type { AortaModel, CatheterShape, CatheterSpec, InjectionState } from '../aortaCore'
import { createPlumeCloud, createSinusCloud } from './refluxCloud'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'

/** 内腔の半径は、外径の半分のこの割合(5 Fr で内径 約 1.2 mm) */
const _LUMEN_FRACTION = 0.7
/** 先からこの距離(mm)までは基部と一緒に動き、ここから先で動きが消える */
const _FOLLOW_FULL_MM = 20
const _FOLLOW_NONE_MM = 130
/** 上行大動脈へ流れる筋の長さ(mm)・太さの半径の上限(mm)・濃さの上限(大動脈の血流で薄まる) */
const _PLUME_LENGTH_MM = 45
const _PLUME_RADIUS_MM = 8
const _PLUME_DENSITY = 0.1
/** カスプに溜まった造影剤は血液と混ざって薄い(溜まった量 1 のときの、造影剤の濃さ) */
const _POOL_DENSITY = 0.48

const _smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

export interface Engagement {
  shape: CatheterShape
  /** 描く区間の数(重さの目安) */
  segments: number
  /** 注入の状態 state と、基部の動き shift(mm)と、時刻(秒。雲のむらがゆっくり形を変えるのに使う)を入れて、層を書き直す */
  update(state: InjectionState, shift: readonly number[], seconds: number): void
  dispose(): void
}

export function createEngagement(scene: Scene, aorta: AortaModel, spec: CatheterSpec): Engagement {
  const shape = aorta.catheter(spec)
  const count = shape.points.length / 3
  // カテーテルの壁と、内腔の造影剤
  const wallBase = new Float32Array(count * POINT_STRIDE)
  const bend = new Float32Array(count)
  const weights = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    wallBase.set(shape.points.subarray(i * 3, i * 3 + 3), i * POINT_STRIDE)
    wallBase[i * POINT_STRIDE + 3] = shape.radiusMm
    // 点は 1 mm ごとなので、先からの距離は点の数
    const fromTip = count - 1 - i
    // 直線状のシャフトは淡く、先端の曲がりを明瞭に。入口の固定点から少し離れた所だけしなる。
    wallBase[i * POINT_STRIDE + 4] = 1 - 0.34 * _smooth((fromTip - 15) / 85)
    bend[i] = _smooth(fromTip / 12) * (1 - _smooth((fromTip - 12) / 35))
    weights[i] = 1 - _smooth((fromTip - _FOLLOW_FULL_MM) / (_FOLLOW_NONE_MM - _FOLLOW_FULL_MM))
  }
  const wallPoints = wallBase.slice()
  const lumenPoints = wallBase.slice()
  const branch = [{ first: 0, count }]
  const wall = new VesselLayer(branch, 'catheter')
  const lumen = new VesselLayer(branch, 'iodine')
  // カスプの溜まり(楕円体)
  const pool = aorta.sinusPool(shape.vessel)
  // 左右で雲の模様を変える
  const seed = shape.vessel === 'rca' ? 0.37 : 0
  const cloud = createSinusCloud(seed)
  const poolMatrix = new Matrix4()
  const scaled = pool.axes.map((axis, k) => new Vector3(...axis).multiplyScalar(pool.radii[k]!))
  const poolBasis = new Matrix4().makeBasis(scaled[0]!, scaled[1]!, scaled[2]!)
  // 上行大動脈へ流れる筋: 入口部から上への線を、縦長の楕円体で包む(外向きをそろえる)
  const plumeLine = aorta.plumeLine(shape.vessel, _PLUME_LENGTH_MM)
  const plumeStart = new Vector3(...plumeLine.subarray(0, 3))
  const plumeEnd = new Vector3(...plumeLine.subarray(plumeLine.length - 3))
  const plumeHalf = plumeStart.distanceTo(plumeEnd) / 2
  const plumeAxis = plumeEnd.clone().sub(plumeStart).normalize()
  const plumeOut = new Vector3(...pool.axes[0])
  plumeOut.addScaledVector(plumeAxis, -plumeOut.dot(plumeAxis)).normalize()
  const plumeAround = plumeAxis.clone().cross(plumeOut)
  const plumeBasis = new Matrix4().makeBasis(
    plumeOut.multiplyScalar(_PLUME_RADIUS_MM),
    plumeAround.multiplyScalar(_PLUME_RADIUS_MM),
    plumeAxis.clone().multiplyScalar(plumeHalf)
  )
  const plumeCenter = plumeStart.clone().add(plumeEnd).multiplyScalar(0.5)
  const plume = createPlumeCloud(plumeHalf, seed)
  const plumeMatrix = new Matrix4()
  scene.add(wall.mesh, lumen.mesh, cloud.mesh, plume.mesh)

  return {
    shape,
    segments: wall.segments + lumen.segments,
    update(state, shift, seconds) {
      // 駆出と注入で洞の外向きに最大 0.45 mm。先端そのものは入口部と一致させる。
      const deflectionMm = 0.32 * Math.sin(Math.PI * state.ejection) + 0.13 * state.inlet
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < 3; k++) {
          const moved =
            wallBase[i * POINT_STRIDE + k]! +
            shift[k]! * weights[i]! +
            pool.axes[0][k]! * bend[i]! * deflectionMm
          wallPoints[i * POINT_STRIDE + k] = moved
          lumenPoints[i * POINT_STRIDE + k] = moved
        }
        lumenPoints[i * POINT_STRIDE + 3] = shape.radiusMm * _LUMEN_FRACTION
        lumenPoints[i * POINT_STRIDE + 4] =
          state.catheter * wallBase[i * POINT_STRIDE + 4]! * (0.54 + 0.31 * state.inlet)
      }
      wall.update(wallPoints)
      lumen.update(lumenPoints)
      // カスプは基部と一緒に動く。濃さは、溜まった量 ÷ 溜まる所の容量
      poolMatrix
        .copy(poolBasis)
        .setPosition(
          pool.center[0] + shift[0]!,
          pool.center[1] + shift[1]!,
          pool.center[2] + shift[2]!
        )
      cloud.update(poolMatrix, state, _POOL_DENSITY, seconds)
      plumeMatrix
        .copy(plumeBasis)
        .setPosition(
          plumeCenter.x + shift[0]!,
          plumeCenter.y + shift[1]!,
          plumeCenter.z + shift[2]!
        )
      plume.update(plumeMatrix, state, _PLUME_DENSITY, seconds)
    },
    dispose() {
      scene.remove(wall.mesh, lumen.mesh, cloud.mesh, plume.mesh)
      wall.dispose()
      lumen.dispose()
      plume.dispose()
      cloud.dispose()
    }
  }
}
