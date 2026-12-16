/** 生体情報モニタ、壁から張り出す支持アーム、ベッドへ下りる測定ケーブル。 */
import { Vector3, type Object3D } from 'three'
import type { DeviceDisplay } from '@/sim/ventilator/bedside/deviceDisplay'
import {
  chrome,
  consoleHead,
  graphite,
  rubber,
  seam,
  shell,
  station,
  teal
} from '@/sim/ventilator/bedside/equipment'
import type { Kit, Vec3 } from '@/sim/ventilator/bedside/kit'
import { joinStatic } from '@/sim/ventilator/bedside/staticParts'

export function buildMonitor(kit: Kit, parent: Object3D, display: DeviceDisplay) {
  const mount = station(parent, [0, 0, 0])
  kit.roundedBox([0.11, 0.63, 0.088], [-0.41, 1.35, -1.219], 0.013, seam, mount)
  kit.roundedBox([0.071, 0.62, 0.077], [-0.41, 1.35, -1.211], 0.006, chrome, mount)
  kit.roundedBox([0.086, 0.099, 0.295], [-0.41, 1.44, -1.047], 0.023, shell, mount)
  kit.cylinder(0.061, 0.131, [-0.41, 1.44, -0.91], rubber, mount)
  const arm = kit.roundedBox([0.082, 0.081, 0.28], [-0.5, 1.44, -0.839], 0.014, shell, mount)
  arm.rotation.y = -0.83
  kit.cylinder(0.051, 0.144, [-0.591, 1.44, -0.755], seam, mount)
  const g = station(mount, [-0.584, 1.45, -0.673], 0.26)
  g.rotation.order = 'YXZ'
  g.rotation.x = -0.076
  consoleHead(kit, g, 0.495, display, true)
  kit.tube(
    [
      [-0.139, 0.162, 0],
      [-0.137, 0.208, 0],
      [-0.105, 0.221, 0],
      [0.106, 0.221, 0],
      [0.137, 0.208, 0],
      [0.139, 0.162, 0]
    ],
    0.012,
    shell,
    g
  )
  kit.cylinder(0.014, 0.18, [0, 0.223, 0], rubber, g).rotation.z = Math.PI / 2
  const colors = [teal, { color: 0xe17760 }, { color: 0x659ed8 }, rubber]
  g.updateWorldMatrix(true, false)
  colors.forEach((look, i) => {
    const y = 0.072 - i * 0.047
    kit.cylinder(0.017, 0.021, [-0.269, y, -0.005], look, g).rotation.z = Math.PI / 2
    kit.cylinder(0.011, 0.028, [-0.28, y, -0.005], shell, g).rotation.z = Math.PI / 2
    const end: Vec3 = [-0.29, y, -0.005]
    const plug = g.worldToLocal(new Vector3(-0.329 + i * 0.012, 0.821, -0.294))
    kit.tube(
      [
        end,
        [-0.322 - i * 0.008, y - 0.012, 0.014],
        [-0.352 - i * 0.011, -0.225, 0.028],
        [-0.312 + i * 0.018, -0.391 - i * 0.04, 0.034 + i * 0.006],
        [-0.16, -0.465 - i * 0.031, 0.096],
        [0.029, -0.44 - i * 0.017, 0.175 + i * 0.007],
        [0.111, -0.508 - i * 0.013, 0.269],
        [plug.x, plug.y, plug.z]
      ],
      0.0039,
      i === 2 ? { color: 0x5777a2 } : i === 1 ? rubber : shell,
      g
    )
  })
  kit.tube(
    [
      [-0.17, -0.125, -0.06],
      [-0.14, -0.282, -0.145],
      [-0.03, -0.295, -0.303],
      [0.095, -0.24, -0.517]
    ],
    0.006,
    graphite,
    g
  )
  joinStatic(kit, mount)
  return mount
}
