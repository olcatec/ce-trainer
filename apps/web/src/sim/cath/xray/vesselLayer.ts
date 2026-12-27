/**
 * 血管・カテーテルの層。中心線の点(位置・半径・濃さ)から、区間ごとの箱(インスタンス)を作って足し合わせで描く。
 * 点の並びは枝ごと(branches)。毎コマ、位置・半径・濃さを書き直す
 */
import {
  AddEquation,
  BoxGeometry,
  CustomBlending,
  DynamicDrawUsage,
  FrontSide,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  ShaderMaterial
} from 'three'
import { CHANNEL, type ChannelName } from '@/sim/shared/xray/params'
import { VESSEL_FRAGMENT, VESSEL_VERTEX } from '@/sim/cath/xray/shaders/vessel.glsl'
import type { BranchOverlap } from '@/sim/cath/xray/branchOverlap'
import { CINE_PARAMS } from '@/sim/cath/xray/cineParams'

/** 1 本の枝: 点の並びの中の最初の番号と点の数 */
export interface Branch {
  first: number
  count: number
}

/** 点ごとに [x, y, z, 半径, 濃さ] の 5 つ */
export const POINT_STRIDE = 5

export class VesselLayer {
  readonly mesh: Mesh
  private readonly _branches: readonly Branch[]
  private readonly _a: InstancedBufferAttribute
  private readonly _b: InstancedBufferAttribute
  private readonly _conc: InstancedBufferAttribute
  private readonly _n0: InstancedBufferAttribute
  private readonly _n1: InstancedBufferAttribute
  private readonly _parent?: { a: InstancedBufferAttribute; b: InstancedBufferAttribute }
  readonly segments: number

  constructor(
    branches: readonly Branch[],
    channel: ChannelName,
    profile: 'uniform' | 'blush' | 'coronary' = 'uniform',
    private readonly _overlaps: readonly BranchOverlap[] = []
  ) {
    this._branches = branches
    this.segments = branches.reduce((sum, branch) => sum + Math.max(0, branch.count - 1), 0)
    const box = new BoxGeometry(1, 1, 1)
    const geometry = new InstancedBufferGeometry()
    geometry.index = box.index
    geometry.setAttribute('position', box.getAttribute('position'))
    geometry.instanceCount = this.segments
    const attribute = (name: string, size: number) => {
      const item = new InstancedBufferAttribute(new Float32Array(this.segments * size), size)
      item.setUsage(DynamicDrawUsage)
      geometry.setAttribute(name, item)
      return item
    }
    this._a = attribute('iA', 4)
    this._b = attribute('iB', 4)
    this._conc = attribute('iConc', 2)
    this._n0 = attribute('iN0', 3)
    this._n1 = attribute('iN1', 3)
    if (profile === 'coronary')
      this._parent = { a: attribute('iParentA', 4), b: attribute('iParentB', 4) }
    const material = new ShaderMaterial({
      defines:
        profile === 'blush'
          ? { BLUSH: 1 }
          : profile === 'coronary'
            ? { CORONARY: 1, DETECTOR_PIXELS: CINE_PARAMS.size }
            : {},
      glslVersion: GLSL3,
      vertexShader: VESSEL_VERTEX,
      fragmentShader: VESSEL_FRAGMENT,
      uniforms: { uChannel: { value: [...CHANNEL[channel]] } },
      side: FrontSide,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor
    })
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false
  }

