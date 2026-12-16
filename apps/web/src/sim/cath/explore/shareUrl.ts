/**
 * 「冠動脈を作って学ぶ」の状態を URL の # の後ろに載せる(2026-12-16 オーナー決定: リンクで共有・サーバーに保存しない)。
 * 形は版つきの短い JSON を base64url にしたもの。読むときは値を範囲に収め、知らない項目・壊れた値は捨てる。
 * 走行は種から作るので、作り方の表(quiz/variantTables.ts・variantExtremes.ts)を変えたら同じリンクでも形が変わる。
 * 表を変えるときは SHARE_VERSION を上げる(古い版のリンクは、種と病変はそのまま・走行は今の表で開く)
 */
import type { VesselName } from '../aortaCore'
import { SEGMENT_LABELS } from '../coronaryCore'
import {
  CALCIFICATIONS,
  DISSECTIONS,
  MORPHOLOGIES,
  normalizeLesion,
  SEVERITIES
} from '../lab/lesionControls'
import type { CollateralSpec, CtoSpec, LesionSpec } from '../lesionSpec'
import { clampAngles } from '../quiz/angleControl'
import {
  INITIAL_VIEW,
  MAX_LESIONS,
  SEED_MAX,
  type DominanceChoice,
  type ExploreState
} from './state'

/** リンクの形の版 */
export const SHARE_VERSION = 1

const _DOMINANCE: Record<string, DominanceChoice> = {
  a: 'auto',
  r: 'right',
  b: 'balanced',
  l: 'left'
}
const _DOMINANCE_CODE = Object.fromEntries(
  Object.entries(_DOMINANCE).map(([code, value]) => [value, code])
) as Record<DominanceChoice, string>

const _SEGMENTS: readonly string[] = SEGMENT_LABELS.slice(1)

function _base64url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function _fromBase64url(code: string): string {
  const padded = code.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
  return new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0)))
}

/** 状態 → # の後ろ(# は含まない) */
export function encodeState(state: ExploreState): string {
  const body = {
    v: SHARE_VERSION,
    s: state.seed,
    d: _DOMINANCE_CODE[state.dominance],
    l: state.lesions,
    a: [state.angles.lao, state.angles.cranial],
    c: state.vessel === 'rca' ? 'r' : 'l',
    ...(state.dual ? { u: 1 } : {})
  }
  return _base64url(JSON.stringify(body))
}

const _isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** 整数にして範囲に収める(数でなければ null) */
function _int(value: unknown, low: number, high: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(high, Math.max(low, Math.round(value)))
}

function _oneOf<T extends string>(value: unknown, list: readonly T[]): T | undefined {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
    ? (value as T)
    : undefined
}

function _collateral(raw: unknown): CollateralSpec | null {
  if (!_isObject(raw)) return null
  const kind = _oneOf(raw.kind, ['septal', 'epicardial'] as const)
  const donor = _oneOf(raw.donor, _SEGMENTS)
  const recipient = _oneOf(raw.recipient, _SEGMENTS)
  const werner = _int(raw.werner_cc, 0, 2)
  const rentrop = _int(raw.rentrop, 0, 3)
  if (!kind || !donor || !recipient || werner === null || rentrop === null) return null
  return { kind, donor, recipient, werner_cc: werner, rentrop }
}

function _cto(raw: unknown): CtoSpec | undefined {
  if (!_isObject(raw)) return undefined
  const collateral = Array.isArray(raw.collaterals) ? _collateral(raw.collaterals[0]) : null
  return {
    stump: _oneOf(raw.stump, ['tapered', 'blunt'] as const) ?? 'tapered',
    calcification:
      _oneOf(
        raw.calcification,
        CALCIFICATIONS.map(c => c.value)
      ) ?? 'mild',
    bend_gt45: raw.bend_gt45 === true,
    bridging: _int(raw.bridging, 0, 6) ?? 0,
    collaterals: collateral ? [collateral] : []
  }
}

/** 読んだ病変を、範囲に収めてそろった組み合わせにする(区域・狭窄度が読めなければ null) */
export function sanitizeLesion(raw: unknown): LesionSpec | null {
  if (!_isObject(raw)) return null
  const segment = _oneOf(raw.segment, _SEGMENTS)
  const severity = SEVERITIES.find(s => s > 0 && s === raw.severity_pct)
  if (!segment || severity === undefined) return null
  const lesion: LesionSpec = {
    segment,
    kind: _oneOf(raw.kind, ['stenosis', 'cto', 'acute_occlusion'] as const) ?? 'stenosis',
    position_pct: _int(raw.position_pct, 0, 100) ?? 50,
    severity_pct: severity,
    length_dmm: _int(raw.length_dmm, 30, 400) ?? 80,
    eccentricity_pct: _int(raw.eccentricity_pct, 0, 100) ?? 0
  }
  const morphology = _oneOf(
    raw.morphology,
    MORPHOLOGIES.map(m => m.value)
  )
  if (morphology) lesion.morphology = morphology
  const calcification = _oneOf(
    raw.calcification,
    CALCIFICATIONS.map(c => c.value)
  )
  if (calcification) lesion.calcification = calcification
  const thrombus = _int(raw.thrombus, 0, 5)
  if (thrombus) lesion.thrombus = thrombus
  const dissection = _oneOf(
    raw.dissection,
    DISSECTIONS.flatMap(d => (d.value ? [d.value] : []))
  )
  if (dissection) lesion.dissection = dissection
  const cto = _cto(raw.cto)
  if (cto) lesion.cto = cto
  return normalizeLesion(lesion, lesion)
}

/** # の後ろ → 状態(読めなければ null。fallbackSeed は種が読めないときの種) */
export function decodeState(hash: string, fallbackSeed: number): ExploreState | null {
  const code = hash.replace(/^#/, '')
  if (!code) return null
  let body: unknown
  try {
    body = JSON.parse(_fromBase64url(code))
  } catch {
    return null
  }
  if (!_isObject(body) || typeof body.v !== 'number') return null
  const lesions = (Array.isArray(body.l) ? body.l : [])
    .map(sanitizeLesion)
    .filter((lesion): lesion is LesionSpec => lesion !== null)
    // 1 つの区域に 1 つ(同じ区域は最初のもの)
    .filter((lesion, i, all) => all.findIndex(item => item.segment === lesion.segment) === i)
    .slice(0, MAX_LESIONS)
  const angles = Array.isArray(body.a) ? body.a : []
  const lao = _int(angles[0], -180, 180)
  const cranial = _int(angles[1], -90, 90)
  return {
    seed: _int(body.s, 1, SEED_MAX) ?? fallbackSeed,
    // 継承した値(__proto__・toString など)を拾わないよう、自前のキーだけを引く
    dominance:
      (typeof body.d === 'string' && Object.hasOwn(_DOMINANCE, body.d) && _DOMINANCE[body.d]) ||
      'auto',
    lesions,
    angles:
      lao === null || cranial === null ? { ...INITIAL_VIEW.angles } : clampAngles({ lao, cranial }),
    vessel: (body.c === 'r' ? 'rca' : 'lca') satisfies VesselName,
    dual: body.u === 1
  }
}
