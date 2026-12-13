/**
 * 描画の試作の結果(コピーして送る文)。
 * 方式 A(keep): three.js のレンダラーを作ったまま、3D のタブを離れたら描くのを止めるだけ。
 * 方式 B(discard): 3D のタブを離れたらレンダラーを捨てる(forceContextLoss)。戻ったら作り直す
 */
import type { Translate } from '@/i18n'
import type { RateSummary } from './rateMeter'

export type SpikeMode = 'keep' | 'discard'

export interface SpikeCanvasReport {
  summary: RateSummary
  /** webglcontextlost と webglcontextrestored の回数(方式 B で自分から手放したときは数えない) */
  lost: number
  restored: number
}

export interface SpikeReport {
  mode: SpikeMode
  elapsedS: number
  /** 自動でタブを切り替える間隔(秒)。切っていれば null */
  autoSeconds: number | null
  tabSwitches: number
  /** 画面を離れた(別のアプリ・画面の消灯)回数と合計の秒 */
  hidden: { count: number; seconds: number }
  pixi: SpikeCanvasReport & { resolution: number; width: number; height: number }
  three: SpikeCanvasReport & { created: number; gpu: string }
  /** JS のヒープ(MB。Chrome だけ) */
  heap: { usedMb: number; maxMb: number } | null
  viewport: string
  userAgent: string
}

/** 秒を「分:秒」にする */
export function formatElapsed(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function _rate(t: Translate, label: string, s: RateSummary): string {
  return t(
    '{label}: 平均 {fps} fps・10 秒ごとの最低 {min} fps・遅れ {late} コマ・最長 {worst} ms',
    {
      label,
      fps: s.fps,
      min: s.minWindowFps ?? '—',
      late: s.longFrames,
      worst: s.worstMs
    }
  )
}

export function formatSpikeReport(r: SpikeReport, t: Translate): string {
  return [
    t('方式: {mode}', {
      mode: r.mode === 'keep' ? t('A(作ったまま止める)') : t('B(捨てて作り直す)')
    }),
    t('経過: {time}・タブの切り替え {switches} 回・自動: {auto}', {
      time: formatElapsed(r.elapsedS),
      switches: r.tabSwitches,
      auto: r.autoSeconds === null ? t('切') : t('{seconds} 秒ごと', { seconds: r.autoSeconds })
    }),
    _rate(t, 'PixiJS', r.pixi.summary),
    _rate(t, 'three.js', r.three.summary),
    t('three.js を描いた時間: {seconds} 秒・レンダラーを作った回数: {created}', {
      seconds: r.three.summary.activeSeconds,
      created: r.three.created
    }),
    t(
      'コンテキストを失った: PixiJS {pixiLost} 回(戻った {pixiRestored})・three.js {threeLost} 回(戻った {threeRestored})',
      {
        pixiLost: r.pixi.lost,
        pixiRestored: r.pixi.restored,
        threeLost: r.three.lost,
        threeRestored: r.three.restored
      }
    ),
    r.heap
      ? t('JS のヒープ: いま {used} MB・最大 {max} MB', { used: r.heap.usedMb, max: r.heap.maxMb })
      : t('JS のヒープ: (取れない)'),
    r.hidden.count > 0 ? t('画面を離れた: {count} 回・{seconds} 秒', r.hidden) : '',
    t('PixiJS の描画先: {width}×{height}(細かさ {resolution})', {
      width: r.pixi.width,
      height: r.pixi.height,
      resolution: r.pixi.resolution
    }),
    `GPU: ${r.three.gpu || t('(取れない)')}`,
    t('画面: {viewport}', { viewport: r.viewport }),
    r.userAgent
  ]
    .filter(Boolean)
    .join('\n')
}
