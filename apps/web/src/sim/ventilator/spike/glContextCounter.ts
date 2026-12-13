/**
 * 描画の試作の診断: ページを開いてから作られた WebGL のコンテキストを数える。
 * canvas(と OffscreenCanvas)の getContext を包み、webgl2・webgl の成功(新しいキャンバスで取れた)と失敗(null)を、
 * 誰が作ったか(three.js・事前の確認・それ以外 = PixiJS など)ごとに数える。
 * three.js と事前の確認は同期で作るので、その間だけ出どころを切り替える。手放した(loseContext)数は引かない
 */

export type GlSource = 'three' | 'probe' | 'other'
export type GlKind = 'webgl2' | 'webgl'

export interface GlKindCount {
  ok: number
  failed: number
}

export type GlContextCounts = Record<GlSource, Record<GlKind, GlKindCount>>

type GetContext = (this: object, type: string, ...rest: unknown[]) => unknown

let _source: GlSource = 'other'
let _installed = false
const _seen = new WeakSet<object>()
const _counts: GlContextCounts = _empty()

function _empty(): GlContextCounts {
  const kinds = (): Record<GlKind, GlKindCount> => ({
    webgl2: { ok: 0, failed: 0 },
    webgl: { ok: 0, failed: 0 }
  })
  return { three: kinds(), probe: kinds(), other: kinds() }
}

function _kindOf(type: string): GlKind | null {
  if (type === 'webgl2') return 'webgl2'
  if (type === 'webgl' || type === 'experimental-webgl') return 'webgl'
  return null
}

function _wrap(proto: object): void {
  const original: unknown = Reflect.get(proto, 'getContext')
  if (typeof original !== 'function') return
  const wrapped: GetContext = function (this: object, type, ...rest) {
    const result: unknown = Reflect.apply(original, this, [type, ...rest])
    const kind = _kindOf(type)
    if (kind) {
      const count = _counts[_source][kind]
      if (result === null || result === undefined) count.failed++
      else if (!_seen.has(this)) {
        _seen.add(this)
        count.ok++
      }
    }
    return result
  }
  Reflect.set(proto, 'getContext', wrapped)
}

/** 数え始める(何度呼んでも 1 回だけ包む)。PixiJS・three.js を作る前に呼ぶ */
export function installGlContextCounter(): void {
  if (_installed || typeof HTMLCanvasElement === 'undefined') return
  _installed = true
  _wrap(HTMLCanvasElement.prototype)
  if (typeof OffscreenCanvas !== 'undefined') _wrap(OffscreenCanvas.prototype)
}

/** fn の間に作ったコンテキストを source の分として数える */
export function withGlSource<T>(source: GlSource, fn: () => T): T {
  const previous = _source
  _source = source
  try {
    return fn()
  } finally {
    _source = previous
  }
}

/** いままでの数(写し) */
export function glContextCounts(): GlContextCounts {
  return structuredClone(_counts)
}
