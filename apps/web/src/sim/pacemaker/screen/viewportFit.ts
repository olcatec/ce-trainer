/**
 * 機器の画面を、表示の大きさ・向きに合わせる。
 * - 描く細かさ: 全画面で広げてもぼやけないように、表示の幅に合わせて resolution を変える
 * - 向き: 縦長の画面で CSS で 90 度(時計回り)回したときに、指・マウスの位置を画面の座標に戻す
 */
import { Application } from 'pixi.js'
// eval を使わない描画に替える(本番の CSP は 'unsafe-eval' を許さない。astro.config.mts)
import 'pixi.js/unsafe-eval'
import { SCREEN, THEME } from './theme'

/** 論理の大きさ(キャンバスの座標の幅と高さ) */
export interface ScreenSize {
  width: number
  height: number
}

/**
 * 機器の画面の PixiJS のアプリを作る(論理の大きさは既定で SCREEN。表示の大きさは CSS で決める)。
 * preference を渡さなければ PixiJS の既定の順(webgl → webgpu → canvas)で選ぶ。
 * 'canvas' を渡すと canvas(2D)の描画を最初に選ぶ(必ず作れるので、WebGL の確かめも WebGL のコンテキストも作らない)
 */
export async function createPixiApp(
  canvas: HTMLCanvasElement,
  size: ScreenSize = SCREEN,
  preference?: 'webgl' | 'webgpu' | 'canvas'
): Promise<Application> {
  const app = new Application()
  await app.init({
    ...(preference ? { preference } : {}),
    canvas,
    width: size.width,
    height: size.height,
    background: THEME.bg,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: false
  })
  return app
}

/** 表示の幅(CSS の px)に合わせて描く細かさを変える。変えたら true */
export function fitResolution(
  app: Application,
  cssWidth: number,
  size: ScreenSize = SCREEN
): boolean {
  const scale = (cssWidth / size.width) * (window.devicePixelRatio || 1)
  const resolution = Math.min(3, Math.max(1, scale))
  const renderer = app.renderer
  if (Math.abs(renderer.resolution - resolution) < 0.05) return false
  renderer.resolution = resolution
  renderer.resize(size.width, size.height)
  return true
}

/**
 * 回したときの位置の換算を差し込む。rotated() が true の間は、
 * キャンバスが時計回りに 90 度回っている(見た目の枠の幅 = もとの高さ)として換算する。
 */
export function installRotatedPointer(app: Application, rotated: () => boolean): void {
  const events = app.renderer.events
  const original = events.mapPositionToPoint.bind(events)
  events.mapPositionToPoint = (point, x, y) => {
    if (!rotated()) {
      original(point, x, y)
      return
    }
    const rect = app.canvas.getBoundingClientRect()
    // 時計回りに 90 度: もとの右向き(u)は下向きに、もとの下向き(v)は左向きになる
    const u = y - rect.top
    const v = rect.width - (x - rect.left)
    point.x = (u / rect.height) * SCREEN.width
    point.y = (v / rect.width) * SCREEN.height
  }
}
