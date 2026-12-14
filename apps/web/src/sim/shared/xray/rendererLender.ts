/**
 * three.js のレンダラーの貸し借り(ページの WebGL のコンテキストを 1 つに保つ。docs/specs/ventilator-screen.md「描画の仕組み」)。
 *
 * - 持ち主(人工呼吸器マスターではベッドサイドの 3D)が、レンダラーを作ったら lend、捨てる・コンテキストを失ったら revoke する。
 * - 借り手(胸部のレントゲン)は borrow に仕事を渡す。貸せるレンダラーがあればすぐ、無ければ貸されるまで待ってから行う。
 *   仕事は同期の関数にする(描いてから画素を読むまでを 1 回で終える。持ち主の描画のコマとは JavaScript の上で混ざらない)。
 * - 仕事の前後で、持ち主の描画に効く状態(描画先・消す色・自動で消すか)を元に戻す。描画先の大きさ・画素比・シザーには触らない
 *   (描画先ごとの viewport・シザーは描画先が持つ)。
 * 借り手は新しい WebGLRenderer を作らない。持ち主がいない間は、仕事は待つだけ(cancel で取り下げられる)
 */
import { Color, type WebGLRenderer } from 'three'

export type BorrowJob<T> = (renderer: WebGLRenderer) => T

interface Waiting {
  run: (renderer: WebGLRenderer) => void
  fail: (error: Error) => void
}

export class RendererLender {
  private _renderer: WebGLRenderer | null = null
  private _waiting: Waiting[] = []
  private _draining = false

  /** いま貸せるか */
  get available(): boolean {
    return this._renderer !== null
  }

  /** 貸す(すでに待っている仕事を、ここで続けて行う) */
  lend(renderer: WebGLRenderer): void {
    this._renderer = renderer
    this._drain()
  }

  /** 貸すのをやめる(別のレンダラーを貸していたら何もしない) */
  revoke(renderer: WebGLRenderer): void {
    if (this._renderer === renderer) this._renderer = null
  }

  /** 仕事を渡す。貸せるレンダラーがあれば今すぐ、無ければ貸されたときに行う */
  borrow<T>(job: BorrowJob<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this._waiting.push({
        run: renderer => resolve(job(renderer)),
        fail: reject
      })
      this._drain()
    })
  }

  /** 待っている仕事を全部取り下げる(画面を離れるとき) */
  cancel(): void {
    const waiting = this._waiting
    this._waiting = []
    for (const item of waiting) item.fail(new Error('canceled'))
  }

  private _drain(): void {
    if (this._draining) return
    this._draining = true
    try {
      while (this._renderer && this._waiting.length > 0) {
        const item = this._waiting.shift()!
        const renderer = this._renderer
        const restore = _saveState(renderer)
        try {
          item.run(renderer)
        } catch (error) {
          item.fail(error instanceof Error ? error : new Error(String(error)))
        } finally {
          restore()
        }
      }
    } finally {
      this._draining = false
    }
  }
}

/** 持ち主の描画に効く状態を覚え、戻す関数を返す */
function _saveState(renderer: WebGLRenderer): () => void {
  const target = renderer.getRenderTarget()
  const autoClear = renderer.autoClear
  const color = renderer.getClearColor(new Color())
  const alpha = renderer.getClearAlpha()
  return () => {
    renderer.setRenderTarget(target)
    renderer.autoClear = autoClear
    renderer.setClearColor(color, alpha)
  }
}
