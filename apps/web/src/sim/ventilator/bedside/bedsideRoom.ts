import { contactShadow } from '@/sim/ventilator/bedside/contactShadow'
import {
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  PlaneGeometry,
  PointLight,
  type Scene
} from 'three'
import { buildWindow, ceilingRail } from '@/sim/ventilator/bedside/daylight'
import { buildHeadwall } from '@/sim/ventilator/bedside/headwall'
import { infusionStand } from '@/sim/ventilator/bedside/infusionStand'
import { chrome, seam, shell, station } from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'
import { joinStatic } from '@/sim/ventilator/bedside/staticParts'

/** 陰影の下地と、窓側からの光。固定物の影は回路の交換・コンテキスト復帰時に更新。 */
export function buildBedsideRoom(kit: Kit, scene: Scene) {
  scene.background = new Color(0xdce6ed)
  scene.add(new HemisphereLight(0xeef6ff, 0x9b8976, 0.68))
  const key = new DirectionalLight(0xfff6e9, 3.6)
  key.position.set(-3.5, 3.65, 1.47)
  key.target.position.set(0.28, 0.58, -0.22)
  key.castShadow = true
  const shadow = key.shadow
  const size = kit.lite ? 1024 : 3072
  shadow.mapSize.set(size, size)
  Object.assign(shadow.camera, { left: -2.55, right: 2.55, top: 2.5, bottom: -2.5, far: 12 })
  shadow.camera.updateProjectionMatrix()
  shadow.normalBias = 0.003
  shadow.bias = -0.00012
  shadow.radius = kit.lite ? 3 : 8
  shadow.intensity = 0.94
  shadow.autoUpdate = false
  shadow.needsUpdate = true
  const fill = new DirectionalLight(0xdaf3ff, 1.25)
  fill.position.set(1.25, 2.5, -1.85)
  scene.add(key, key.target, fill)
  // ヘッドウォールの間接照明。壁際の明るさは距離とともに落とす。
  const lamp = new PointLight(0xffefd1, 0.47, 1.74, 2)
  lamp.position.set(-0.04, 1.56, -0.94)
  scene.add(lamp)

  kit.box(
    [9, 0.04, 9],
    [0, -0.02, 0],
    { color: 0xbac6c8, roughness: 0.37, surface: 'vinyl' },
    scene
  ).receiveShadow = true
  contactShadow(kit, scene, [0, 0.0006, 0], 2.18, 4.15, 0.47)
  contactShadow(kit, scene, [-0.975, 0.0006, 0.045], 1.48, 1.28, 0.41)
  contactShadow(kit, scene, [0.895, 0.0006, -0.29], 1.47, 1.5, 0.41)
  const room = new Group()
  scene.add(room)
  const wall = { color: 0xd5deda, roughness: 0.86 }
  kit.box([8, 1.715, 0.04], [0, 0.8575, -1.37], wall, room)
  kit.box([8, 1.72, 0.04], [0, 3.44, -1.37], wall, room)
  for (const side of [-1, 1]) kit.box([2.3, 0.87, 0.04], [side * 2.85, 2.145, -1.37], wall, room)
  kit.box([6, 0.084, 0.018], [0, 0.042, -1.339], seam, room)
  for (const side of [-1, 1]) {
    kit.box([0.034, 3.4, 5.6], [side * 2.05, 1.7, 1.44], wall, room)
    kit.box([0.018, 0.09, 5.6], [side * 2.03, 0.045, 1.44], seam, room)
    _curtain(kit, room, side)
  }
  for (let i = -3; i < 4; i++) {
    const x = i * 0.521
    kit.box(
      [0.519, 1.156, 0.024],
      [x, 1.054, -1.338],
      { color: i % 2 === 0 ? 0xc8ad8d : 0xd8bc99, surface: 'oak' },
      room
    )
    kit.box([0.519, 0.41, 0.02], [x, 0.689, -1.322], { color: 0xabb7b9 }, room)
  }
  for (const y of [0.485, 0.89, 1.632]) kit.box([3.65, 0.025, 0.046], [0, y, -1.311], chrome, room)
  kit.box([4.08, 0.22, 0.32], [0, 2.819, -1.245], shell, room)
  kit.box([3.67, 0.093, 0.012], [0, 2.782, -1.079], seam, room)
  for (let i = 0; i < 6; i++)
    kit.box([3.65, 0.006, 0.018], [0, 2.748 + i * 0.013, -1.071], shell, room)
  kit.box([3.6, 0.025, 0.067], [0, 2.694, -1.139], { color: 0xfff2e1, emissive: 0xffefd3 }, room)
  kit.box([3.45, 0.018, 0.053], [0, 1.618, -1.287], { color: 0xfffdf8, emissive: 0xfff8dd }, room)
  buildWindow(kit, room)
  ceilingRail(kit, room)
  buildHeadwall(kit, room)
  const infusionOutlet = infusionStand(kit, room)
  joinStatic(kit, room)
  // 左の採光を側壁とカーテンの裏で遮らない。
  const walls = kit.material(wall)
  room.traverse(part => {
    if (part instanceof Mesh && (part.material === walls || part.material.side === DoubleSide))
      part.castShadow = false
  })
  return { key, infusionOutlet }
}

function _curtain(kit: Kit, parent: Group, side: number) {
  const g = station(parent, [1.766 * side, 0, -0.67], side * 0.19)
  const geo = new PlaneGeometry(1.49, 2.44, kit.lite ? 92 : 180, kit.lite ? 10 : 24)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i)
    const y = pos.getY(i)
    const phase = u * 47 + 0.64 * Math.sin(3.2 * u + y) + 0.29 * y
    const fold = (0.067 * Math.sin(phase) + 0.009 * Math.cos(phase * 2)) * (1.1 - y * 0.18)
    pos.setXYZ(i, fold, y + 1.34 + 0.008 * Math.cos(phase), u)
  }
  geo.computeVertexNormals()
  const curtain = kit.ownMaterial({ color: 0x99bdc6, roughness: 1, surface: 'curtain' })
  curtain.side = DoubleSide
  kit.mesh(geo, curtain, g)
  kit.cylinder(0.014, 1.8, [0, 2.606, 0.089], chrome, g).rotation.x = Math.PI / 2
  for (let i = 0; i < 11; i++) kit.torus(0.033, 0.003, [0, 2.583, i * 0.136 - 0.69], shell, g)
}
