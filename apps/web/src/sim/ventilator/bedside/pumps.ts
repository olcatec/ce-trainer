import type { Object3D } from 'three'
import {
  disc,
  graphite,
  led,
  rubber,
  seam,
  shell,
  station,
  teal
} from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'

/** 上から輸液ポンプ 2 台、シリンジポンプ 2 台。バッグと同じポールの座標を使う。 */
export function mountPumps(kit: Kit, pole: Object3D) {
  _infusionPump(kit, pole, 1.414, 1)
  _infusionPump(kit, pole, 1.274, -1)
  _syringePump(kit, pole, 1.145)
  _syringePump(kit, pole, 1.037)
  kit.roundedBox([0.062, 0.024, 0.048], [0, 0.818, 0], 0.007, rubber, pole)
  kit.roundedBox([0.061, 0.024, 0.048], [0, 0.741, 0], 0.007, rubber, pole)
}

function _infusionPump(kit: Kit, pole: Object3D, y: number, side: number) {
  const g = station(pole, [0, y, 0])
  g.name = 'infusion-pump'
  kit.roundedBox([0.064, 0.052, 0.063], [0, 0, 0], 0.006, rubber, g)
  const x = side * 0.094
  const bag = side * 0.139
  kit.tube(
    [
      [bag * 0.92, 1.541 - y, 0],
      [bag * 0.92, 1.522 - y, 0.016],
      [side === 1 ? 0.112 : -0.151, (1.489 - y) * 0.67 + 0.042, 0.062],
      [x, 0.077, 0.096],
      [x, 0.055, 0.096]
    ],
    0.0028,
    shell,
    g
  )
  for (const sign of [-1, 1]) kit.cylinder(0.006, 0.013, [x, sign * 0.061, 0.096], seam, g)
  kit.tube(
    [
      [x, -0.059, 0.096],
      [side * 0.141, -0.085, 0.105],
      [side * 0.163, -0.282, 0.124],
      [side * 0.148, 0.681 - y, 0.115],
      [side * 0.046, 0.623 - y, 0.039],
      [side * 0.016, 0.741 - y, 0.024]
    ],
    0.0027,
    shell,
    g
  )
  kit.roundedBox([0.24, 0.117, 0.12], [0, 0, 0.07], 0.012, shell, g)
  kit.roundedBox([0.233, 0.108, 0.012], [0, 0, 0.126], 0.005, seam, g)
  kit.roundedBox([0.23, 0.105, 0.013], [0, 0, 0.127], 0.006, shell, g)
  kit.roundedBox([0.131, 0.093, 0.012], [-0.041, 0, 0.131], 0.005, rubber, g)
  kit.box([0.096, 0.032, 0.007], [-0.041, 0.015, 0.139], graphite, g)
  // ポンプの通電表示とインジケーター。投与量を示す架空の数値は作らない。
  for (let i = 0; i < 8; i++)
    kit.box([0.006, 0.005, 0.002], [-0.079 + i * 0.009, 0.021, 0.144], i < 5 ? led : rubber, g)
  kit.box([0.04, 0.003, 0.002], [-0.062, 0.01, 0.144], shell, g)
  kit.box([0.018, 0.003, 0.002], [-0.024, 0.01, 0.144], seam, g)
  for (let k = 0; k < 4; k++)
    kit.box([0.013, 0.009, 0.006], [-0.079 + k * 0.024, -0.026, 0.14], k === 0 ? led : seam, g)
  kit.box([0.002, 0.101, 0.001], [0.033, 0, 0.134], seam, g)
  kit.box([0.061, 0.004, 0.001], [0.073, -0.038, 0.134], seam, g)
  kit.box([0.054, 0.005, 0.001], [0.073, 0.038, 0.134], teal, g)
  disc(kit, g, [0.072, 0, 0.134], 0.026, 0.016, teal)
  disc(kit, g, [0.072, 0, 0.145], 0.019, 0.011, shell)
  if (!kit.lite) {
    for (let i = 0; i < 21; i++) {
      const a = (i * Math.PI * 2) / 21
      kit.box(
        [0.002, 0.003, 0.01],
        [0.072 + 0.024 * Math.cos(a), 0.024 * Math.sin(a), 0.138],
        rubber,
        g
      ).rotation.z = a
    }
    kit.box([0.003, 0.008, 0.001], [0.072, 0.011, 0.151], rubber, g)
  }
}
/** 輸液ポンプと同じポールに固定したシリンジポンプ。 */
function _syringePump(kit: Kit, parent: Object3D, y: number) {
  const g = station(parent, [0, y, 0.083])
  g.name = 'syringe-pump'
  kit.roundedBox([0.258, 0.092, 0.133], [0, 0, 0], 0.011, shell, g)
  kit.roundedBox([0.074, 0.049, 0.055], [0, 0, -0.079], 0.006, rubber, g)
  kit.roundedBox([0.228, 0.036, 0.009], [0, 0.017, 0.068], 0.004, rubber, g)
  kit.box([0.077, 0.029, 0.006], [0.041, 0.017, 0.073], graphite, g)
  kit.box([0.036, 0.005, 0.002], [0.031, 0.021, 0.077], led, g)
  for (let i = 0; i < 5; i++)
    kit.box([0.013, 0.013, 0.005], [-0.093 + i * 0.021, 0.017, 0.074], i === 0 ? teal : shell, g)
  disc(kit, g, [0.099, 0.017, 0.077], 0.015, 0.016, seam)
  kit.box([0.237, 0.031, 0.019], [0, -0.021, 0.063], seam, g)
  kit.cylinder(
    0.013,
    0.112,
    [-0.039, -0.02, 0.087],
    { color: 0xc0e2e8, roughness: 0.22 },
    g
  ).rotation.z = Math.PI / 2
  kit.cylinder(0.0137, 0.008, [-0.013, -0.02, 0.087], graphite, g).rotation.z = Math.PI / 2
  kit.cylinder(0.004, 0.017, [-0.098, -0.02, 0.087], seam, g).rotation.z = Math.PI / 2
  kit.box([0.071, 0.007, 0.003], [0.046, 0.009, 0.077], seam, g)
  kit.cylinder(0.006, 0.093, [0.058, -0.02, 0.087], shell, g).rotation.z = Math.PI / 2
  for (const x of [-0.041, 0.013, 0.092]) {
    kit.roundedBox([0.013, 0.037, 0.045], [x, -0.019, 0.088], 0.004, x === 0.013 ? teal : shell, g)
  }
  if (!kit.lite)
    for (let i = 0; i < 8; i++) {
      kit.box([0.001, 0.005, 0.001], [-0.086 + i * 0.004, -0.02, 0.1], rubber, g)
    }
  kit.tube(
    [
      [-0.096, -0.02, 0.087],
      [-0.153, -0.027, 0.106],
      [-0.195, -0.241, 0.11],
      [-0.138, -0.432, 0.012],
      [-0.015, 0.818 - y, 0.02]
    ],
    0.0025,
    shell,
    g
  )
}
