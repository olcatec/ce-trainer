import type { Object3D } from 'three'
import {
  chrome,
  disc,
  graphite,
  rubber,
  seam,
  shell,
  station,
  teal
} from '@/sim/ventilator/bedside/equipment'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'

/** ヘッドウォールのレールに掛けたボトルラックと、モニタ背面の配線。 */
export function wallSupplies(kit: Kit, headwall: Object3D) {
  const rack = station(headwall, [-0.171, -0.219, 0.11], 0)
  for (const x of [-0.073, 0.073]) {
    kit.roundedBox([0.022, 0.049, 0.038], [x, -0.018, -0.084], 0.004, rubber, rack)
    kit.tube(
      [
        [x, 0.019, -0.088],
        [x, 0.022, -0.067],
        [x, -0.092, -0.061],
        [x, -0.094, 0.046],
        [x, -0.027, 0.056]
      ],
      0.004,
      chrome,
      rack
    )
  }
  for (const y of [-0.024, -0.081]) {
    const rail: Vec3[] = [
      [-0.099, y, -0.06],
      [-0.11, y, -0.051],
      [-0.108, y, 0.043],
      [-0.1, y, 0.052],
      [0.1, y, 0.052],
      [0.108, y, 0.043],
      [0.11, y, -0.051],
      [0.099, y, -0.06],
      [-0.099, y, -0.06]
    ]
    kit.tube(rail, 0.004, chrome, rack)
  }
  kit.box([0.201, 0.005, 0.099], [0, -0.094, -0.003], seam, rack)
  for (const side of [-1, 1]) {
    const h = side === 1 ? 0.014 : 0
    const item = station(rack, [0.052 * side, h, -0.006], 0.17 * side)
    kit.roundedBox([0.084, 0.126 + h * 2, 0.082], [0, -0.027, 0], 0.016, shell, item)
    kit.cylinder(0.032, 0.018, [0, 0.039 + h, 0], shell, item, 0.018)
    kit.cylinder(0.021, 0.018, [0, 0.053 + h, 0], side === 1 ? teal : shell, item)
    kit.cylinder(0.006, 0.031, [0, 0.072 + h, 0], shell, item)
    kit.roundedBox([0.06, 0.01, 0.016], [0.016, 0.086 + h, 0], 0.004, shell, item)
    kit.box([0.068, 0.054, 0.002], [0, -0.007, 0.041], { color: 0xcddde4 }, item)
    kit.box([0.069, 0.013, 0.002], [0, 0.014, 0.042], side === 1 ? teal : { color: 0xd4a455 }, item)
    if (!kit.lite)
      for (let k = 0; k < 4; k++)
        kit.box([k === 3 ? 0.03 : 0.05, 0.002, 0.002], [0, 0.004 - k * 0.008, 0.042], rubber, item)
  }
  _cables(kit, headwall)
}

function _cables(kit: Kit, headwall: Object3D) {
  const hook = station(headwall, [-0.839, -0.235, 0.146])
  kit.roundedBox([0.068, 0.052, 0.041], [0, 0, -0.119], 0.008, rubber, hook)
  kit.roundedBox([0.023, 0.018, 0.158], [0, 0, -0.052], 0.007, chrome, hook)
  disc(kit, hook, [0, 0, 0.025], 0.026, 0.018, teal)
  const cable = { color: 0xc8d6dc, roughness: 0.43 }
  for (let i = 0; i < (kit.lite ? 3 : 6); i++) {
    const points: Vec3[] = []
    const a = 0.092 + 0.009 * Math.cos(3 * i)
    const b = 0.129 + 0.024 * Math.sin(4 * i)
    for (let j = 0; j <= 14; j++) {
      const t = (j * Math.PI) / 7
      points.push([
        Math.sin(t) * a + Math.sin(1.5 * t + i) * 0.014,
        b * (Math.cos(t) - 1) + 0.014,
        -0.009 * i + Math.sin(2 * t + i) * 0.009
      ])
    }
    kit.tube(points, 0.0044, i === 0 ? { color: 0x568ab6 } : cable, hook)
  }
  for (const sign of [-1, 1]) {
    const x = sign * 0.12
    kit.tube(
      [
        [0, 0.012, -0.03],
        [x, -0.12, -0.01],
        [x + 0.088, -0.353, 0.021],
        [x + 0.196, -0.325, 0.033],
        [0.234 + sign * 0.02, -0.067, 0.061],
        [0.27, 0.227, 0.316]
      ],
      0.005,
      sign === 1 ? graphite : cable,
      hook
    )
  }
  for (const x of [-1.074, -0.952]) {
    disc(kit, headwall, [x, 0, 0.093], 0.029, 0.05, rubber)
    disc(kit, headwall, [x, 0, 0.116], 0.015, 0.043, graphite)
    kit.tube(
      [
        [x, 0, 0.135],
        [x, -0.043, 0.17],
        [x - 0.029, -0.462, 0.229],
        [x + 0.034, -0.652, 0.307],
        [-0.868, -0.64, 0.86],
        [-0.941, -0.408, 1.17]
      ],
      0.005,
      graphite,
      headwall
    )
  }
}
