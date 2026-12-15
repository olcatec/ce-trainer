import { contactShadow } from '@/sim/ventilator/bedside/contactShadow'
import {
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  PlaneGeometry,
  type Scene
} from 'three'
import { buildHeadwall } from '@/sim/ventilator/bedside/headwall'
import { infusionStand } from '@/sim/ventilator/bedside/infusionStand'
import { chrome, seam, shell, station } from '@/sim/ventilator/bedside/equipment'
import type { Kit } from '@/sim/ventilator/bedside/kit'
import { joinStatic } from '@/sim/ventilator/bedside/staticParts'

/** 陰影の下地と、窓側からの光。固定物の影は回路の交換・コンテキスト復帰時に更新。 */
export function buildBedsideRoom(kit: Kit, scene: Scene): DirectionalLight {
  scene.background = new Color(0xdce6ed)
  scene.add(new HemisphereLight(0xf6fcff, 0xa3988a, 0.73))
  const key = new DirectionalLight(0xffedd6, 2.58)
  key.position.set(-1.95, 4.55, 1.65)
  key.target.position.set(0.28, 0.58, -0.22)
  key.castShadow = true
  const shadow = key.shadow
  shadow.mapSize.set(1536, 1536)
  Object.assign(shadow.camera, { left: -2.55, right: 2.55, top: 2.5, bottom: -2.5, far: 12 })
  shadow.camera.updateProjectionMatrix()
  shadow.normalBias = 0.003
  shadow.bias = -0.00012
  shadow.radius = 5.7
  shadow.intensity = 0.94
  shadow.autoUpdate = false
  shadow.needsUpdate = true
  const fill = new DirectionalLight(0xcceaff, 1.09)
  fill.position.set(1.25, 2.5, -1.85)
  scene.add(key, key.target, fill)

  kit.box([9, 0.04, 9], [0, -0.02, 0], { color: 0x9eb7bf, roughness: 0.43 }, scene).receiveShadow =
    true
  contactShadow(kit, scene, [0, 0.0006, 0], 2.18, 4.15, 0.47)
  contactShadow(kit, scene, [-0.975, 0.0006, 0.045], 1.48, 1.28, 0.41)
  contactShadow(kit, scene, [0.895, 0.0006, -0.29], 1.47, 1.5, 0.41)
  const room = new Group()
  scene.add(room)
  const wall = { color: 0xd5deda, roughness: 0.82 }
  kit.box([8, 3.4, 0.04], [0, 1.7, -1.37], wall, room)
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
      { color: i % 2 === 0 ? 0xcab298 : 0xd4bda3 },
      room
    )
    for (let j = 0; j < 9; j++)
      kit.box(
        [0.001, 1.152, 0.002],
        [x - 0.24 + j * 0.059, 1.054, -1.325],
        { color: 0xbda88f },
        room
      )
    kit.box([0.519, 0.41, 0.02], [x, 0.689, -1.322], { color: 0x73959e }, room)
  }
  for (const y of [0.485, 0.89, 1.632]) kit.box([3.65, 0.025, 0.046], [0, y, -1.311], chrome, room)
  _window(kit, room)
  buildHeadwall(kit, room)
  infusionStand(kit, room)
  joinStatic(kit, room)
  return key
}

function _window(kit: Kit, parent: Group) {
  const g = station(parent, [0, 2.142, -1.312])
  const day = { color: 0xe6f4ff, emissive: 0xb5dfff }
  kit.box([3.42, 0.9, 0.03], [0, 0, 0], day, g)
  for (const y of [-0.443, 0.445]) kit.box([3.53, 0.053, 0.095], [0, y, 0.02], shell, g)
  for (const x of [-1.72, -0.863, 0, 0.863, 1.72]) {
    kit.box([0.042, 0.89, 0.068], [x, 0, 0.021], shell, g)
    kit.box([0.016, 0.89, 0.005], [x + 0.02, 0, 0.054], seam, g)
  }
  kit.roundedBox([3.57, 0.032, 0.17], [0, -0.468, 0.039], 0.005, shell, g)
  for (let i = 0; i < 17; i++) {
    const y = 0.395 - i * 0.042
    kit.box([3.454, 0.005, 0.057], [0, y, 0.074], shell, g).rotation.x = 0.42
  }
  for (const x of [-1.43, -0.57, 0.57, 1.43])
    kit.box([0.003, 0.706, 0.003], [x, 0.058, 0.097], seam, g)
}

function _curtain(kit: Kit, parent: Group, side: number) {
  const g = station(parent, [1.766 * side, 0, -0.67], side * 0.19)
  const geo = new PlaneGeometry(1.49, 2.44, 152, 18)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i)
    const y = pos.getY(i)
    const phase = u * 47 + 0.64 * Math.sin(3.2 * u + y) + 0.29 * y
    const fold = (0.067 * Math.sin(phase) + 0.009 * Math.cos(phase * 2)) * (1.1 - y * 0.18)
    pos.setXYZ(i, fold, y + 1.34 + 0.008 * Math.cos(phase), u)
  }
  geo.computeVertexNormals()
  const curtain = kit.ownMaterial({ color: 0x72a6b0, roughness: 1 })
  curtain.side = DoubleSide
  kit.mesh(geo, curtain, g)
  kit.cylinder(0.014, 1.8, [0, 2.606, 0.089], chrome, g).rotation.x = Math.PI / 2
  for (let i = 0; i < 11; i++) kit.torus(0.033, 0.003, [0, 2.583, i * 0.136 - 0.69], shell, g)
}
