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

/** 心拍・RR のゆらぎ・呼吸(コアの Rhythm。症例の patient にあたる) */
export interface Rhythm {
  heartRateBpm: number
  /** 拍ごとの RR のゆらぎの幅(ms。±この値) */
  rrJitterMs?: number
  /** 呼吸の仕方。省くと呼吸の動きなし(拍動だけ) */
  breath?: 'hold' | 'quiet'
  /** RR のゆらぎと呼吸の位相の種 */
  seed?: number
}

/** コアに渡す JSON(数だけなら、心拍数だけで呼吸の動きなし) */
export function rhythmJson(rhythm: Rhythm | number): string {
  const r = typeof rhythm === 'number' ? { heartRateBpm: rhythm } : rhythm
  return JSON.stringify({
    heart_rate_bpm: r.heartRateBpm,
    rr_jitter_ms: r.rrJitterMs ?? 0,
    breath: r.breath ?? null,
    seed: r.seed ?? 0
  })
}

/** 拍動と呼吸の変位(コアの式)。心臓の影の頂点と、冠動脈の点の両方に使う */
export class HeartMotion {
  private readonly _beat: HeartBeat

  constructor(frame: HeartFrame, rhythm: Rhythm | number) {
    this._beat = new HeartBeat(
      new Float64Array([...frame.apex, ...frame.base, ...frame.left, frame.roof]),
      rhythmJson(rhythm)
    )
  }

  /** 拡張末期の点(stride 個ごとに先頭の 3 つが xyz)を、時刻 ms の位置にして out に書く */
  displace(base: Float32Array, stride: number, ms: number, out: Float32Array): void {
    this._beat.displace(base, stride, ms, out)
  }

  /** [心室の収縮, 心房の収縮, 大動脈の脈, 心房の大きさ](0〜1)と、横隔膜の下がり(mm。尾側が正) */
  phases(ms: number): Float32Array {
    return this._beat.phases(ms)
  }

  /** 左室の壁運動の倍率(CoronaryTree.wall.map)を当てる */
  setWall(map: Float64Array): void {
    this._beat.set_wall(map)
  }

  /** 平均の 1 拍の長さ(ms) */
  get cycleMs(): number {
    return this._beat.cycle_ms()
  }

  dispose(): void {
    this._beat.free()
  }
}
