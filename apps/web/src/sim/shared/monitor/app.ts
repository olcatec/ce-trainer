/**
 * モニタだけを 1 枚のキャンバスに出すときのアプリ。PixiJS は canvas(2D)の描画で作る
 * (WebGL はページ全体で three.js の 1 つだけにする決まり。docs/specs/ventilator-screen.md の「描画の仕組み」)。
 * ほかの PixiJS のアプリに入れるときは、これを使わず PatientMonitor を子として足す。
 */
import { Application } from 'pixi.js'
// eval を使わない描画に替える(本番の CSP は 'unsafe-eval' を許さない)
import 'pixi.js/unsafe-eval'
import { PatientMonitor, type PatientMonitorOptions } from './PatientMonitor'
import { MONITOR_THEME } from './theme'

export interface MonitorAppOptions extends PatientMonitorOptions {
  width: number
  height: number
  /**
   * 壁の時計でモニタの時計を進める(単独で動かす確かめ用)。シミュレータでは false にし、
   * シミュレーションの時計で advance を呼ぶ
   */
  autoAdvance?: boolean
}

export interface MonitorApp {
  app: Application
  monitor: PatientMonitor
  /** 論理の大きさを変える(キャンバスの座標・モニタの区画) */
  resize: (width: number, height: number) => void
  destroy: () => void
}

export async function createMonitorApp(
  canvas: HTMLCanvasElement,
  options: MonitorAppOptions
): Promise<MonitorApp> {
  const app = new Application()
  await app.init({
    preference: 'canvas',
    canvas,
    width: options.width,
    height: options.height,
    background: MONITOR_THEME.bg,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: false
  })
  const monitor = new PatientMonitor(options)
  app.stage.addChild(monitor)
  if (options.autoAdvance) app.ticker.add(ticker => monitor.advance(ticker.deltaMS))
  return {
    app,
    monitor,
    resize: (width, height) => {
      app.renderer.resize(width, height)
      monitor.setSize(width, height)
    },
    destroy: () => app.destroy({ removeView: false }, { children: true })
  }
}