  /** 点の配列(POINT_STRIDE ごと)から、区間のインスタンスを書き直す */
  update(points: Float32Array): void {
    const a = this._a.array as Float32Array
    const b = this._b.array as Float32Array
    const conc = this._conc.array as Float32Array
    const n0 = this._n0.array as Float32Array
    const n1 = this._n1.array as Float32Array
    let segment = 0
    for (const branch of this._branches) {
      const last = branch.first + branch.count - 1
      for (let i = branch.first; i < last; i++, segment++) {
        const p = i * POINT_STRIDE
        const q = p + POINT_STRIDE
        a.set(points.subarray(p, p + 4), segment * 4)
        b.set(points.subarray(q, q + 4), segment * 4)
        conc[segment * 2] = points[p + 4]!
        conc[segment * 2 + 1] = points[q + 4]!
        _bisector(points, i > branch.first ? i - 1 : i, i, i + 1, n0, segment * 3)
        _bisector(points, i, i + 1, i + 1 < last ? i + 2 : i + 1, n1, segment * 3)
      }
    }
    if (this._parent) {
      const { a, b } = this._parent
      for (const join of this._overlaps) _parentCylinder(points, join, a, b)
      a.needsUpdate = b.needsUpdate = true
    }
    for (const item of [this._a, this._b, this._conc, this._n0, this._n1]) item.needsUpdate = true
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as ShaderMaterial).dispose()
  }
}

/** 内側に収まる円柱に限定し、親の曲がり・狭窄・造影の先端で子枝が欠けるのを防ぐ。 */
function _parentCylinder(
  points: Float32Array,
  { segment, lo, hi }: BranchOverlap,
  a: InstancedBufferAttribute,
  b: InstancedBufferAttribute
): void {
  const p = lo * POINT_STRIDE
  const q = hi * POINT_STRIDE
  const dx = points[q]! - points[p]!
  const dy = points[q + 1]! - points[p + 1]!
  const dz = points[q + 2]! - points[p + 2]!
  const length2 = dx * dx + dy * dy + dz * dz || 1
  let radius = points[p + 3]!
  let density = points[p + 4]!
  let sx = 0
  let sy = 0
  let sz = 0
  for (let i = p + POINT_STRIDE; i <= q && radius > 0; i += POINT_STRIDE) {
    const x = points[i]! - points[p]!
    const y = points[i + 1]! - points[p + 1]!
    const z = points[i + 2]! - points[p + 2]!
    const t = (x * dx + y * dy + z * dz) / length2
    density = Math.min(density, points[i + 4]!)
    // 親の曲がりで円柱を細くしすぎると、重複を引ききれず分岐が黒い帯になる。
    // 軸に垂直な面で、ここまでの内接円と次の断面に共通する円へ中心を寄せる。
    const u = x - t * dx - sx
    const v = y - t * dy - sy
    const w = z - t * dz - sz
    const distance = Math.sqrt(u * u + v * v + w * w)
    const r = points[i + 3]!
    if (distance + radius <= r) continue
    const shift = Math.min(distance, (distance + radius - r) / 2)
    const fraction = distance > 0 ? shift / distance : 0
    sx += u * fraction
    sy += v * fraction
    sz += w * fraction
    radius = Math.min(radius - shift, r)
  }
  a.setXYZW(segment, points[p]! + sx, points[p + 1]! + sy, points[p + 2]! + sz, Math.max(0, radius))
  if (radius <= 0) density = 0
  b.setXYZW(segment, points[q]! + sx, points[q + 1]! + sy, points[q + 2]! + sz, density)
}

/** 点 mid での継ぎ目の法線: 前の区間(prev→mid)と次の区間(mid→next)の向きの和。端では、その区間の向き */
function _bisector(
  points: Float32Array,
  prev: number,
  mid: number,
  next: number,
  out: Float32Array,
  offset: number
): void {
  let x = 0
  let y = 0
  let z = 0
  for (const [from, to] of [
    [prev, mid],
    [mid, next]
  ] as const) {
    if (from === to) continue
    const dx = points[to * POINT_STRIDE]! - points[from * POINT_STRIDE]!
    const dy = points[to * POINT_STRIDE + 1]! - points[from * POINT_STRIDE + 1]!
    const dz = points[to * POINT_STRIDE + 2]! - points[from * POINT_STRIDE + 2]!
    const length = Math.hypot(dx, dy, dz) || 1
    x += dx / length
    y += dy / length
    z += dz / length
  }
  const length = Math.hypot(x, y, z) || 1
  out[offset] = x / length
  out[offset + 1] = y / length
  out[offset + 2] = z / length
}
