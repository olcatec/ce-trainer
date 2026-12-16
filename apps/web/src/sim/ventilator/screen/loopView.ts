/**
 * 呼吸器のループ(PixiJS)。P-V(横に気道内圧・縦に換気量)と F-V(横に換気量・縦に流量。吸気が上)を 2 つ並べる
 * (2026-12-15 オーナー決定。多くの機種と同じ組み合わせ)。今の呼吸を濃く、直前の呼吸を薄く描く。
 * 並べ方は区画の形で選ぶ(それぞれの絵の短い辺が長くなる方: 縦長なら上下・横長なら左右)。
 * 目盛りは直前の呼吸が替わるたびに選び直す(loopTrace.ts の loopScale)
 */
import { Container, Graphics, type Text } from 'pixi.js'
import { makeLabel } from '@/sim/pacemaker/screen/widgets'
import type { Box } from './layout'
import { loopScale, type LoopPoint, type LoopScale, type LoopTrace } from './loopTrace'
import { VENT_THEME } from './ventTheme'

interface _Plot {
  kind: 'pv' | 'fv'
  /** 曲線を描く範囲(目盛りの字の余白を除く) */
  box: Box
  numbers: Container
}

/** 目盛りの字の余白(左と下) */
const _LEFT = 44
const _BOTTOM = 22
const _TOP = 24

export class LoopView extends Container {
  private readonly _grid = new Graphics()
  private readonly _lines = new Graphics()
  private readonly _plots: _Plot[]
  private _range: LoopScale | null = null
  private _breaths = -1

  constructor(
    box: Box,
    private readonly _font: number
  ) {
    super()
    const gap = 12
    const stacked =
      Math.min(box.width, (box.height - gap) / 2) >= Math.min((box.width - gap) / 2, box.height)
    const cells: Box[] = stacked
      ? [0, 1].map(i => ({
          x: box.x,
          y: box.y + i * ((box.height + gap) / 2),
          width: box.width,
          height: (box.height - gap) / 2
        }))
      : [0, 1].map(i => ({
          x: box.x + i * ((box.width + gap) / 2),
          y: box.y,
          width: (box.width - gap) / 2,
          height: box.height
        }))
    this.addChild(this._grid)
    this._plots = (['pv', 'fv'] as const).map((kind, i) => {
      const cell = cells[i]!
      const title = makeLabel(
        kind === 'pv' ? 'P-V' : 'F-V',
        _font,
        kind === 'pv' ? VENT_THEME.volume : VENT_THEME.flow,
        true
      )
      title.position.set(cell.x + 6, cell.y + 2)
      const numbers = new Container()
      this.addChild(title, numbers)
      return {
        kind,
        box: {
          x: cell.x + _LEFT,
          y: cell.y + _TOP,
          width: cell.width - _LEFT - 8,
          height: cell.height - _TOP - _BOTTOM
        },
        numbers
      }
    })
    this.addChild(this._lines)
  }

  /** 毎フレーム描く(目盛りは直前の呼吸が替わったときだけ選び直す) */
  draw(trace: LoopTrace): void {
    if (!this._range || trace.breaths !== this._breaths) {
      this._breaths = trace.breaths
      this._range = loopScale([...trace.previous, ...trace.current])
      this._drawGrid(this._range)
    }
    const g = this._lines.clear()
    for (const plot of this._plots) {
      const color = plot.kind === 'pv' ? VENT_THEME.volume : VENT_THEME.flow
      this._path(g, plot, trace.previous)
      g.stroke({ width: 2, color, alpha: 0.3 })
      this._path(g, plot, trace.current)
      g.stroke({ width: 2.5, color })
    }
  }

  private _xy(plot: _Plot, pt: LoopPoint): { x: number; y: number } {
    const s = this._range!
    const b = plot.box
    const clamp = (r: number) => Math.min(1, Math.max(0, r))
    if (plot.kind === 'pv') {
      return {
        x: b.x + clamp(pt.p / s.pMax) * b.width,
        y: b.y + b.height - clamp((pt.v - s.vMin) / (s.vMax - s.vMin)) * b.height
      }
    }
    return {
      x: b.x + clamp((pt.v - s.vMin) / (s.vMax - s.vMin)) * b.width,
      y: b.y + b.height / 2 - (Math.max(-1, Math.min(1, pt.f / s.fMax)) * b.height) / 2
    }
  }

  private _path(g: Graphics, plot: _Plot, points: readonly LoopPoint[]): void {
    points.forEach((pt, i) => {
      const { x, y } = this._xy(plot, pt)
      if (i === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    })
  }

  private _drawGrid(s: LoopScale): void {
    const g = this._grid.clear()
    for (const plot of this._plots) {
      const b = plot.box
      g.rect(b.x, b.y, b.width, b.height).stroke({ width: 1, color: VENT_THEME.grid })
      // 0 の線(F-V の流量 0・換気量 0)
      if (plot.kind === 'fv') {
        g.moveTo(b.x, b.y + b.height / 2)
          .lineTo(b.x + b.width, b.y + b.height / 2)
          .stroke({ width: 1, color: VENT_THEME.zero })
      }
      const zeroV = (0 - s.vMin) / (s.vMax - s.vMin)
      if (s.vMin < 0) {
        if (plot.kind === 'pv') {
          const y = b.y + b.height - zeroV * b.height
          g.moveTo(b.x, y)
            .lineTo(b.x + b.width, y)
            .stroke({ width: 1, color: VENT_THEME.zero })
        } else {
          const x = b.x + zeroV * b.width
          g.moveTo(x, b.y)
            .lineTo(x, b.y + b.height)
            .stroke({ width: 1, color: VENT_THEME.zero })
        }
      }
      plot.numbers.removeChildren().forEach(child => child.destroy())
      const size = this._font - 3
      const put = (text: string, x: number, y: number, ax: number, ay: number) => {
        const label: Text = makeLabel(text, size, VENT_THEME.dim)
        label.anchor.set(ax, ay)
        label.position.set(x, y)
        plot.numbers.addChild(label)
      }
      if (plot.kind === 'pv') {
        put(`${s.vMax}`, b.x - 4, b.y, 1, 0)
        put(`${s.vMin}`, b.x - 4, b.y + b.height, 1, 1)
        put('mL', b.x - 4, b.y + b.height / 2, 1, 0.5)
        put('0', b.x, b.y + b.height + 2, 0, 0)
        put(`${s.pMax} cmH2O`, b.x + b.width, b.y + b.height + 2, 1, 0)
      } else {
        put(`${s.fMax}`, b.x - 4, b.y, 1, 0)
        put(`-${s.fMax}`, b.x - 4, b.y + b.height, 1, 1)
        put('L/min', b.x - 4, b.y + b.height / 2, 1, 0.5)
        put(`${s.vMin}`, b.x, b.y + b.height + 2, 0, 0)
        put(`${s.vMax} mL`, b.x + b.width, b.y + b.height + 2, 1, 0)
      }
    }
  }
}
