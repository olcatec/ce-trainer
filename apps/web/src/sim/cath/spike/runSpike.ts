/**
 * X 線レンダラーの実機の測定(計画の手順 1)。最初の 20 秒は制限なしで描いて余裕を測り、
 * その後は本番と同じ 15 fps で最長 5 分描いて、コマ落ちと発熱での落ち込みを見る
 */
import { angleLabel, type CarmAngles } from '../xray/carmCamera'
import { VesselLayer, POINT_STRIDE } from '../xray/vesselLayer'
import { XrayRenderer } from '../xray/XrayRenderer'
import { FrameStats, type StatsSummary } from './frameStats'
import { addTestBackground } from './testBackground'
import { animateTestTree, buildTestTree } from './testTree'

const _FREE_MS = 20_000
const _TOTAL_MS = 5 * 60_000
const _FRAME_MS = 1000 / 15
const _VIEWS: CarmAngles[] = [
  { lao: -30, cranial: -25 },
  { lao: 50, cranial: 30 },
  { lao: 45, cranial: -30 },
  { lao: -30, cranial: 30 }
]

export interface SpikeReport {
  userAgent: string
  capabilities: XrayRenderer['capabilities']
  triangles: { vessels: number; background: number }
  free: StatsSummary | null
  capped: StatsSummary | null
  contextLost: boolean
  /** 画面を離れて描画が止まった回数と、その合計の時間(秒)。測定からは除いている */
  pauses: number
  pausedSeconds: number
}

export interface SpikeHandle {
  stop(): void
  report(): SpikeReport
}

export function runSpike(
  canvas: HTMLCanvasElement,
  onUpdate: (report: SpikeReport, phase: string, view: string) => void
): SpikeHandle {
  const xray = new XrayRenderer(canvas)
  const tree = buildTestTree()
  const vessels = new VesselLayer(tree.branches, 'iodine')
  const catheter = new VesselLayer(
    [{ first: 0, count: tree.catheter.length / POINT_STRIDE }],
    'catheter'
  )
  catheter.update(tree.catheter)
  xray.scene.add(vessels.mesh, catheter.mesh)
  const background = addTestBackground(xray.scene, xray.params.sourceToIso)
  const points = new Float32Array(tree.points * POINT_STRIDE)
  const free = new FrameStats(50)
  const capped = new FrameStats(100)
  let contextLost = false
  let running = xray.capabilities.ok
  let started = -1
  let lastDraw = -Infinity
  let frame = 0
  let pauses = 0
  let pausedMs = 0
  let hiddenAt = -1

  // 画面を離れる(別のアプリ・画面の消灯)と、ブラウザが描画を止める。その時間は遅れとして数えない
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = performance.now()
    } else if (hiddenAt >= 0) {
      const gap = performance.now() - hiddenAt
      hiddenAt = -1
      pauses++
      pausedMs += gap
      if (started >= 0) started += gap
      lastDraw = -Infinity
      free.skip(gap)
      capped.skip(gap)
    }
  })

  const report = (): SpikeReport => ({
    userAgent: navigator.userAgent,
    capabilities: xray.capabilities,
    triangles: { vessels: (vessels.segments + catheter.segments) * 12, background },
    free: started < 0 ? null : free.summary(),
    capped: started < 0 ? null : capped.summary(),
    contextLost,
    pauses,
    pausedSeconds: Math.round(pausedMs / 100) / 10
  })

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    contextLost = true
    running = false
    onUpdate(report(), '描画のコンテキストを失いました', '')
  })

  const tick = (now: number) => {
    if (!running) return
    if (started < 0) started = now
    const elapsed = now - started
    const isFree = elapsed < _FREE_MS
    if (isFree || now - lastDraw >= _FRAME_MS - 1) {
      const seconds = elapsed / 1000
      const view = _VIEWS[Math.floor(seconds / 7) % _VIEWS.length]!
      const before = performance.now()
      animateTestTree(tree, seconds, points)
      vessels.update(points)
      xray.setView(view)
      xray.render(frame++)
      ;(isFree ? free : capped).add(now, performance.now() - before)
      lastDraw = now
      if (frame % 15 === 0) {
        onUpdate(report(), isFree ? '制限なし(余裕の測定)' : '15 fps(本番と同じ)', angleLabel(view))
      }
    }
    if (elapsed >= _TOTAL_MS) {
      running = false
      onUpdate(report(), '測定が終わりました', '')
      return
    }
    requestAnimationFrame(tick)
  }

  if (running) requestAnimationFrame(tick)
  else onUpdate(report(), `この端末ではその場で描けません: ${xray.capabilities.reason}`, '')

  return {
    stop() {
      running = false
      onUpdate(report(), '止めました', '')
    },
    report
  }
}
