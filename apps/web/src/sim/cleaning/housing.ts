import { Box3, BufferAttribute, Vector3, type Mesh } from 'three'
import type { Device } from '@/sim/cleaning/devices'

// 外装の境界で三角形を切ると側壁や底に穴が開く。同じ位置の頂点を共有する
// 三角形をまとめ、部品の外接箱の中心（モデル座標、mm相当）で残すか決める。
type Filter = (center: Vector3, unit: number, name: string, box: Box3) => boolean
const _filters: Partial<Record<Device, Filter>> = {
  thermometer: ({ x, y, z }, unit, name, box) => {
    if (name === 'glass:therm_stand' || y < 2) return false
    if (z > 27) return unit === 0 && !(name === 'vent_studio_slate' && box.max.z > 39)
    if (x > 0) return unit === 2
    return unit === 1 && y > 11 && x > -39 && !(x < -33 && z > 6 && y < 23)
  },
  'surgical-robot': ({ x }, unit) => unit === (x < -540 ? 1 : x > 550 ? 2 : 0),
  'water-treatment': ({ x }, unit) => unit === (x > 100 ? 0 : 1),
  'nerve-monitor': ({ x, z }, unit, _, box) =>
    unit === 0 ? z < 31 : box.min.z > 30 && box.max.z < 100 && x > -6 && x < 134,
  'continuous-eeg': ({ x, z }, unit, _, box) =>
    unit === 0
      ? z < 9
      : !(x < -60 && z < 13) &&
        box.min.z > 8 &&
        box.max.z < 104 &&
        box.max.x < 80 &&
        box.min.x > -80,
  // 展示用に並べられた測定紙、予備のパッド、穿刺器具などは本体の判定に含めない。
  'blood-glucose-meter': ({ x, z }) => Math.abs(x) < 19 && Math.abs(z) < 34,
  'holter-ecg': ({ x, z }, _, name) =>
    x > -37 && x < 4 && Math.abs(z) < 15 && name !== 'holter_lead',
  'capsule-endoscopy': (_center, _unit, _name, box) => box.min.x > 32,
  capnometer: ({ x }) => x < 13,
  'insulin-pump': ({ x, z }) => x > -7 && x < 30 && z > -27 && z < 34,
  aed: (_center, _unit, _name, box) => box.max.x < 68,
  'act-meter': ({ x, z }) => x < 59 && z < 30,
  'infusion-pump': ({ x, y, z }) => y > 261 && y < 420 && x > -85 && x < 45 && z > 12,
  'pulse-oximeter': ({ x, y, z }) => z <= 54 && !(z > 39 && x < 0 && y < 33),
  'patient-monitor': ({ x, y, z }) => x >= -106 && z <= 72 && !(z > 57 && y < (x < 0 ? 20 : 15))
}

export function isolateHousing(mesh: Mesh, device: Device, unit = 0) {
  const name = Array.isArray(mesh.material) ? '' : mesh.material.name
  if (
    name === 'ao_floor_disc' ||
    (device === 'patient-monitor' && /fabric|lining|stitch/.test(name)) ||
    (device === 'infusion-pump' && /line|gray/.test(name))
  ) {
    mesh.visible = false
    return
  }
  const keepPart = _filters[device]
  if (!keepPart) return
  const geometry = mesh.geometry
  const index = geometry.index
  if (!index) return
  const pos = geometry.getAttribute('position')
  const joined = new Map<string, number>()
  const parent = new Uint32Array(pos.count)
  // 法線やUVの継ぎ目では同じ座標に複数の頂点がある。
  for (let i = 0; i < pos.count; i++) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].join(',')
    parent[i] = joined.get(key) ?? i
    if (parent[i] === i) joined.set(key, i)
  }
  function root(i: number) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!
      i = parent[i]!
    }
    return i
  }
  for (let i = 0; i < index.count; i += 3) {
    const first = root(index.getX(i))
    parent[root(index.getX(i + 1))] = first
    parent[root(index.getX(i + 2))] = first
  }
  const point = new Vector3()
  const parts = new Map<number, Box3>()
  for (let i = 0; i < pos.count; i++) {
    const key = root(i)
    const box = parts.get(key) ?? new Box3()
    box.expandByPoint(point.fromBufferAttribute(pos, i))
    parts.set(key, box)
  }
  const keep = new Set<number>()
  for (const [key, box] of parts) {
    box.min.multiplyScalar(1000)
    box.max.multiplyScalar(1000)
    if (keepPart(box.getCenter(point), unit, name, box)) keep.add(key)
  }
  // 各機器の操作面を正面に向ける。外装の投影にもこの向きを使う。
  if (device === 'thermometer') {
    if (!unit) geometry.rotateX(0.45)
    else geometry.rotateY(unit === 1 ? -0.54 : 0.81)
  }
  if (device === 'surgical-robot' && unit) geometry.rotateY(unit === 1 ? -0.16 : 0.17)
  if ((device === 'nerve-monitor' || device === 'continuous-eeg') && unit)
    geometry.rotateX(Math.PI / 2)
  if (['act-meter', 'blood-glucose-meter', 'insulin-pump'].includes(device))
    geometry.rotateX(Math.PI / 2)
  if (keep.size === parts.size) return
  const selected: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    if (keep.has(root(index.getX(i))))
      selected.push(index.getX(i), index.getX(i + 1), index.getX(i + 2))
  }
  geometry.setIndex(new BufferAttribute(new Uint32Array(selected), 1))
  mesh.visible = selected.length > 0
}
