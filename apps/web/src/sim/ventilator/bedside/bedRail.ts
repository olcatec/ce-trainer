import { ExtrudeGeometry, Path, Shape, type Object3D } from 'three'
import { chrome, rubber, seam, shell, station, teal } from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'

/** 前後に分かれた成形樹脂の柵。握り穴も外周と同じ丸面を取る。 */
function _panel(kit: Kit) {
  const panel = new Shape()
  panel.moveTo(-0.32, -0.114)
  panel.lineTo(0.32, -0.114)
  panel.quadraticCurveTo(0.377, -0.114, 0.377, -0.059)
  panel.bezierCurveTo(0.377, 0.047, 0.361, 0.144, 0.284, 0.148)
  panel.quadraticCurveTo(0, 0.16, -0.284, 0.148)
  panel.bezierCurveTo(-0.361, 0.144, -0.377, 0.047, -0.377, -0.059)
  panel.quadraticCurveTo(-0.377, -0.114, -0.32, -0.114)
  for (const x of [-0.181, 0.181]) {
    const slot = new Path()
    slot.moveTo(x - 0.086, 0.026)
    slot.bezierCurveTo(x - 0.158, 0.026, x - 0.148, 0.122, x - 0.082, 0.122)
    slot.lineTo(x + 0.082, 0.122)
    slot.bezierCurveTo(x + 0.148, 0.122, x + 0.158, 0.026, x + 0.086, 0.026)
    slot.closePath()
    panel.holes.push(slot)
  }
  const geo = new ExtrudeGeometry(panel, {
    depth: 0.034,
    curveSegments: kit.lite ? 5 : 12,
    bevelThickness: 0.013,
    bevelSize: 0.012,
    bevelSegments: kit.lite ? 2 : 5
  })
  geo.translate(0, 0, -0.017)
  return geo
}

export function buildRail(kit: Kit, parent: Object3D, side: number) {
  for (const z of [-0.428, 0.503]) {
    const back = z < 0
    const y = back ? 0.73 : 0.638
    const g = station(parent, [side * 0.487, y, z], (side * Math.PI) / 2)
    g.rotation.order = 'YXZ'
    if (back) g.rotation.z = side * 0.175
    kit.mesh(_panel(kit), shell, g)
    for (const sign of [-1, 1]) {
      kit.roundedBox([0.646, 0.092, 0.014], [0, -0.046, sign * 0.03], 0.007, seam, g)
      kit.roundedBox(
        [0.63, 0.079, 0.015],
        [0, -0.046, sign * 0.031],
        0.007,
        { color: 0xc5af94, roughness: 0.56, surface: 'oak' },
        g
      )
      if (back) {
        kit.roundedBox([0.215, 0.075, 0.02], [0, -0.045, sign * 0.036], 0.01, rubber, g)
        for (let k = -2; k <= 2; k++) {
          kit.roundedBox(
            [0.032, 0.035, 0.006],
            [k * 0.039, -0.045, sign * 0.048],
            0.003,
            k === 0 ? teal : shell,
            g
          )
        }
      }
    }
    for (const dx of [-0.259, 0.259]) {
      const height = y - 0.455 + (back ? dx * side * 0.173 : 0)
      kit.roundedBox(
        [0.03, height, 0.061],
        [side * 0.485, 0.45 + height / 2, z - dx * side],
        0.01,
        chrome,
        parent
      )
      kit.roundedBox(
        [0.06, 0.061, 0.105],
        [side * 0.482, 0.46, z - dx * side],
        0.013,
        rubber,
        parent
      )
    }
    kit.roundedBox([0.145, 0.027, 0.048], [0, -0.129, 0.004], 0.012, teal, g)
  }
}
