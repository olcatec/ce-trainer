/**
 * 描画の試作の方式 E: PixiJS を canvas(2D)で描くときに、PixiJS が裏で WebGL のコンテキストを作らないようにする。
 * pixi.js 8.23 の canvas の描画でも、最初の描画で DefaultBatcher が DefaultShader(GlProgram)を作り、
 * そこで getMaxFragmentPrecision → getTestContext が webgl のコンテキストを 1 つ作って持ち続ける
 * (手放さない)。canvas の描画はそのシェーダーを使わないので、PixiJS が自分で作るキャンバス
 * (DOMAdapter.createCanvas。getTestContext・isWebGLSupported が使う)からは WebGL を取れないようにする。
 * 取れなければ getMaxFragmentPrecision は 'mediump' にして先へ進む(maxTextures は canvas の描画が 16 を渡すので
 * getMaxTexturesPerBatch は呼ばれない)。止めるのは setPixiWebglBlocked(true) の間だけで、A〜D の WebGL の描画は変えない
 */
import { BrowserAdapter, DOMAdapter, type Adapter } from 'pixi.js'

const _WEBGL = new Set(['webgl', 'webgl2', 'experimental-webgl'])

let _installed = false
let _block = false
let _blocked = 0

function _install(): void {
  if (_installed) return
  _installed = true
  const adapter: Adapter = {
    ...BrowserAdapter,
    createCanvas: (width?: number, height?: number) => {
      const canvas = BrowserAdapter.createCanvas(width, height)
      const original: unknown = Reflect.get(canvas, 'getContext')
      if (typeof original !== 'function') return canvas
      Reflect.set(canvas, 'getContext', (type: string, ...rest: unknown[]): unknown => {
        if (_block && _WEBGL.has(type)) {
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

/** PixiJS が自分で作るキャンバスから WebGL を取れないようにする(true)・戻す(false)。PixiJS を作る前に呼ぶ */
export function setPixiWebglBlocked(block: boolean): void {
  _install()
  _block = block
}

/** 止めた WebGL の取得の回数(ページを開いてから) */
export function pixiWebglBlockedCount(): number {
  return _blocked
}
