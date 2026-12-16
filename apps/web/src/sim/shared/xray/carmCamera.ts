/**
 * C アームの幾何。座標は患者の座標(mm・+X 左・+Y 背中側・+Z 頭側)で、アイソセンターを原点に置く。
 * 角度の符号は DICOM に合わせる(LAO が正・RAO が負、頭側 CRA が正・尾側 CAU が負)。
 * カメラは線源の位置から検出器を見る(透視投影)。表示の左右(検出器の側から見た向き)は最後の表示の段で反転する
 */
import { PerspectiveCamera, Vector3 } from 'three'
import type { XrayParams } from './params'

export interface CarmAngles {
  /** LAO が正(度) */
  lao: number
  /** 頭側(cranial)が正(度) */
  cranial: number
}

const _RAD = Math.PI / 180

/** 線源から検出器へ向かう単位ベクトル。正面(AP)は背中側から胸側へ(−Y) */
export function beamDirection(angles: CarmAngles): Vector3 {
  const a = angles.lao * _RAD
  const b = angles.cranial * _RAD
  return new Vector3(Math.sin(a) * Math.cos(b), -Math.cos(a) * Math.cos(b), Math.sin(b))
}

/** 線源の位置(アイソセンターから、ビームの逆向きに sourceToIso) */
export function sourcePosition(angles: CarmAngles, params: XrayParams): Vector3 {
  return beamDirection(angles).multiplyScalar(-params.sourceToIso)
}

/** 検出器の視野から決まる画角(度) */
export function fieldAngle(params: XrayParams): number {
  return (2 * Math.atan(params.fieldOfView / 2 / params.sourceToDetector)) / _RAD
}

/** アイソセンターでの 1 画素の大きさ(mm) */
export function pixelSizeAtIso(params: XrayParams): number {
  return (params.fieldOfView * (params.sourceToIso / params.sourceToDetector)) / params.size
}

export function createCarmCamera(params: XrayParams): PerspectiveCamera {
  const near = params.sourceToIso - 350
  const far = params.sourceToIso + 350
  const camera = new PerspectiveCamera(fieldAngle(params), 1, near, far)
  camera.up.set(0, 0, 1)
  return camera
}

/**
 * target は、アイソセンターに置く点(寝台を動かして、見たい所を視野の中ほどに入れることにあたる)。省くと原点
 */
export function aimCarmCamera(
  camera: PerspectiveCamera,
  angles: CarmAngles,
  params: XrayParams,
  target: readonly [number, number, number] = [0, 0, 0]
): void {
  // 視野を変えたときのために、画角も入れ直す
  camera.fov = fieldAngle(params)
  camera.updateProjectionMatrix()
  camera.position.copy(sourcePosition(angles, params)).add(new Vector3(...target))
  // 真上・真下から見るときに、上の向きがビームと重ならないようにする
  const steep = Math.abs(angles.cranial) > 80
  camera.up.set(0, steep ? -1 : 0, steep ? 0 : 1)
  camera.lookAt(...target)
  camera.updateMatrixWorld()
}

/** 「RAO 30 / CAU 25」の形の表示 */
export function angleLabel(angles: CarmAngles): string {
  const side = angles.lao >= 0 ? 'LAO' : 'RAO'
  const tilt = angles.cranial >= 0 ? 'CRA' : 'CAU'
  return `${side} ${Math.abs(Math.round(angles.lao))} / ${tilt} ${Math.abs(Math.round(angles.cranial))}`
}
