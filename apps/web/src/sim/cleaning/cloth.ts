import { arcAngle, faceAngle, panelPoint, type Panel } from '@/sim/cleaning/faces'
import { GEAR } from '@/sim/cleaning/devices'
import { Color, Group, Mesh, MeshStandardMaterial, CanvasTexture, RepeatWrapping } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

/** 折り畳んだ布。織り目と縁のラインを布に沿わせる。 */
export function makeCloth() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 16
  const c = canvas.getContext('2d')!
  c.fillStyle = '#c5d0da'
  c.fillRect(0, 0, 16, 16)
  c.fillStyle = '#ffffff'
  c.fillRect(0, 0, 7, 7)
  c.fillRect(8, 8, 7, 7)
  const texture = new CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.repeat.set(18, 18)
  const design = document.createElement('canvas')
  design.width = design.height = 64
  const ink = design.getContext('2d')!
  const printed = new CanvasTexture(design)
  printed.wrapS = printed.wrapT = RepeatWrapping
  printed.repeat.set(3, 3)
  let selected = 0
  const frame = new Group()
  const group = new Group()
  frame.add(group)
  const fabric = new MeshStandardMaterial({
    transparent: true,
    map: texture,
    bumpMap: texture,
    bumpScale: 0.02
  })
  const trim = new MeshStandardMaterial({ color: 0xeafff9 })
  function _layer(w: number, h: number, d: number, z: number, mat: MeshStandardMaterial) {
    const part = new Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.12), mat)
    part.position.z = z
    group.add(part)
    return part
  }
  _layer(2, 1.6, 0.25, 0.15, fabric)
  _layer(1.96, 1.57, 0.22, 0.36, fabric)
  _layer(1.92, 1.54, 0.21, 0.53, fabric)
  _layer(0.08, 1.46, 0.025, 0.635, trim).position.x = -0.61
  _layer(0.04, 1.46, 0.025, 0.635, trim).position.x = -0.46
  group.rotation.z = -0.28
  group.visible = false
  const colors = GEAR.map(tool => new Color(tool.color))
  colors.push(new Color('#f6b355'))
  const gold = new Color('#ffcb45')
  const stripes = [new Color('#efffff'), new Color('#ffca32'), new Color('#dd60fa')]
  return {
    frame,
    group,
    print(n: number) {
      if (selected === n) return
      selected = n
      fabric.map = n ? printed : texture
      if (!n) return
      ink.fillStyle = '#fff'
      ink.fillRect(0, 0, 64, 64)
      ink.fillStyle = ink.strokeStyle = '#526584'
      if (n === 1) {
        for (const x of [16, 48]) {
          ink.beginPath()
          ink.arc(x, x, 10, 0, Math.PI * 2)
          ink.fill()
        }
      } else if (n === 2) {
        ink.fillRect(0, 0, 32, 32)
        ink.fillRect(32, 32, 32, 32)
      } else {
        ink.lineWidth = 9
        for (const y of [16, 48]) {
          ink.beginPath()
          ink.moveTo(0, y)
          ink.bezierCurveTo(16, y - 30, 48, y + 30, 64, y)
          ink.stroke()
        }
      }
      printed.needsUpdate = true
    },
    show(
      p: Panel,
      x: number,
      y: number,
      r: number,
      tool: number,
      agent: number,
      boosted: boolean,
      touch: boolean
    ) {
      // 指先のルーペでも布の下の汚れが見えるよう、3層の布を透かす。
      fabric.opacity = touch ? 0.21 : 1
      trim.color.copy(stripes[agent]!)
      fabric.color.copy(boosted ? gold : colors[tool]!)
      fabric.metalness = boosted ? 0.32 : 0
      const lift = p.depth ?? p.height * 0.066
      frame.position.set(...panelPoint(p, x, y, lift))
      const pitch = p.face === 'top' ? arcAngle(p, y) - Math.PI / 2 : 0
      const turn = p.postRadius ? (x - p.x) / p.postRadius : 0
      frame.rotation.set(pitch, -faceAngle(p.face) + turn, 0)
      group.scale.setScalar(r)
      group.visible = true
    },
    dispose() {
      for (const mesh of group.children) if (mesh instanceof Mesh) mesh.geometry.dispose()
      fabric.dispose()
      trim.dispose()
      texture.dispose()
      printed.dispose()
    }
  }
}
