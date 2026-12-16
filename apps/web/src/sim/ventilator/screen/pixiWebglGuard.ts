/**
 * PixiJS を canvas(2D)で描くときに、PixiJS が裏で WebGL のコンテキストを作らないようにする
 * (docs/specs/ventilator-screen.md「WebGL のコンテキストはページ全体で 1 つ」。試作 sim/ventilator/spike/pixiWebglGuard.ts から移した)。
 * pixi.js 8.23 の canvas の描画でも、最初の描画で DefaultBatcher が DefaultShader(GlProgram)を作り、
 * そこで getMaxFragmentPrecision → getTestContext が webgl のコンテキストを 1 つ作って持ち続ける。
 * canvas の描画はそのシェーダーを使わないので、PixiJS が自分で作るキャンバス(DOMAdapter.createCanvas)からは
 * WebGL を取れないようにする。取れなければ getMaxFragmentPrecision は 'mediump' にして先へ進む。
 * three.js は自分のキャンバスでコンテキストを作るので、この差し替えに当たらない
 */
import { BrowserAdapter, DOMAdapter, type Adapter } from 'pixi.js'

const _WEBGL = new Set(['webgl', 'webgl2', 'experimental-webgl'])

let _installed = false
let _blocked = 0

/** PixiJS が自分で作るキャンバスから WebGL を取れないようにする。PixiJS のアプリを作る前に呼ぶ(2 回目からは何もしない) */
export function blockPixiWebgl(): void {
  if (_installed) return
  _installed = true
  const adapter: Adapter = {
    ...BrowserAdapter,
    createCanvas: (width?: number, height?: number) => {
      const canvas = BrowserAdapter.createCanvas(width, height)
      const original: unknown = Reflect.get(canvas, 'getContext')
      if (typeof original !== 'function') return canvas
      Reflect.set(canvas, 'getContext', (type: string, ...rest: unknown[]): unknown => {
        if (_WEBGL.has(type)) {
          _blocked++
          return null
        }
        return Reflect.apply(original, canvas, [type, ...rest])
      })
      return canvas
    }
  }
  DOMAdapter.set(adapter)
}

/** 止めた WebGL の取得の回数(ページを開いてから) */
export function pixiWebglBlockedCount(): number {
  return _blocked
}
