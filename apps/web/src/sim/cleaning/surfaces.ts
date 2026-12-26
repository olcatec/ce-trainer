import { UNITS, modelKey } from '@/sim/cleaning/units'
import { surfaceSource } from '@/sim/cleaning/surfaceData'
import { EXTRA, DEVICES, ORIGINALS, type Device, type Extra } from '@/sim/cleaning/devices'
import { FACES, modelPoint, type Panel } from '@/sim/cleaning/faces'
import type { DeviceView } from '@/sim/cleaning/exterior'

const _labels = ['正面の外装', '右側の外装', '背面の外装', '左側の外装', '上面の外装'] as const
function _object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && !!value && !Array.isArray(value)
}
function _xyz(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every(v => Number.isFinite(v) && Math.abs(v) < 5000)
  )
}
function _dimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 76
}
function _decode(value: unknown) {
  if (
    !_object(value) ||
    !_dimension(value.w) ||
    !_dimension(value.h) ||
    typeof value.runs !== 'string'
  )
    throw Error('清拭範囲の寸法を確認してください')
  const { w, h } = value
  const runs = atob(value.runs)
  const samples = new Uint8Array(w * h)
  let n = 0,
    count = 0
  for (let i = 0; i < runs.length; i += 2) {
    const length = runs.charCodeAt(i),
      depth = runs.charCodeAt(i + 1)
    if (!length || !Number.isFinite(depth) || n + length > samples.length)
      throw Error('清拭範囲の長さが不正です')
    samples.fill(depth, n, n + length)
    if (depth) count += length
    n += length
  }
  if (!count || count !== value.count || n !== samples.length)
    throw Error('清拭範囲のセル数が不正です')
  return { w, h, samples }
}
function _view(data: unknown): DeviceView {
  if (
    !_object(data) ||
    !_xyz(data.center) ||
    !_xyz(data.size) ||
    data.size.some(v => v <= 0) ||
    !Array.isArray(data.faces) ||
    data.faces.length !== 5
  )
    throw Error('機器の外形を確認してください')
  const { center, size, faces } = data
  const [width, height, depth] = size
  const scale = Math.max(...size) / 250
  const panels = FACES.map((face, i): Panel => {
    const [x, y, z] = modelPoint(face, ...center)
    const side = face === 'right' || face === 'left'
    return {
      face,
      x: side ? -x : x,
      y: face === 'top' ? -y : y,
      z: face === 'top' ? -z : side ? -z : z,
      width: side ? depth : width,
      height: face === 'top' ? depth : height,
      label: _labels[i]!,
      depth: scale * 3,
      contour: { ..._decode(faces[i]), scale }
    }
  })
  return {
    center,
    width: Math.max(width, depth) * 1.26,
    height: Math.max(height, depth) * 1.22,
    panels
  }
}

// 最初の6機種には手書きの判定がある。追加機種の判定だけは非公開の外形データが必要。
export const SURFACE_DEVICES: readonly Device[] = surfaceSource ? DEVICES : ORIGINALS

export function loadSurfaces() {
  const source: unknown = JSON.parse(surfaceSource ?? '{}')
  if (!_object(source)) throw Error('清拭範囲を確認してください')
  return Object.fromEntries(
    (surfaceSource ? EXTRA : []).map(id => {
      const main = _view(source[id])
      const variants = UNITS[id]?.slice(1).map((_, i) => _view(source[modelKey(id, i + 1)]))
      return [id, { ...main, variants }]
    })
  ) as Record<Extra, DeviceView>
}
