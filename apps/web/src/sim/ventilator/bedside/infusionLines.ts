/** 点滴台側の集合部と、そこから枕元の継手までの延長チューブ。座標の単位は m。 */
import { Vector3, type Object3D } from 'three'
import { disc, rubber, seam, shell, station, teal } from '@/sim/ventilator/bedside/equipment'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

export const linePlastic = { color: 0x99c9d7, roughness: 0.26 }
export const cvJoint: Vec3 = [0.145, 0.09, -0.667]
const _sleeves = [teal, { color: 0x5089c7 }, { color: 0xf3b248 }, teal] as const
type _FourLines = readonly [Vec3, Vec3, Vec3, Vec3]
const _loops: _FourLines = [
  [-0.205, 0.719, 0.19],
  [-0.164, 0.755, 0.165],
  [-0.128, 0.698, 0.107],
  [0.14, 0.642, 0.095]
]

/** それぞれの送液口から独立した枝を引き、患者側の出口だけを場面の座標で返す。 */
export function infusionManifold(kit: Kit, pole: Object3D, sources: _FourLines): Vec3 {
  const block = station(pole, [-0.07, 0.881, 0.081])
  kit.roundedBox([0.061, 0.037, 0.063], [0.07, 0, -0.081], 0.007, rubber, block)
  kit.roundedBox([0.107, 0.016, 0.073], [0.032, 0, -0.039], 0.005, seam, block)
  kit.roundedBox([0.124, 0.023, 0.021], [0, 0, 0], 0.005, shell, block)
  for (const i of [0, 1, 2, 3] as const) {
    const from = sources[i]
    const x = (i - 1.5) * 0.029
    const color = _sleeves[i]
    const socket = station(block, [x, 0, 0])
    socket.name = 'infusion-inlet'
    disc(kit, socket, [0, 0, 0.012], 0.01, 0.012, teal)
    kit.roundedBox([0.019, 0.005, 0.006], [0, 0, 0.019], 0.002, shell, socket).rotation.z = 0.85
    kit.cylinder(0.005, 0.023, [0, -0.014, 0], shell, socket)
    kit.cylinder(0.006, 0.008, [0, -0.021, 0], color, socket)
    const loop = _loops[i]
    const side = Math.sign(loop[0])
    const end = socket.position.x + block.position.x
    const next: Vec3 =
      i < 2 ? [-0.149, from[1] - 0.007, from[2] + 0.011] : [side * 0.142, from[1] - 0.039, 0.119]
    kit.cable(
      [
        from,
        next,
        [loop[0] + side * 0.015, (from[1] + loop[1]) / 2, loop[2]],
        loop,
        [(loop[0] + end) / 2, loop[1] - 0.048, 0.105],
        [end, 0.806, 0.081],
        [end, 0.857, 0.081]
      ],
      0.0026,
      i < 2 ? linePlastic : shell,
      pole
    ).name = 'pump-line'
  }
  kit.cylinder(0.006, 0.022, [-0.071, 0, 0], teal, block).rotation.z = Math.PI / 2
  kit.cylinder(0.005, 0.012, [-0.083, 0, 0], shell, block).rotation.z = Math.PI / 2
  return block.localToWorld(new Vector3(-0.088, 0, 0)).toArray()
}

/** 呼吸器の後ろを通り、柵の上から枕に沿わせる。継手と同じ背もたれの座標で終える。 */
export function patientLine(kit: Kit, back: Object3D, outlet: Vec3) {
  const local = (p: Vec3) => back.worldToLocal(new Vector3(...p)).toArray()
  const [x, y, z] = outlet
  const points: Vec3[] = [
    outlet,
    [x - 0.041, y - 0.005, z - 0.022],
    [1.197, 0.827, -0.483],
    [1.134, 0.735, -0.599],
    [0.956, 0.599, -0.656],
    [0.791, 0.665, -0.636],
    [0.635, 0.81, -0.592],
    [0.542, 0.899, -0.552],
    [0.505, 0.919, -0.538],
    [0.487, 0.919, -0.535],
    [0.45, 0.916, -0.535]
  ]
  const pillow: Vec3 = [0.182, 0.078, -0.677]
  kit.cable(
    [
      ...points.map(local),
      [0.338, 0.006, -0.671],
      [0.302, 0.012, -0.675],
      [0.263, 0.034, -0.667],
      [0.218, 0.063, -0.68],
      pillow,
      cvJoint
    ],
    0.0031,
    linePlastic,
    back
  ).name = 'cv-extension'
  const hub = station(back, cvJoint)
  // 首側の管が継手の側面を横切らないよう、差込口を可動区間の終点に合わせる。
  const direction = new Vector3(...pillow).sub(hub.position).normalize()
  hub.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), direction)
  hub.translateX(0.011)
  kit.cylinder(0.005, 0.024, [0, 0, 0], shell, hub).rotation.z = Math.PI / 2
  kit.cylinder(0.006, 0.011, [0.001, 0, 0], teal, hub).rotation.z = Math.PI / 2
  if (!kit.lite)
    for (const x of [-0.01, 0.01])
      kit.cylinder(0.0055, 0.002, [x, 0, 0], seam, hub).rotation.z = Math.PI / 2
}
