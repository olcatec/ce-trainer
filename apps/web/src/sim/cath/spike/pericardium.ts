/**
 * 心膜の包み: 心臓の影(心膜とその中身)が、冠動脈と大動脈の基部を必ず中に入れるように、心臓の軸に沿った
 * 半径の表を作る。冠動脈は心外膜の表面(脂肪の中)を走るので、心膜はその少し外にある。
 * - もとの形は卵形(心室は半分の楕円体・心房は低い半分の楕円体)。中に入れる球(血管の点と半径・大動脈の基部)が
 *   はみ出す所は、なめらかにふくらませる(ふくらみの曲率の半径 BULGE_MM)
 * - 心尖の側のふくらみは、卵形の断面に沿って細らせ、心尖を丸く閉じる(平らに切れて角張らないように)
 * - 下面は横隔膜の上に平らに載る(横隔膜面)。いちばん低い血管より下は押しつぶす。心尖の近くは押しつぶさない(丸いまま)
 * 値は目安(監修の前)
 */
import type { HeartBasis } from './heartBasis'

/** 血管の外の、脂肪と心膜の厚み(mm) */
export const PERICARDIAL_MARGIN_MM = 3
/** ふくらみの曲率の半径(mm)。大きいほどなめらか */
const _BULGE_MM = 45
/** 横隔膜面: いちばん低い球の下の端から、この距離(mm)の所で平らにする */
const _FLOOR_BELOW_MM = 4
/** 平らにした所より下を、この割合に縮める */
const _FLOOR_SQUASH = 0.2

export interface Sphere {
  center: readonly number[]
  radius: number
}

export interface Envelope {
  rings: number
  sectors: number
  /** 表の h の範囲(心尖の先・心房の天井の上まで広げたもの) */
  hMin: number
  hMax: number
  /** (rings + 1) × sectors の、軸から表面までの距離(mm) */
  radius: Float32Array
  /** 横隔膜面の高さ(患者の Z。mm) */
  floorZ: number
}

export function buildEnvelope(
  basis: HeartBasis,
  roof: number,
  girth: (psiDeg: number) => number,
  spheres: readonly Sphere[],
  rings = 64,
  sectors = 72
): Envelope {
  const L = basis.length
  const local = spheres.map(s => ({
    ...basis.toLocal(s.center),
    need: s.radius + PERICARDIAL_MARGIN_MM
  }))
  let hMin = 0
  let hMax = roof
  for (const s of local) {
    hMin = Math.min(hMin, s.h - s.need / L)
    hMax = Math.max(hMax, s.h + s.need / L)
  }
  const hAt = (i: number) => hMin + ((hMax - hMin) * i) / rings
  const psiAt = (j: number) => (360 * j) / sectors
  /** 卵形の断面の大きさ(心尖 hMin と天井 hMax で 0、房室弁輪 h = 1 で 1) */
  const egg = (h: number) => {
    const x = h <= 1 ? (1 - h) / (1 - hMin) : (h - 1) / (hMax - 1)
    return Math.sqrt(Math.max(0, 1 - x * x))
  }
  // もとの卵形
  const radius = new Float32Array((rings + 1) * sectors)
  for (let i = 0; i <= rings; i++) {
    const profile = egg(hAt(i))
    for (let j = 0; j < sectors; j++) radius[i * sectors + j] = girth(psiAt(j)) * profile
  }
  // 球がはみ出す所を、なめらかにふくらませる
  const require = new Float32Array(radius.length)
  for (const s of local) {
    const reach = s.distance + s.need
    const own = Math.max(egg(s.h), 0.05)
    for (let i = 0; i <= rings; i++) {
      const dh = (hAt(i) - s.h) * L
      if (Math.abs(dh) > _BULGE_MM * 1.5) continue
      // 心尖の側は、卵形の断面に沿って細らせる(心尖を丸く閉じる)
      let lengthwise = reach - (dh * dh) / (2 * _BULGE_MM)
      if (hAt(i) < s.h) lengthwise = Math.min(lengthwise, (reach * egg(hAt(i))) / own)
      for (let j = 0; j < sectors; j++) {
        let dpsi = Math.abs(psiAt(j) - s.psi)
        dpsi = Math.min(dpsi, 360 - dpsi)
        const arc = (dpsi * Math.PI * Math.max(s.distance, 10)) / 180
        const value = lengthwise - (arc * arc) / (2 * _BULGE_MM)
        const k = i * sectors + j
        if (value > require[k]!) require[k] = value
      }
    }
  }
  for (let k = 0; k < radius.length; k++) radius[k] = Math.max(radius[k]!, require[k]!)
  // ならす(psi は輪になっている)。ならすと低くなる所は、もう一度ふくらみの値まで上げる
  for (let pass = 0; pass < 3; pass++) {
    const copy = radius.slice()
    for (let i = 1; i < rings; i++) {
      for (let j = 0; j < sectors; j++) {
        let sum = 0
        for (const [di, dj] of [
          [0, 0],
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1]
        ] as const) {
          sum += copy[(i + di) * sectors + ((j + dj + sectors) % sectors)]!
        }
        radius[i * sectors + j] = Math.max(sum / 5, require[i * sectors + j]!)
      }
    }
  }
  // 球が無ければ平らにしない
  const floorZ = spheres.length
    ? Math.min(...spheres.map(s => s.center[2]! - s.radius)) - _FLOOR_BELOW_MM
    : -Infinity
  return { rings, sectors, hMin, hMax, radius, floorZ }
}

/** 表の半径を、(h, psi) で線形に読む */
export function envelopeRadius(envelope: Envelope, h: number, psiDeg: number): number {
  const { rings, sectors, hMin, hMax, radius } = envelope
  const fi = Math.min(rings, Math.max(0, ((h - hMin) / (hMax - hMin)) * rings))
  const fj = ((((psiDeg / 360) * sectors) % sectors) + sectors) % sectors
  const i0 = Math.min(rings - 1, Math.floor(fi))
  const j0 = Math.floor(fj) % sectors
  const j1 = (j0 + 1) % sectors
  const ti = fi - i0
  const tj = fj - Math.floor(fj)
  const at = (i: number, j: number) => radius[i * sectors + j]!
  const top = at(i0, j0) * (1 - tj) + at(i0, j1) * tj
  const bottom = at(i0 + 1, j0) * (1 - tj) + at(i0 + 1, j1) * tj
  return top * (1 - ti) + bottom * ti
}

/** 押しつぶしを始める高さと、全部の強さになる高さ(h)。心尖の近くは丸いまま */
const _FLOOR_FADE: readonly [number, number] = [0.1, 0.35]

/** 横隔膜面: floorZ より下の点を押しつぶす(点 p を書き換える)。h はその点の心臓の軸の高さ */
export function flattenFloor(p: number[], floorZ: number, h = 1): void {
  if (p[2]! >= floorZ) return
  const [from, to] = _FLOOR_FADE
  const strength = Math.min(1, Math.max(0, (h - from) / (to - from)))
  const keep = 1 - strength * (1 - _FLOOR_SQUASH)
  p[2] = floorZ - (floorZ - p[2]!) * keep
}
