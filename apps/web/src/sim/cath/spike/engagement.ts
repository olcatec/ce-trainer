/**
 * 冠動脈にかかったカテーテルと、注入であふれた造影剤(カスプの溜まり・上行大動脈へ流れる分)の層。
 * カテーテルの道筋はコア(AortaModel.catheter)が作る。ここでは、それを厚みの層にして、毎コマ動かす:
 * - カテーテルの壁(catheter の層)と、内腔の造影剤(iodine の層)
 * - カスプの溜まり: 入口部のある洞の、入口部より下の楕円体(iodine の層。濃さは逆流の状態から)
 * - 上行大動脈へ流れる分: 入口部から上への、太く薄い筋
 * 拍動では、先とカスプは大動脈の基部と一緒に動き、弓のあたりはほぼ動かない(先からの距離で重みを付ける)
 */
import { Matrix4, SphereGeometry, Vector3, type Mesh, type Scene, type ShaderMaterial } from 'three'
import type { AortaModel, CatheterShape, CatheterSpec, InjectionState } from '../aortaCore'
import { createThicknessMesh } from '@/sim/shared/xray/backgroundLayer'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'

/** 内腔の半径は、外径の半分のこの割合(5 Fr で内径 約 1.2 mm) */
const _LUMEN_FRACTION = 0.7
/** 先からこの距離(mm)までは基部と一緒に動き、ここから先で動きが消える */
const _FOLLOW_FULL_MM = 20
const _FOLLOW_NONE_MM = 130
/** 上行大動脈へ流れる筋の長さ(mm)・半径(mm)・濃さの上限(大動脈の血流で薄まる) */
const _PLUME_LENGTH_MM = 45
const _PLUME_RADIUS_MM: [number, number] = [3, 8]
const _PLUME_DENSITY = 0.12
/** カスプに溜まった造影剤は血液と混ざって薄い(溜まった量 1 のときの、造影剤の濃さ) */
const _POOL_DENSITY = 0.35

const _smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

export interface Engagement {
  shape: CatheterShape
  /** 描く区間の数(重さの目安) */
  segments: number
  /** 注入の状態 state と、基部の動き shift(mm)を入れて、層を書き直す */
  update(state: InjectionState, shift: readonly number[]): void
  dispose(): void
}

export function createEngagement(
  scene: Scene,
  aorta: AortaModel,
  spec: CatheterSpec,
  reference: number
): Engagement {
  const shape = aorta.catheter(spec)
  const count = shape.points.length / 3
  // カテーテルの壁と、内腔の造影剤
  const wallBase = new Float32Array(count * POINT_STRIDE)
  const weights = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    wallBase.set(shape.points.subarray(i * 3, i * 3 + 3), i * POINT_STRIDE)
    wallBase[i * POINT_STRIDE + 3] = shape.radiusMm
    wallBase[i * POINT_STRIDE + 4] = 1
    // 点は 1 mm ごとなので、先からの距離は点の数
    const fromTip = count - 1 - i
    weights[i] = 1 - _smooth((fromTip - _FOLLOW_FULL_MM) / (_FOLLOW_NONE_MM - _FOLLOW_FULL_MM))
  }
  const wallPoints = wallBase.slice()
  const lumenPoints = wallBase.slice()
  const branch = [{ first: 0, count }]
  const wall = new VesselLayer(branch, 'catheter')
  const lumen = new VesselLayer(branch, 'iodine')
  // カスプの溜まり(楕円体)
  const pool = aorta.sinusPool(shape.vessel)
  const poolMesh: Mesh = createThicknessMesh(new SphereGeometry(1, 24, 16), 'iodine', reference, 0)
  poolMesh.matrixAutoUpdate = false
  const scaled = pool.axes.map((axis, k) => new Vector3(...axis).multiplyScalar(pool.radii[k]!))
  const poolBasis = new Matrix4().makeBasis(scaled[0]!, scaled[1]!, scaled[2]!)
  // 上行大動脈へ流れる筋
  const plumeLine = aorta.plumeLine(shape.vessel, _PLUME_LENGTH_MM)
  const plumeCount = plumeLine.length / 3
  const plumeBase = new Float32Array(plumeCount * POINT_STRIDE)
  for (let i = 0; i < plumeCount; i++) {
    const t = i / (plumeCount - 1)
    plumeBase.set(plumeLine.subarray(i * 3, i * 3 + 3), i * POINT_STRIDE)
    plumeBase[i * POINT_STRIDE + 3] =
      _PLUME_RADIUS_MM[0] + (_PLUME_RADIUS_MM[1] - _PLUME_RADIUS_MM[0]) * t
  }
  const plumePoints = plumeBase.slice()
  const plume = new VesselLayer([{ first: 0, count: plumeCount }], 'iodine')
  scene.add(wall.mesh, lumen.mesh, poolMesh, plume.mesh)

  return {
    shape,
    segments: wall.segments + lumen.segments + plume.segments,
    update(state, shift) {
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < 3; k++) {
          const moved = wallBase[i * POINT_STRIDE + k]! + shift[k]! * weights[i]!
          wallPoints[i * POINT_STRIDE + k] = moved
          lumenPoints[i * POINT_STRIDE + k] = moved
        }
        lumenPoints[i * POINT_STRIDE + 3] = shape.radiusMm * _LUMEN_FRACTION
        lumenPoints[i * POINT_STRIDE + 4] = state.catheter
      }
      wall.update(wallPoints)
      lumen.update(lumenPoints)
      // カスプは基部と一緒に動く。濃さは、溜まった量 ÷ 溜まる所の容量
      poolMesh.matrix
        .copy(poolBasis)
        .setPosition(
          pool.center[0] + shift[0]!,
          pool.center[1] + shift[1]!,
          pool.center[2] + shift[2]!
        )
      poolMesh.matrixWorldNeedsUpdate = true
      const uniforms = (poolMesh.material as ShaderMaterial).uniforms
      uniforms.uChannel!.value = [state.pool * _POOL_DENSITY, 0, 0, 0]
      for (let i = 0; i < plumeCount; i++) {
        const t = i / (plumeCount - 1)
        for (let k = 0; k < 3; k++) {
          plumePoints[i * POINT_STRIDE + k] = plumeBase[i * POINT_STRIDE + k]! + shift[k]!
        }
        // 上へ行くほど、大動脈の血流で薄まる
        plumePoints[i * POINT_STRIDE + 4] = state.plume * _PLUME_DENSITY * (1 - t) ** 1.5
      }
      plume.update(plumePoints)
    },
    dispose() {
      scene.remove(wall.mesh, lumen.mesh, poolMesh, plume.mesh)
      wall.dispose()
      lumen.dispose()
      plume.dispose()
      poolMesh.geometry.dispose()
      ;(poolMesh.material as ShaderMaterial).dispose()
    }
  }
}
