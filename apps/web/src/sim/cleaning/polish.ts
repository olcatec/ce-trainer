import { CanvasTexture, Group, Sprite, SpriteMaterial } from 'three'
import { makeFoam } from '@/sim/cleaning/foam'
import type { Contact } from '@/sim/cleaning/contact'
import type { Board } from '@/sim/cleaning/board'
import type { Dirt } from '@/sim/cleaning/dirt'

function _glint() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const ctx = canvas.getContext('2d')!
  const glow = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
  glow.addColorStop(0, '#ffffff')
  glow.addColorStop(0.26, '#b8fff9a8')
  glow.addColorStop(1, '#29e6fa00')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, 96, 96)
  ctx.translate(48, 48)
  ctx.beginPath()
  ctx.moveTo(0, -46)
  for (let i = 0; i < 4; i++) {
    ctx.quadraticCurveTo(4, -4, 46, 0)
    ctx.rotate(Math.PI / 2)
  }
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  return new CanvasTexture(canvas)
}

/** 布の通った位置に光を残す。区画の採点・タイマーとは独立した表示。 */
export function makePolish(dirt: Dirt) {
  const group = new Group()
  const foam = makeFoam()
  group.add(foam.mesh)
  const texture = _glint()
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const flashes = Array.from({ length: 20 }, () => {
    const sprite = new Sprite(
      new SpriteMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false })
    )
    sprite.visible = false
    group.add(sprite)
    return { sprite, start: 0, size: 0 }
  })
  let next = 0,
    last = -Infinity
  const sweeps = new Map<number, number>()
  function mark(board: Board, hit: Contact, frame: Group, radius: number, removed: number) {
    if (motion.matches) return
    const now = performance.now()
    const { index, x, y } = hit
    foam.drops.add(board.panel, x, y, radius, now, board.soil.layers > 2)
    if (!removed) return
    const done = board.cleared
    if (!done && now - last < 65) return
    last = now
    if (done) sweeps.set(index, now)
    const count = done ? 6 : 1
    for (let i = 0; i < count; i++) {
      const flash = flashes[next]!
      next = (next + 1) % flashes.length
      const angle = next * 2.4
      const spread = radius * (done ? 1.7 : 0.68)
      flash.start = now + i * 26
      flash.size = radius * (done ? 2.4 : 1.65)
      const s = flash.sprite
      s.position
        .set(Math.cos(angle) * spread, Math.sin(angle) * spread, radius * 0.15)
        .applyQuaternion(frame.quaternion)
        .add(frame.position)
      s.material.rotation = angle * 0.17
      s.visible = true
    }
  }
  function step() {
    const now = performance.now()
    let moving = dirt.step(motion.matches)
    if (motion.matches) {
      reset()
      return false
    }
    if (foam.step(now)) moving = true
    for (const [index, start] of sweeps) {
      const t = (now - start) / 480
      dirt.shine(index, t >= 1 ? -1 : t)
      if (t >= 1) sweeps.delete(index)
      else moving = true
    }
    for (const { sprite, start, size } of flashes) {
      if (!sprite.visible) continue
      const t = Math.max(0, (now - start) / 390)
      if (t >= 1) {
        sprite.visible = false
        continue
      }
      const pulse = Math.sin(Math.PI * t)
      sprite.scale.setScalar(size * pulse)
      sprite.material.opacity = Math.min(1, pulse * 1.5)
      moving = true
    }
    return moving
  }
  function reset() {
    for (const { sprite } of flashes) sprite.visible = false
    for (const index of sweeps.keys()) dirt.shine(index, -1)
    sweeps.clear()
    foam.reset()
    last = -Infinity
  }
  return {
    group,
    mark,
    lift: () => foam.drops.lift(),
    step,
    reset,
    dispose: () => {
      for (const { sprite } of flashes) sprite.material.dispose()
      foam.dispose()
      texture.dispose()
    }
  }
}
