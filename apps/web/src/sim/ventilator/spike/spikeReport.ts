/**
 * 描画の試作の結果(コピーして送る文)。
 * 方式 A(keep): three.js のレンダラーを作ったまま、3D のタブを離れたら描くのを止めるだけ。
 * 方式 B(discard): 3D のタブを離れたらレンダラーを捨てる(forceContextLoss)。戻ったら作り直す。
 * 切り分けの方式 C(threeOnly): PixiJS を止めて(destroy してキャンバスも外す)three.js だけを作る。
 * 切り分けの方式 D(pixiWebgl): PixiJS を WebGL に固定して作り直してから three.js を作る。
 * 方式 E(pixiCanvas・既定): PixiJS を canvas(2D)の描画で作り、ページの WebGL は three.js の 1 つだけにする
 * (PixiJS が裏で作る試しの WebGL は pixiWebglGuard.ts で止め、事前の確認の WebGL も three.js が作れなかったときだけ作る)。
 * C・D・E の three.js は A と同じく作ったまま止める
 */
import type { Translate } from '@/i18n'
import type { GlContextCounts, GlKindCount, GlSource } from './glContextCounter'
import type { DurationSummary, RateSummary } from './rateMeter'
import type { GlProbe, WebglProbe } from './webglProbe'

export type SpikeMode = 'pixiCanvas' | 'keep' | 'discard' | 'threeOnly' | 'pixiWebgl'

/** ページを開いたときの方式 */
export const DEFAULT_SPIKE_MODE: SpikeMode = 'pixiCanvas'

/** PixiJS の作り方: 既定の順で選ぶ・WebGL に固定・canvas(2D)に固定・止める */
export type PixiConfig = 'auto' | 'webgl' | 'canvas' | 'off'

export function pixiConfigOf(mode: SpikeMode): PixiConfig {
  if (mode === 'threeOnly') return 'off'
  if (mode === 'pixiCanvas') return 'canvas'
  return mode === 'pixiWebgl' ? 'webgl' : 'auto'
}

/** WebGL の事前の確認を three.js を作る前にするか(方式 E は WebGL を three.js の 1 つにするため、作れなかったときだけ) */
export function probesBeforeThree(mode: SpikeMode): boolean {
  return mode !== 'pixiCanvas'
}

export interface SpikeCanvasReport {
  summary: RateSummary
  /** webglcontextlost と webglcontextrestored の回数(方式 B で自分から手放したときは数えない) */
  lost: number
  restored: number
}

/** three.js のレンダラーを作り方を変えて試した 1 回 */
export interface ThreeAttempt {
  /** 作り方(WebGLRenderer に渡した属性) */
  label: string
  ok: boolean
  /** 失敗の例外(「名前: 文」) */
  error: string
  /** webglcontextcreationerror の statusMessage(イベントが出なければ null) */
  status: string | null
}

