/**
 * 掃引する波形の 1 本(実機のモニターと同じく、左から右へ書き、端まで来たら左から上書きする)。
 * 点はコアの波形(10 ms ごと)をそのまま入れる。時間はシミュレーションの時計で進む(一時停止・早送りで食い違わない)
 */
export class SweepTrace {
  readonly values: Float32Array
  /** 次に書く位置 */
  head = 0

  /** points: 1 周の点の数・gap: 書いている位置の先に空ける点の数(消去の帯) */
  constructor(
    readonly points: number,
    readonly gap: number
  ) {
    this.values = new Float32Array(points).fill(Number.NaN)
  }

  push(value: number): void {
    this.values[this.head] = value
    this.head = (this.head + 1) % this.points
  }

  /** 描く点か(まだ書いていない点と、消去の帯の中は描かない) */
  visible(index: number): boolean {
    const ahead = (index - this.head + this.points) % this.points
    return ahead >= this.gap && !Number.isNaN(this.values[index]!)
  }
}

/** 値の範囲 [low, high] を、帯の高さ height の中の y(上が 0)にする。範囲の外は帯の端に止める */
export function valueToY(value: number, low: number, high: number, height: number): number {
  const ratio = Math.min(1, Math.max(0, (value - low) / (high - low)))
  return height * (1 - ratio)
}
