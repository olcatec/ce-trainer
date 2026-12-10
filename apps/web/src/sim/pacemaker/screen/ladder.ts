/** 閾値テストの段の帯。開始の出力から 0 に向かって、段を左から並べる */
import { Graphics } from 'pixi.js'
import { THEME } from './theme'

export class Ladder extends Graphics {
  private readonly _width: number
  /** 最後に離した段(条件を変えるまで、枠で残す) */
  private _stoppedAt: number | null = null

  constructor(width: number) {
    super()
    this._width = width
  }

  /** 離した段の跡を消す */
  forget(): void {
    this._stoppedAt = null
  }

  /** `current` はいまの段の出力。テストをしていなければ null */
  draw(start: number, step: number, current: number | null): void {
    if (current !== null) this._stoppedAt = current
    this.clear()
    const count = Math.ceil(start / step)
    const cell = this._width / count
    for (let i = 0; i < count; i++) {
      const amplitude = start - i * step
      const active = current !== null && amplitude === current
      const passed = current !== null && amplitude > current
      const x = i * cell + 1
      const width = Math.max(1, cell - 2)
      const radius = Math.min(6, cell / 3)
      this.roundRect(x, 0, width, 26, radius).fill({
        color: active || passed ? THEME.warn : THEME.cardRaised,
        alpha: passed ? 0.35 : 1
      })
      if (current === null && this._stoppedAt === amplitude) {
        this.roundRect(x, 0, width, 26, radius).stroke({ width: 2, color: THEME.warn })
      }
    }
  }
}
