/** 首元の被覆と CV コネクタ。固定部を頭部に追従させ、枕側の継手までを伸縮させる。 */
import { Float32BufferAttribute, PlaneGeometry, Vector3, type Object3D } from 'three'
import { shell, station, teal } from '@/sim/ventilator/bedside/equipment'
import { cvJoint, linePlastic } from '@/sim/ventilator/bedside/infusionLines'
import type { Kit } from '@/sim/ventilator/bedside/kit'

// 各 GLB の首の曲面に沿った背もたれからの高さ(mm)。頭を正面に向けた姿勢で採寸。
const _heights = {
  male: [
    [136, 133, 129, 115, 99],
    [130, 127, 119, 106, 93],
    [125, 120, 110, 98, 88],
    [117, 111, 99, 89, 83]
  ],
  female: [
    [145, 140, 135, 125, 107],
    [137, 133, 128, 116, 102],
    [132, 128, 119, 109, 99],
    [125, 120, 111, 102, 96]
  ]
} as const

export function cvDressing(kit: Kit, back: Object3D, head: Object3D, sex: 'male' | 'female') {
  const anchor = station(back, [0, 0, 0])
  const skin = _heights[sex]
  const geometry = new PlaneGeometry(1, 1, 4, 3)
  const positions = geometry.getAttribute('position')
  const colors = []
  for (const [row, samples] of skin.entries()) {
    for (const [col, height] of samples.entries()) {
      const rim = row === 0 || row === 3 || col === 0 || col === 4
      colors.push(...(rim ? [1, 1, 1] : [0.83, 0.68, 0.54]))
      positions.setXYZ(
        row * 5 + col,
        0.032 + 0.004 * col,
        (row === 0 ? 0.004 : 0.003) + height / 1000,
        -0.612 + 0.01 * row
      )
    }
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  const film = kit.ownMaterial({ color: 0xf6f9f5, roughness: 0.29, opacity: 0.87 })
  film.vertexColors = true
  kit.mesh(geometry, film, anchor)
  // 背もたれの -Z が頭側。刺入部から首に沿って頭側へ出し、顎の手前で枕側に曲げる。
  const y = skin[2][2] / 1000 + 0.004
  const end = new Vector3(0.079, y + 0.006, -0.645)
  kit.tube(
    [
      [0.04, y - 0.003, -0.592],
      [0.041, y + 0.008, -0.602],
      [0.044, y + 0.013, -0.612],
      [0.047, y + 0.014, -0.622],
      [0.053, y + 0.014, -0.631],
      [0.064, y + 0.012, -0.639],
      end.toArray()
    ],
    0.0022,
    shell,
    anchor
  ).name = 'cv-catheter'
  const clasp = station(anchor, [0.044, y + 0.013, -0.612], 1.3)
  kit.roundedBox([0.013, 0.004, 0.014], [0, 0, 0], 0.002, shell, clasp)
  kit.roundedBox([0.009, 0.005, 0.006], [0, 0.001, 0], 0.001, teal, clasp)
  kit.sphere(0.003, end.toArray(), shell, anchor).name = 'cv-hub'
  anchor.name = 'cv-dressing'
  head.attach(anchor)

  // 頭部の回旋で変わるのは短い区間だけ。毎フレーム形状を作り直さない。
  const tube = kit.cylinder(0.0026, 1, [0, 0, 0], linePlastic, back)
  tube.name = 'cv-tail'
  const joint = new Vector3(...cvJoint)
  const start = new Vector3()
  const axis = new Vector3(0, 1, 0)
  const update = () => {
    back.worldToLocal(anchor.localToWorld(start.copy(end)))
    tube.position.copy(start).lerp(joint, 0.5)
    tube.scale.y = start.distanceTo(joint)
    tube.quaternion.setFromUnitVectors(axis, start.sub(joint).normalize())
  }
  update()
  return update
}
