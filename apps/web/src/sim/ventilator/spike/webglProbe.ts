/**
 * 描画の試作の診断: three.js を作る前に、別の小さなキャンバスで webgl2 と webgl が取れるかを確かめる。
 * 取れたら最大のテクスチャの大きさ・コンテキストの属性・版・GPU の名前を読み、すぐ WEBGL_lose_context で手放す。
 * 取れなければ webglcontextcreationerror の statusMessage を残す
 */
import { withGlSource, type GlKind } from './glContextCounter'

export interface GlProbe {
  ok: boolean
  /** webglcontextcreationerror の statusMessage(イベントが出なければ null) */
  status: string | null
  /** getContext が投げた例外(投げなければ空) */
  error: string
  maxTextureSize: number
  /** getContextAttributes() を「名前=値」で並べたもの */
  attributes: string
  version: string
  gpu: string
}

export interface WebglProbe {
  webgl2: GlProbe
  webgl: GlProbe
}

type Gl = WebGLRenderingContext | WebGL2RenderingContext

function _isGl(value: unknown): value is Gl {
  return (
    (typeof WebGLRenderingContext !== 'undefined' && value instanceof WebGLRenderingContext) ||
    (typeof WebGL2RenderingContext !== 'undefined' && value instanceof WebGL2RenderingContext)
  )
}

/** 例外を「名前: 文」にする */
export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`
  return String(error)
}

/** webglcontextcreationerror の statusMessage(無ければ空) */
export function contextStatus(event: Event): string {
  const status: unknown = Reflect.get(event, 'statusMessage')
  return typeof status === 'string' ? status : ''
}

function _attributes(gl: Gl): string {
  const attributes = gl.getContextAttributes()
  if (!attributes) return ''
  return Object.entries(attributes)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ')
}

function _probe(kind: GlKind): GlProbe {
  const result: GlProbe = {
    ok: false,
    status: null,
    error: '',
    maxTextureSize: 0,
    attributes: '',
    version: '',
    gpu: ''
  }
  const canvas = document.createElement('canvas')
  canvas.width = 16
  canvas.height = 16
  canvas.addEventListener('webglcontextcreationerror', event => {
    result.status = contextStatus(event)
  })
  let gl: unknown = null
  try {
    gl = withGlSource('probe', () => canvas.getContext(kind))
  } catch (error) {
    result.error = describeError(error)
  }
  if (!_isGl(gl)) return result
  result.ok = true
  result.maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE))
  result.attributes = _attributes(gl)
  result.version = String(gl.getParameter(gl.VERSION))
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  if (debug) result.gpu = String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return result
}

export function probeWebgl(): WebglProbe {
  return {
    webgl2: _probe('webgl2'),
    webgl: _probe('webgl')
  }
}
