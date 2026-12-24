import { Float32BufferAttribute, DoubleSide, PlaneGeometry, type Object3D } from 'three'
import drape from '@/sim/ventilator/bedside/assets/drape.json'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

const _ROWS = drape.length - 1
const _COLS = drape[0]!.length / 3 - 1

function _cubic(a: number, b: number, c: number, d: number, t: number) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

/** 制作時に落ち着かせた布の格子 (mm)。折り返しと縫い目も同じ格子を補間する。 */
function _point(u: number, v: number): Vec3 {
  const a = u * _COLS
  const b = v * _ROWS
  const col = Math.floor(a)
  const row = Math.floor(b)
  function at(k: number) {
    function sample(j: number) {
      const strip = drape[Math.min(_ROWS, Math.max(0, row + j))]!
      const f = (i: number) => strip[Math.min(_COLS, Math.max(0, col + i)) * 3 + k]!
      return _cubic(f(-1), f(0), f(1), f(2), a - col)
    }
    return _cubic(sample(-1), sample(0), sample(1), sample(2), b - row) * 0.001
  }
  return [at(0), at(1), at(2)]
}

function _cloth(u: number, v: number, fold: number): [Vec3, number] {
  const [x, y, z] = _point(u, v)
  const wrist = x < 0 ? 0.156 - 0.33 * (z - 0.12) : 0.198 - 0.22 * (z - 0.12)
  const dx = Math.abs(x) - wrist
  const hand = Math.exp(-((dx / 0.073) ** 4) - ((z - 0.144) / 0.115) ** 4)
  const touch = Math.exp(-(dx * dx) / 0.003 - (z - 0.16) ** 2 / 0.012)
  const seam = Math.exp(-(((v - 0.114) / 0.013) ** 2))
  const edge = Math.min(1, Math.abs(x) * 2.2)
  const ripples =
    Math.sin(107 * x + z * 34) * Math.sin(43 * z - 8 * x) + 0.57 * Math.sin(51 * x + 84 * z)
  const surface = y + 0.0032 * ripples * (0.32 + edge) + 0.005 * Math.sin(28 * x - 7 * z)
  const lip =
    fold < 0
      ? 0
      : (0.007 + 0.016 * Math.sin(Math.PI * fold) ** 0.62 + 0.0015 * Math.sin(114 * x)) *
        (1 - hand * 0.77)
  const level = 0.766 + 0.025 * (z - 0.12) + 0.005 * (x > 0 ? 1 : 0)
  const waist = 0.061 * Math.exp(-((x / 0.129) ** 4) - (z - 0.121) ** 2 / 0.014)
  const height = (surface + waist) * (1 - hand) + level * hand + lip
  return [[x, height, z], (1 - 0.62 * touch) * (fold < 0 ? 1 - 0.26 * seam : 1)]
}

export function buildCover(kit: Kit, parent: Object3D): void {
  const width = _COLS * (kit.lite ? 1 : 2)
  for (const fold of [false, true]) {
    const rows = fold ? (kit.lite ? 10 : 20) : _ROWS * (kit.lite ? 1 : 2)
    const geo = new PlaneGeometry(1, 1, width, rows)
    const pos = geo.getAttribute('position')
    const shade: number[] = []
    for (let i = 0; i < pos.count; i++) {
      const u = (i % (width + 1)) / width
      const t = Math.floor(i / (width + 1)) / rows
      const [point, value] = _cloth(u, fold ? t * 0.11 : t, fold ? t : -1)
      shade.push(value, value, value)
      pos.setXYZ(i, ...point)
    }
    geo.computeVertexNormals()
    geo.setAttribute('color', new Float32BufferAttribute(shade, 3))
    const mat = kit.ownMaterial({
      color: fold ? 0xfffcf5 : 0xf7f9f8,
      roughness: 1,
      surface: fold ? 'linen' : 'blanket'
    })
    mat.vertexColors = true
    mat.side = DoubleSide
    kit.mesh(geo, mat, parent)
  }
  for (const end of [0, 1]) {
    const path = Array.from({ length: _COLS + 1 }, (_, i) => _cloth(i / _COLS, end * 0.11, end)[0])
    kit.tube(path, end ? 0.0035 : 0.007, { color: 0xf6f4ef }, parent)
  }
}
