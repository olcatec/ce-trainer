import { canReachPost } from '@/sim/cleaning/posts'
import { CanvasTexture, Group, Sprite, SpriteMaterial, type Matrix4 } from 'three'
import { panelNormal, panelPoint, type Panel } from '@/sim/cleaning/faces'
import { canReachGrip, gripAim } from '@/sim/cleaning/grip'
import type { Board } from '@/sim/cleaning/board'

export interface Mark {
  panel: Panel
  x: number
  y: number
}
export function markAt(panel: Panel, width: number, height: number, n: number): Mark {
  const x = panel.x + (((n % width) + 0.5) / width - 0.5) * panel.width
  const y = panel.y + ((Math.floor(n / width) + 0.5) / height - 0.5) * panel.height
  return { panel, x, y }
}

/** 残り10%で目印、8%で位置補正、3%で光の粒と強い補正。 */
export function assistLevel(remaining: number, total: number) {
  if (remaining <= 0 || remaining * 10 > total) return 0
  if (remaining * 100 <= 3 * total) return 3
  return remaining * 100 <= 8 * total ? 2 : 1
}

/** 表面上の未完了セルだけに重ねる。正面側から裏側の印を見せない。 */
export function makeAssist() {
  const group = new Group()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const c = canvas.getContext('2d')!
  c.translate(48, 48)
  const glow = c.createRadialGradient(0, 0, 6, 0, 0, 48)
  glow.addColorStop(0, '#fff9b022')
  glow.addColorStop(0.58, '#ffcc17cd')
  glow.addColorStop(1, '#ff9e0000')
  c.fillStyle = glow
  c.fillRect(-48, -48, 96, 96)
  for (const [color, width] of [
    ['#78350f', 11],
    ['#fff', 8],
    ['#ffb400', 5]
  ] as const) {
    c.strokeStyle = color
    c.lineWidth = width
    c.beginPath()
    c.arc(0, 0, 29, 0, 2 * Math.PI)
    for (let i = 0; i < 4; i++) {
      c.moveTo(21, 0)
      c.lineTo(44, 0)
      c.rotate(Math.PI / 2)
    }
    c.stroke()
  }
  // 印を共通のテクスチャに描き、全区画で同じ粒を使う。
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const ring = c.getImageData(0, 0, 96, 96)
  const texture = new CanvasTexture(canvas)
  let lastBoard: Board | undefined,
    lastLevel = 0,
    start = 0,
    lastFrame = -1
  function _sparkle(board: Board, now: number) {
    if (board !== lastBoard || board.assist !== lastLevel) {
      lastBoard = board
      lastLevel = board.assist
      start = now
    }
    const elapsed = now - start
    const moving = !motion.matches && lastLevel > 0 && elapsed < 1800
    const frame = moving ? Math.floor(elapsed / 50) : -1
    if (frame !== lastFrame) {
      c.putImageData(ring, 0, 0)
      lastFrame = frame
      if (moving) {
        const phase = (frame % 18) / 18
        const r = lastLevel === 3 ? 44 - phase * 36 : 38
        c.save()
        c.rotate(phase * Math.PI * 0.5)
        c.fillStyle = '#fffadd'
        c.shadowColor = '#fb9200'
        c.shadowBlur = 5
        for (let i = 0; i < 6; i++) {
          const size = (i % 2 ? 3 : 5) * Math.sin(phase * Math.PI)
          c.beginPath()
          c.moveTo(r - size * 1.6, 0)
          c.lineTo(r, -size)
          c.lineTo(r + size * 1.6, 0)
          c.lineTo(r, size)
          c.fill()
          c.rotate(Math.PI / 3)
        }
        c.restore()
      }
      texture.needsUpdate = true
    }
    return moving
  }
  const material = new SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false
  })
  function sync(board: Board, inverse: Matrix4, unitsPerPixel: number, now: number) {
    const moving = _sparkle(board, now)
    for (const child of group.children) child.visible = false
    const e = inverse.elements
    let next = 0
    for (const { panel: p, x, y: dirtyY } of board.marks) {
      const y = gripAim(p, dirtyY)
      const [nx, ny, nz] = panelNormal(p, y, x)
      const facing = nx * e[8] + ny * e[9] + nz * e[10]
      if (facing < 0.16 || !canReachPost(p, e[10]) || (p.underside && !canReachGrip(e[9], e[10])))
        continue
      if (!group.children[next]) group.add(new Sprite(material))
      const sprite = group.children[next++]!
      sprite.position.set(...panelPoint(p, x, y, p.depth ?? p.height * 0.055))
      sprite.scale.setScalar(unitsPerPixel * (board.assist === 3 ? 56 : 44))
      sprite.visible = true
    }
    return moving && next > 0
  }
  return {
    group,
    sync,
    dispose() {
      material.dispose()
      texture.dispose()
    }
  }
}
