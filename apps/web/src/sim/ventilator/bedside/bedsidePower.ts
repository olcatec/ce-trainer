/** 電源コード。機器側は各筐体の背面座標、壁側はコンセント表面の座標を使う。 */
import { Vector3, type Object3D } from 'three'
import type { View } from '@/sim/ventilator/types'
import {
  disc,
  graphite,
  rubber,
  seam,
  shell,
  station,
  teal
} from '@/sim/ventilator/bedside/equipment'
import { bedsideEntries } from '@/sim/ventilator/bedside/inspection'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

export const headwallOrigin: Vec3 = [0, 1.34, -1.291]
export const ventOutletX = 0.409
export const rackOutletX = 1.298
export const emergencyRed = { color: 0xc95249, roughness: 0.46 }
const _wallZ = headwallOrigin[2] + 0.072
const _wireZ = _wallZ + 0.033
const _dropY = headwallOrigin[1] - 0.096
const _cord = { color: 0x223143, roughness: 0.51 }

function _plug(kit: Kit, parent: Object3D, x: number, y: number) {
  const plug = station(parent, [x, y, _wallZ])
  disc(kit, plug, [0, -0.003, 0.005], 0.022, 0.012, graphite)
  kit.roundedBox([0.038, 0.041, 0.037], [0, -0.002, 0.025], 0.008, rubber, plug)
  kit.roundedBox([0.031, 0.035, 0.008], [0, -0.002, 0.042], 0.004, _cord, plug)
  kit.box([0.02, 0.004, 0.002], [0, 0.006, 0.046], teal, plug)
  kit.cylinder(0.007, 0.025, [0, -0.032, 0.033], _cord, plug, 0.011)
  if (!kit.lite)
    for (let i = 0; i < 4; i++)
      kit.cylinder(0.0098 - i * 0.0006, 0.002, [0, -0.028 - i * 0.004, 0.033], rubber, plug)
  return plug
}

type _Connection = 'unchecked' | 'normal' | 'general' | 'reconnected'

function _connection(view: View | null): _Connection {
  let state: _Connection = 'unchecked'
  for (const entry of bedsideEntries(view)) {
    if (entry.site !== 'gas_supply') continue
    if (entry.type === 'inspect') {
      if (entry.status === 'non_emergency_outlet') state = 'general'
      else if (state === 'unchecked') state = 'normal'
    } else if (entry.changed && state === 'general') state = 'reconnected'
  }
  return state
}

/** 点検が済むまでは差込口を中立色にして、電源の問題を先に明かさない。 */
export function ventPlug(kit: Kit, parent: Object3D) {
  const x = ventOutletX
  const y = headwallOrigin[1]
  const plate = kit.roundedBox(
    [0.082, 0.046, 0.001],
    [x, y - 0.025, _wallZ + 0.00025],
    0.0004,
    seam,
    parent
  )
  plate.name = 'vent-outlet-mark'
  const plug = _plug(kit, parent, x, y - 0.025)
  plug.name = 'vent-plug'
  const tail = kit.cylinder(0.0057, 1, [x, 0, _wireZ], _cord, parent)
  tail.name = 'vent-power-tail'
  let previous: _Connection | undefined
  return (view: View | null) => {
    const state = _connection(view)
    if (previous === state) return
    previous = state
    // 点検では差込口の色だけを見せ、実際に直したときだけプラグを移す。
    plate.material = kit.material(state === 'unchecked' ? seam : emergencyRed)
    plate.position.y = y + (state === 'general' || state === 'reconnected' ? 0.025 : -0.025)
    plug.position.y = y + (state === 'reconnected' ? 0.025 : -0.025)
    const top = plug.position.y - 0.04
    tail.scale.y = top - _dropY + 0.002
    tail.position.y = (top + _dropY) / 2
  }
}

/** 背面の差込口と抜け止め。コードの中心線は同じ端点から始める。 */
function _inlet(kit: Kit, frame: Object3D, at: Vec3, room: Object3D) {
  const port = station(frame, at)
  port.name = 'power-inlet'
  kit.roundedBox([0.048, 0.037, 0.009], [0, 0, -0.003], 0.004, graphite, port)
  kit.roundedBox([0.033, 0.024, 0.036], [0, 0, -0.02], 0.005, rubber, port)
  disc(kit, port, [0, 0, -0.047], 0.009, 0.028, _cord)
  const point = room.worldToLocal(port.localToWorld(new Vector3(0, 0, -0.059)))
  return point.toArray()
}

export function ventilatorCord(kit: Kit, room: Object3D, device: Object3D, nppv: boolean) {
  const start = _inlet(kit, device, [-0.122, nppv ? 0.953 : 0.885, nppv ? -0.21 : -0.17], room)
  const x = ventOutletX
  kit.cable(
    [
      start,
      [start[0] + 0.013, start[1] - 0.009, start[2] - 0.058],
      [0.758, 0.641, -0.778],
      [0.696, 0.491, -0.975],
      [0.564, 0.547, -1.123],
      [0.44, 0.898, -1.153],
      [x, 1.17, _wireZ + 0.005],
      [x, _dropY, _wireZ]
    ],
    0.0057,
    _cord,
    room
  ).name = 'vent-power'
}

/** ラック背面の給電レール。4 台には独立した接点を設け、壁までは 1 本。 */
export function rackCord(kit: Kit, room: Object3D, pole: Object3D, heights: readonly number[]) {
  const rail = station(pole, [0.058, 0, -0.039])
  kit.roundedBox([0.075, 0.496, 0.047], [0, 1.218, 0], 0.009, rubber, rail)
  kit.roundedBox([0.061, 0.486, 0.007], [0, 1.218, -0.021], 0.003, shell, rail)
  for (const y of heights) {
    const contact = station(rail, [0, y, 0])
    contact.name = 'rack-contact'
    kit.roundedBox([0.063, 0.049, 0.047], [0, 0, 0.039], 0.005, graphite, contact)
    kit.box([0.042, 0.004, 0.003], [0, 0, -0.025], teal, contact)
  }
  const start = _inlet(kit, rail, [0, 1.002, -0.024], room)
  const x = rackOutletX
  const y = headwallOrigin[1] - 0.025
  _plug(kit, room, x, y).name = 'rack-plug'
  kit.cable(
    [
      start,
      [start[0] + 0.019, 0.979, start[2] - 0.056],
      [1.566, 0.678, -0.64],
      [1.484, 0.472, -0.868],
      [1.361, 0.639, -1.078],
      [x + 0.005, 1.118, -1.174],
      [x, y - 0.04, _wireZ]
    ],
    0.0057,
    _cord,
    room
  ).name = 'rack-power'
}