export interface SpikeReport {
  mode: SpikeMode
  elapsedS: number
  /** 自動でタブを切り替える間隔(秒)。切っていれば null */
  autoSeconds: number | null
  tabSwitches: number
  /** 画面を離れた(別のアプリ・画面の消灯)回数と合計の秒 */
  hidden: { count: number; seconds: number }
  pixi: SpikeCanvasReport & {
    resolution: number
    width: number
    height: number
    config: PixiConfig
    /** 実際に使っているレンダラー(作れていなければ空) */
    renderer: string
    /** 作れなかった理由(作れていれば空) */
    failed: string
    /** 1 フレームの描画(renderer.render)にかかった時間 */
    renderMs: DurationSummary
    /** PixiJS が裏で WebGL を取ろうとして止めた回数(方式 E。pixiWebglGuard.ts) */
    webglBlocked: number
  }
  three: SpikeCanvasReport & {
    created: number
    gpu: string
    shadows: boolean
    /** 最後に作れなかった理由(「名前: 文」。作れていれば空) */
    reason: string
    attempts: ThreeAttempt[]
    /** three.js を作る前の、別のキャンバスでの確かめ(まだなら null) */
    probe: WebglProbe | null
  }
  /** ページを開いてから作った WebGL のコンテキストの数 */
  contexts: GlContextCounts
  /** navigator.gpu があるか */
  webgpu: boolean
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

function _modeLabel(t: Translate, mode: SpikeMode): string {
  if (mode === 'keep') return t('A(作ったまま止める)')
  if (mode === 'discard') return t('B(捨てて作り直す)')
  if (mode === 'threeOnly') return t('C(PixiJS を止めて three.js だけ)')
  if (mode === 'pixiWebgl') return t('D(PixiJS を WebGL に固定)')
  return t('E(PixiJS を canvas で描き、WebGL は three.js だけ)')
}

function _preference(t: Translate, config: PixiConfig): string {
  if (config === 'webgl') return t('webgl に固定')
  if (config === 'canvas') return t('canvas に固定(WebGL を使わない)')
  return t('指定なし(既定の順 webgl → webgpu → canvas)')
}

function _status(t: Translate, status: string | null): string {
  if (status === null) return t('(イベントなし)')
  return status || t('(空)')
}

function _attempt(t: Translate, attempt: ThreeAttempt, index: number): string {
  return attempt.ok
    ? '  ' + t('{n}. {options} → 成功', { n: index + 1, options: attempt.label })
    : '  ' +
        t('{n}. {options} → 失敗: {error}・statusMessage: {status}', {
          n: index + 1,
          options: attempt.label,
          error: attempt.error,
          status: _status(t, attempt.status)
        })
}

function _probe(t: Translate, kind: string, p: GlProbe): string[] {
  if (!p.ok) {
    return [
      t('事前の確認 {kind}: 取れない・statusMessage: {status}{error}', {
        kind,
        status: _status(t, p.status),
        error: p.error ? `・${p.error}` : ''
      })
    ]
  }
  return [
    t('事前の確認 {kind}: 取れた・MAX_TEXTURE_SIZE {size}・{version}・GPU {gpu}', {
      kind,
      size: p.maxTextureSize,
      version: p.version,
      gpu: p.gpu || t('(取れない)')
    }),
    '  ' + t('属性: {attributes}', { attributes: p.attributes })
  ]
}

function _count(c: GlKindCount): string {
  return `${c.ok}/${c.failed}`
}

function _contexts(t: Translate, counts: GlContextCounts): string[] {
  const labels: Record<GlSource, string> = {
    other: t('PixiJS など'),
    probe: t('事前の確認'),
    three: 'three.js'
  }
  const parts = (Object.keys(labels) as GlSource[]).map(
    source =>
      `${labels[source]} webgl2 ${_count(counts[source].webgl2)}・webgl ${_count(counts[source].webgl)}`
  )
  const total = (Object.keys(labels) as GlSource[]).reduce(
    (sum, source) => sum + counts[source].webgl2.ok + counts[source].webgl.ok,
    0
  )
  return [
    t(
      'WebGL のコンテキストを作った数: 合計 {total}(three.js {three}・事前の確認 {probe}・PixiJS など {other})',
      {
        total,
        three: counts.three.webgl2.ok + counts.three.webgl.ok,
        probe: counts.probe.webgl2.ok + counts.probe.webgl.ok,
        other: counts.other.webgl2.ok + counts.other.webgl.ok
      }
    ),
    t('作った WebGL のコンテキスト(作れた/取れない): {parts}', { parts: parts.join(' | ') })
  ]
}

function _pixi(t: Translate, r: SpikeReport): string[] {
  if (r.pixi.config === 'off') return [t('PixiJS: 止めている(方式 C)')]
  const lines = [
    t('PixiJS のレンダラー: {renderer}・指定: {preference}', {
      renderer: r.pixi.renderer || t('(まだ作っていない)'),
      preference: _preference(t, r.pixi.config)
    }),
    t(
      'PixiJS の 1 フレームの描画時間: 平均 {avg} ms・最大 {max} ms({frames} コマ。作ってから最初の {skipped} コマを除く)',
      {
        avg: r.pixi.renderMs.avgMs,
        max: r.pixi.renderMs.maxMs,
        frames: r.pixi.renderMs.frames,
        skipped: r.pixi.renderMs.skipped
      }
    )
  ]
  if (r.pixi.config === 'canvas') {
    lines.push(
      t('PixiJS が裏で WebGL を取ろうとして止めた: {count} 回(getTestContext など)', {
        count: r.pixi.webglBlocked
      })
    )
  }
  if (r.pixi.failed) lines.push(t('PixiJS の失敗: {reason}', { reason: r.pixi.failed }))
  return lines
}

function _three(t: Translate, r: SpikeReport): string[] {
  const { three } = r
  const lines = [
    t('three.js の影(shadowMap): {value}', { value: three.shadows ? t('使う') : t('使わない') })
  ]
  if (three.reason) lines.push(t('three.js の失敗: {reason}', { reason: three.reason }))
  if (three.attempts.length > 0) {
    lines.push(t('three.js の作り方の試し:'), ...three.attempts.map((a, i) => _attempt(t, a, i)))
  }
  if (three.probe) {
    lines.push(..._probe(t, 'webgl2', three.probe.webgl2), ..._probe(t, 'webgl', three.probe.webgl))
  } else if (!probesBeforeThree(r.mode)) {
    lines.push(t('事前の確認: しない(方式 E は three.js が作れなかったときだけ)'))
  } else lines.push(t('事前の確認: (まだ)'))
  return lines
}

export function formatSpikeReport(r: SpikeReport, t: Translate): string {
  const gpu = r.three.gpu || r.three.probe?.webgl2.gpu || r.three.probe?.webgl.gpu || ''
  return [
    t('方式: {mode}', { mode: _modeLabel(t, r.mode) }),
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
    ..._three(t, r),
    t(
      'コンテキストを失った: PixiJS {pixiLost} 回(戻った {pixiRestored})・three.js {threeLost} 回(戻った {threeRestored})',
      {
        pixiLost: r.pixi.lost,
        pixiRestored: r.pixi.restored,
        threeLost: r.three.lost,
        threeRestored: r.three.restored
      }
    ),
    ..._contexts(t, r.contexts),
    ..._pixi(t, r),
    t('navigator.gpu: {value}', { value: r.webgpu ? t('ある') : t('ない') }),
    r.heap
      ? t('JS のヒープ: いま {used} MB・最大 {max} MB', { used: r.heap.usedMb, max: r.heap.maxMb })
      : t('JS のヒープ: (取れない)'),
    r.hidden.count > 0 ? t('画面を離れた: {count} 回・{seconds} 秒', r.hidden) : '',
    t('PixiJS の描画先: {width}×{height}(細かさ {resolution})', {
      width: r.pixi.width,
      height: r.pixi.height,
      resolution: r.pixi.resolution
    }),
    `GPU: ${gpu || t('(取れない)')}`,
    t('画面: {viewport}', { viewport: r.viewport }),
    r.userAgent
  ]
    .filter(Boolean)
    .join('\n')
}
