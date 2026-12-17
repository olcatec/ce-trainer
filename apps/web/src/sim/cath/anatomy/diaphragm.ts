/**
 * 横隔膜を心臓の下面に合わせる。心膜は横隔膜の腱中心に付いているので、心臓の下に肺は入らない。
 * 心臓の大きさ・傾きを変えて心臓の下面(心膜の平らな床)が胸腔の表の横隔膜から離れたり沈んだりしたら、
 * 横隔膜のドームを、床に触れている柱では床の高さに、そのまわりはなめらかに(ガウスの重み・幅 20 mm)合わせる。
 * 心臓に近さ(nearHeart。0〜1)は、呼吸で横隔膜が心臓の下で心臓と一緒に動く割合にも使う(lungBreath.ts)
 */
import type { Cavity } from './lungs'

/** 心臓の床(いちばん低い頂点)からこの高さまでの頂点を、横隔膜に触れているとみなす(mm) */
const _CONTACT_MM = 4
/** 合わせる範囲の広がり(ガウスの標準偏差 mm) */
const _SPREAD_MM = 20

export interface DiaphragmFit {
  /** 柱ごとの、肺の下の高さ(胸腔の表の bottom を心臓に合わせたもの) */
  bottom: Float32Array
  /** 柱ごとの、心臓の床への近さ(0〜1) */
  nearHeart: Float32Array
}

/** 格子の上の値を、縦横に分けてガウスでぼかす */
function _blur(values: Float32Array, nx: number, ny: number, sigma: number): Float32Array {
  const reach = Math.ceil(sigma * 3)
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) =>
    Math.exp(-0.5 * ((i - reach) / sigma) ** 2)
  )
  const total = kernel.reduce((a, b) => a + b, 0)
  const pass = (from: Float32Array, horizontal: boolean): Float32Array => {
    const out = new Float32Array(from.length)
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        let sum = 0
        for (let d = -reach; d <= reach; d++) {
          const ii = horizontal ? i + d : i
          const jj = horizontal ? j : j + d
          if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue
          sum += from[jj * nx + ii]! * kernel[d + reach]!
        }
        out[j * nx + i] = sum / total
      }
    }
    return out
  }
  return pass(pass(values, true), false)
}

export function fitDiaphragm(cavity: Cavity, heartVertices: Float32Array): DiaphragmFit {
  const { x0, y0, nx, ny, stepMm } = cavity
  const n = nx * ny
  let floor = Infinity
  for (let v = 2; v < heartVertices.length; v += 3) floor = Math.min(floor, heartVertices[v]!)
  const contact = new Float32Array(n)
  const lift = new Float32Array(n)
  for (let v = 0; v < heartVertices.length; v += 3) {
    if (heartVertices[v + 2]! > floor + _CONTACT_MM) continue
    const i = Math.round((heartVertices[v]! - x0) / stepMm)
    const j = Math.round((heartVertices[v + 1]! - y0) / stepMm)
    if (i < 0 || j < 0 || i >= nx || j >= ny) continue
    const k = j * nx + i
    if (cavity.top[k]! - cavity.bottom[k]! <= 1) continue
    contact[k] = 1
    lift[k] = floor - cavity.bottom[k]!
  }
  const sigma = _SPREAD_MM / stepMm
  const weight = _blur(contact, nx, ny, sigma)
  const weightedLift = _blur(lift, nx, ny, sigma)
  const bottom = new Float32Array(n)
  const nearHeart = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    // 床の広い面の中ほどでぼかした重みは 1 に近く、ふちで 0.5 ほど。そこから外へ薄れる
    const t = Math.min(1, Math.max(0, (weight[k]! - 0.03) / 0.47))
    const strength = t * t * (3 - 2 * t)
    const offset = weight[k]! > 1e-6 ? weightedLift[k]! / weight[k]! : 0
    // 接触面から元の横隔膜へ戻る帯だけに緩い起伏をつける。
    const x = x0 + (k % nx) * stepMm
    const y = y0 + Math.floor(k / nx) * stepMm
    const depth = Math.max(0, cavity.top[k]! - cavity.bottom[k]! - 2)
    const reliefMm =
      4 *
      strength *
      (1 - strength) *
      Math.min(1, depth / 25) *
      (1.6 * Math.sin(x / 17 + y / 29) + 0.7 * Math.sin(y / 9 - x / 12))
    nearHeart[k] = strength
    bottom[k] = Math.min(
      cavity.bottom[k]! + offset * strength + reliefMm,
      Math.max(cavity.bottom[k]!, cavity.top[k]! - 2)
    )
  }
  return { bottom, nearHeart }
}
