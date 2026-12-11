/** 心カテマスターのコア(WebAssembly)の薄い包み。ブラウザ(その場で描く・動画の書き出し)と Node(テスト)の両方から使う */
import init, { engine_version, HeartBeat, initSync } from '@/wasm/sim-cath/sim_cath'

let _ready: Promise<void> | null = null

/** ブラウザで読み込む(`.wasm` は Vite が配る)。2 回目からは同じ読み込みを返す */
export function loadCathCore(): Promise<void> {
  _ready ??= init().then(() => undefined)
  return _ready
}

/** `.wasm` の中身を渡して読み込む(テスト用) */
export function loadCathCoreSync(wasmBytes: BufferSource): void {
  initSync({ module: wasmBytes })
  _ready = Promise.resolve()
}

export function cathCoreVersion(): string {
  return engine_version()
}

/** 心臓の向きと大きさ(患者の座標・mm)。コアの HeartFrame と同じ */
export interface HeartFrame {
  apex: readonly [number, number, number]
  /** 房室弁輪の中心 */
  base: readonly [number, number, number]
  /** 中隔から左室の自由壁へ向かう向き */
  left: readonly [number, number, number]
  /** 心房の天井の高さ(心尖 0・房室弁輪 1 としたとき) */
  roof: number
}

/** 拍動の変位(コアの式)。心臓の影の頂点と、冠動脈の点の両方に使う */
export class HeartMotion {
  private readonly _beat: HeartBeat

  constructor(frame: HeartFrame, heartRateBpm: number) {
    this._beat = new HeartBeat(
      new Float64Array([...frame.apex, ...frame.base, ...frame.left, frame.roof]),
      heartRateBpm
    )
  }

  /** 拡張末期の点(stride 個ごとに先頭の 3 つが xyz)を、時刻 ms の位置にして out に書く */
  displace(base: Float32Array, stride: number, ms: number, out: Float32Array): void {
    this._beat.displace(base, stride, ms, out)
  }

  /** [心室の収縮, 心房の収縮, 大動脈の脈](0〜1) */
  phases(ms: number): Float32Array {
    return this._beat.phases(ms)
  }

  get cycleMs(): number {
    return this._beat.cycle_ms()
  }

  dispose(): void {
    this._beat.free()
  }
}
