import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  type MeshStandardMaterial
} from 'three'

/** 模様の繰り返し数と凹凸の強さ。すべて線形色空間の白地に乗せる。 */
const _FINISH = {
  oak: [1, 1, 0.00026],
  vinyl: [9, 9, 0.00013],
  linen: [4, 4, 0.00021],
  blanket: [2, 2, 0.00031],
  gown: [4, 2, 0.00025],
  curtain: [5, 8, 0.0003]
} as const
export type Surface = keyof typeof _FINISH

const _TAU = 2 * Math.PI
function _pattern(kind: Surface, u: number, v: number, grain: number): number {
  const x = u * _TAU
  const y = v * _TAU
  if (kind === 'oak') {
    const ring =
      x * 11 + 1.1 * Math.sin(x * 4 + y) + 0.8 * Math.sin(x * 3 - y * 2) + 0.51 * Math.cos(y)
    return (
      0.89 +
      0.027 * Math.sin(ring) +
      0.042 * Math.cos(3 * ring + x) +
      0.038 * Math.sin(7 * ring + 0.7 * Math.sin(y * 3)) +
      0.09 * grain
    )
  }
  if (kind === 'vinyl') {
    const seam = Math.min(u, v, 1 - u, 1 - v) < 0.005
    return (
      (seam ? 0.64 : 0.88) + 0.165 * grain - 0.024 * Math.sin(x * 4 + y * 5) * Math.cos(y * 6 - x)
    )
  }
  const weave = 0.052 * Math.cos(47 * x) * Math.sin(51 * y)
  let value = 0.904 + 0.156 * grain + weave + 0.025 * Math.sin(5 * x + y) * Math.cos(4 * y - x)
  if (kind === 'gown') {
    const check = Math.cos(6 * x) * Math.cos(7 * y)
    if (check > 0.78) value -= 0.13
    if (Math.abs(Math.sin(9 * x)) < 0.155) value -= 0.047
  }
  if (kind === 'curtain') value -= 0.084 * Math.cos(13 * x)
  if (kind === 'blanket') value += 0.019 * Math.sin(5 * (x + y)) + 0.022 * Math.sin(5 * (x - y))
  return value
}

export function finish(material: MeshStandardMaterial, kind: Surface, lite: boolean): void {
  const n = lite ? 128 : 256
  const data = new Uint8Array(n * n * 4)
  let state = 31
  for (let i = 0; i < n * n; i++) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    const u = (i % n) / n
    const v = Math.floor(i / n) / n
    const f = _pattern(kind, u, v, state / 4294967296 - 0.5)
    const c = Math.round(255 * Math.min(1, f))
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = c
    if (kind === 'blanket') {
      const d = Math.abs(v - 0.615)
      const band = d < 0.025 || (d > 0.044 && d < 0.056) || (d > 0.082 && d < 0.089)
      const line = Math.abs(v - 0.172) < 0.007 || Math.abs(v - 0.205) < 0.008
      const warp = Math.abs(u - 0.46) < 0.006 || Math.abs(u - 0.514) < 0.004
      const dye = band ? 0.57 : line ? 0.35 : warp ? 0.13 : 0
      data[i * 4] = c * (1 - dye)
      data[i * 4 + 1] = c * (1 - dye * 0.56)
      data[i * 4 + 2] = c * (1 - dye * 0.21)
    }
    data[i * 4 + 3] = 255
  }
  const tex = new DataTexture(data, n, n)
  const [x, y, depth] = _FINISH[kind]
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.magFilter = LinearFilter
  tex.minFilter = LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.repeat.set(x, y)
  tex.anisotropy = lite ? 1 : 4
  tex.needsUpdate = true
  material.map = tex
  if (!lite) {
    material.bumpMap = tex
    material.bumpScale = depth
  }
}
