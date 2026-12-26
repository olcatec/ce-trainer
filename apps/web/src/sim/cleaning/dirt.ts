import { DataTexture, LinearFilter, Matrix4, RGBAFormat, Vector4, type Material } from 'three'
import { GRID, NORMALS, type Panel } from '@/sim/cleaning/faces'
import { STAINS, type Stain } from '@/sim/cleaning/soil'
import { wipeShader } from '@/sim/cleaning/wipeShader'
import { Trail } from '@/sim/cleaning/trail'
import { VIEWS } from '@/sim/cleaning/exterior'

const _slots = Math.max(...Object.values(VIEWS).map(view => view.panels.length))

const _shader = wipeShader(_slots)
export class Dirt {
  readonly inverse = new Matrix4()
  private readonly _zones = Array.from({ length: _slots }, () => new Vector4())
  private readonly _axes = Array.from({ length: _slots }, () => new Vector4())
  private readonly _tiles = Array.from({ length: _slots }, () => new Vector4())
  private readonly _profiles = Array.from({ length: _slots }, () => new Vector4())
  private readonly _kinds = new Float32Array(_slots)
  private readonly _bytes = new Uint8Array(GRID * GRID * _slots * 4)
  private readonly _initial = new Uint8Array(GRID * GRID * _slots)
  private readonly _trail = new Trail(this._bytes)
  private readonly _guide = { value: 0 }
  private readonly _streak = { value: 0 }
  private readonly _finish = new Vector4(0, 0, 1, -1)
  private readonly _map = new DataTexture(this._bytes, GRID, GRID * _slots, RGBAFormat)

  constructor() {
    this._map.magFilter = this._map.minFilter = LinearFilter
  }

  attach(material: Material) {
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, {
        wipeGuide: this._guide,
        wipeLocal: { value: this.inverse },
        wipeStreak: this._streak,
        wipeFinish: { value: this._finish },
        wipeZone: { value: this._zones },
        wipeProfile: { value: this._profiles },
        wipeNormal: { value: this._axes },
        wipeTile: { value: this._tiles },
        wipeMask: { value: this._map },
        wipeKind: { value: this._kinds }
      })
      shader.vertexShader =
        'uniform mat4 wipeLocal; varying vec3 wipePosition;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nwipePosition=(wipeLocal*modelMatrix*vec4(transformed,1.)).xyz;'
        )
      shader.fragmentShader =
        _shader +
        '\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          'outgoingLight=finishColor(surfaceColor(outgoingLight));\n#include <opaque_fragment>'
        )
    }
  }

  guide(active: boolean) {
    this._guide.value = Number(active)
  }
  reset() {
    this.guide(false)
    for (const axis of this._axes) axis.w = 0
    this._bytes.fill(0)
    this._trail.reset()
    this._finish.w = -1
  }
  finish(phase: number, view: (typeof VIEWS)[keyof typeof VIEWS], streak = 0) {
    this._streak.value = Math.min(1, streak / 6)
    this._finish.set(view.center[0], view.center[1], view.height, phase)
  }
  step(reduce: boolean) {
    if (!this._trail.active) return false
    this._trail.step(reduce ? Infinity : performance.now())
    this._map.needsUpdate = true
    return this._trail.active
  }
  shine(index: number, phase: number) {
    this._profiles[index]!.z = phase
  }
  setPanel(
    i: number,
    panel: Panel,
    width: number,
    height: number,
    seed: number,
    stain: Stain,
    layers: Uint8Array,
    detail: Uint8Array
  ) {
    this._kinds[i] = STAINS.indexOf(stain)
    // G は対象範囲（追加機器は奥行き）、B は汚れの形、A は拭き跡の余光。
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const n = y * width + x,
          offset = ((i * GRID + y) * GRID + x) * 4
        this._bytes[offset + 1] = panel.contour?.samples[n] ?? (layers[n] ? 255 : 0)
        this._bytes[offset + 2] = detail[n]!
        this._initial[offset / 4] = layers[n]!
      }
    }
    const [nx, nz] = NORMALS[panel.face]
    this._zones[i]!.set(panel.x, panel.y, panel.width, panel.height)
    this._axes[i]!.set(nx, nz, panel.z, panel.depth ?? Math.max(4, panel.height * 0.09))
    this._tiles[i]!.set(width, height, seed, 0)
    if (panel.contour) {
      this._profiles[i]!.set(panel.contour.scale, 0, -1, panel.face === 'top' ? 4 : 3)
      return
    }
    this._profiles[i]!.set(
      panel.postRadius ?? panel.radius ?? 0,
      panel.angle ?? 0,
      -1,
      panel.postRadius ? -1 : Number(panel.face === 'top')
    )
  }

  update(i: number, mask: Uint8Array, highlight: boolean) {
    const tile = this._tiles[i]!
    const now = performance.now()
    tile.w = Number(highlight)
    for (let y = 0; y < tile.y; y++) {
      const start = (i * GRID + y) * GRID
      for (let x = 0; x < tile.x; x++) {
        const offset = (start + x) * 4
        const initial = this._initial[offset / 4]!
        const next = initial ? Math.round((mask[y * tile.x + x]! * 255) / initial) : 0
        if (next < this._bytes[offset]!) this._trail.add(offset + 3, now)
        this._bytes[offset] = next
      }
    }
    this._map.needsUpdate = true
  }
  dispose() {
    this._map.dispose()
  }
}
