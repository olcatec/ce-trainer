import { Float32BufferAttribute, PlaneGeometry, type Mesh, type Object3D } from 'three'
import type { Kit, Look, Vec3 } from '@/sim/ventilator/bedside/kit'

function _width(z: number): number {
  const shoulder = Math.exp(-((z + 0.61) ** 2) / 0.066)
  const taper = Math.sqrt(Math.max(0, 1 - Math.min(1, Math.max(0, -z - 0.72) / 0.3) ** 2))
  return (0.169 + 0.018 * shoulder - 0.011 * Math.cos(z * 3)) * taper
}

function _height(x: number, z: number): number {
  const a = Math.abs(x)
  const seam = 0.006 * Math.exp(-((x + 0.008) ** 2) / 0.00024)
  const shoulder = Math.exp(-((z + 0.83) ** 2) / 0.066)
  const edge = Math.min(1, a / 0.16)
  // 脇から胸の中央へ斜めに入るひだと、前立ての両側のたるみ。
  const crease = z + 0.39 * Math.sin(6 * x - 2.7 * z) + 0.74 * a
  const tuck = Math.sin(17 * crease + 13 * x) + 0.41 * Math.cos(43 * z - 17 * a)
  const pleat = Math.cos(86 * a - 8 * z + 1.8 * Math.sin(4 * z + 28 * x))
  const folds = (0.0064 * tuck + 0.0039 * pleat) * (0.32 + 0.83 * edge)
  const neck = 0.066 * Math.exp(-((z + 1) ** 2) / 0.006 - (x * x) / 0.0029)
  const hem = 0.061 * Math.min(1, Math.max(0, (z - 0.38) / 0.52)) ** 2
  return 0.106 - hem - shoulder * 0.036 + seam + folds - neck - 0.007 * Math.sin(7 * z + 3 * x)
}

function _point(x: number, z: number): Vec3 {
  const front = Math.sqrt(Math.max(0, 1 - (x / _width(z)) ** 2))
  return [x, 0.075 + front * _height(x, z), z * 0.304 - 0.28]
}

/** 襟や前立ても同じ胸腹部の変形を受けるよう、各頂点に二つの変位を用意する。 */
function _breathe(mesh: Mesh): void {
  const geo = mesh.geometry
  const p = geo.getAttribute('position')
  const chest = new Float32Array(p.count * 3)
  const abdomen = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const z = (mesh.position.z + p.getZ(i) + 0.28) / 0.304
    const front = Math.max(0, (p.getY(i) + mesh.position.y - 0.075) / 0.106) ** 2
    chest[i * 3 + 1] = 0.022 * front * Math.exp(-((z + 0.25) ** 2) / 0.16)
    abdomen[i * 3 + 1] = 0.03 * front * Math.exp(-((z - 0.47) ** 2) / 0.16)
  }
  geo.morphTargetsRelative = true
  geo.morphAttributes.position = [
    new Float32BufferAttribute(chest, 3),
    new Float32BufferAttribute(abdomen, 3)
  ]
  mesh.updateMorphTargets()
}

export function buildGown(kit: Kit, parent: Object3D, look: Look): Mesh[] {
  const geometry = new PlaneGeometry(1, 1, kit.lite ? 68 : 148, kit.lite ? 56 : 126)
  const pos = geometry.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const z = -1.018 + (0.5 - pos.getY(i)) * 2.22
    const a = pos.getX(i) * Math.PI * 2
    const x = Math.sin(a) * _width(z)
    const height = Math.cos(a) * _height(x, z)
    pos.setXYZ(i, x, height, z * 0.304)
  }
  geometry.computeVertexNormals()
  const cloth = kit.ownMaterial(look)
  const shade = []
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const neck = 0.52 * Math.exp(-((z + 0.29) ** 2) / 0.0025 - (x * x) / 0.007)
    const sleeve = 0.19 * Math.exp(-((Math.abs(x) - 0.164) ** 2) / 0.0009)
    const placket = 0.16 * Math.exp(-((x + 0.016) ** 2) / 0.00004)
    const value = 1 - neck - sleeve - placket
    shade.push(value, value, value)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(shade, 3))
  cloth.vertexColors = true
  const body = kit.mesh(geometry, cloth, parent)
  body.position.set(0, 0.075, -0.28)
  const pieces = [body]
  const binding = { color: 0x789fae, roughness: 0.99 }
  for (const side of [-1, 1]) {
    pieces.push(_lapel(kit, parent, side))
  }
  const collar = Array.from({ length: 31 }, (_, i) => {
    const u = i / 15 - 1
    return _point(u * 0.059, -0.994 + 0.073 * (1 - u * u))
  })
  pieces.push(kit.tube(collar, 0.0022, binding, parent))
  pieces.push(_lapel(kit, parent, 0))
  for (const z of [-0.357, -0.006, 0.345, 0.696]) {
    const at = _point(0.001, z)
    at[1] += 0.004
    pieces.push(kit.sphere(0.0064, at, { color: 0xe8f0f3 }, parent, [1, 0.49, 1]))
    for (const dx of [-0.0014, 0.0014]) {
      pieces.push(kit.sphere(0.00077, [at[0] + dx, at[1] + 0.0028, at[2]], binding, parent))
    }
  }
  pieces.forEach(_breathe)
  return pieces
}

/** 襟の合わせと前立て。胸のしわに沿って平らな布を重ね、両端を折り込む。 */
function _lapel(kit: Kit, parent: Object3D, side: number) {
  const geo = new PlaneGeometry(1, 1, kit.lite ? 6 : 14, kit.lite ? 18 : 45)
  const pos = geo.getAttribute('position')
  const shade = []
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) * 2
    const t = 0.5 - pos.getY(i)
    const v = side ? -0.986 + 0.565 * t : -0.455 + 1.27 * t
    const x = side
      ? side * (0.059 * Math.sin(1.49 * (1 - t)) + 0.004) + 0.014 * u - 0.006 * t
      : -0.001 + 0.015 * u
    const [a, b, c] = _point(x, v)
    const height = 0.0026 + 0.0025 * (1 - u * u) + (side < 0 ? 0.002 : 0)
    pos.setXYZ(i, a, b + height, c)
    const color = Math.abs(u) > 0.94 ? 0.55 : Math.abs(u) > 0.8 ? 0.78 : 1
    shade.push(color, color, color)
  }
  geo.computeVertexNormals()
  geo.setAttribute('color', new Float32BufferAttribute(shade, 3))
  const mat = kit.ownMaterial({ color: side ? 0x93b6c3 : 0xb5ccd5, roughness: 1, surface: 'linen' })
  mat.vertexColors = true
  return kit.mesh(geo, mat, parent)
}
