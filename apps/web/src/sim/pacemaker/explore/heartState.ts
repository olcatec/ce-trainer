/**
 * バーチャルペースメーカプログラマの心臓のパネルの状態。人が読む単位(/分・ms・µV・Ω)で持ち、
 * 変えた項目だけをコアのコマンド(patch_heart・patch_lead。エンジン 0.11.0)にする
 */
import type { Command } from '../types'
import type { HeartPatch, LeadPatch } from '../scenarioDoc'
import { BASE_HEART, BASE_LEADS } from './baseScenario'

export type AvBlockType = 'none' | 'wenckebach' | 'mobitz2' | 'complete'
/** 心室期外収縮の出方(なし・N 拍ごと・ランダム) */
export type PvcMode = 'none' | 'every' | 'random'

export interface HeartState {
  /** 洞調律・心房細動・洞停止(ずっと。洞結節が興奮しない) */
  rhythm: 'sinus' | 'af' | 'arrest'
  /** 洞結節のレート(/分) */
  sinusRate: number
  /** 速歩のときの洞結節のレート(/分)。0 は上がらない(変時性不全) */
  activeRate: number
  /** 洞停止: この数の拍ごとに止まる。0 はなし */
  pauseEvery: number
  pauseMs: number
  avBlock: AvBlockType
  avConductionMs: number
  /** 2 度房室ブロック: この数の心房の興奮ごとに 1 つ抜ける */
  blockEvery: number
  wenckebachIncrementMs: number
  /** 房室結節の不応期(心房細動のときの心室のレートを決める) */
  avNodeErpMs: number
  /** 補充調律のレート(/分)。0 はなし */
  escapeRate: number
  /** 室房伝導の時間。0 はなし */
  vaConductionMs: number
  aErpMs: number
  vErpMs: number
  pvcMode: PvcMode
  /** N 拍ごと: この数の心室の拍ごとに 1 つが PVC(2 は二段脈) */
  pvcEvery: number
  /** ランダム: PVC でない心室の拍の後に PVC が出る確率(%) */
  pvcPercent: number
  /** PVC の連結期(先の心室の拍から PVC まで。ms) */
  pvcCouplingMs: number
}

export interface LeadState {
  /** 基電流(nA)。閾値の電圧は抵抗とパルス幅で決まる(thresholdVolts) */
  rheobaseNa: number
  impedanceOhm: number
  /** 心房は P 波、心室は R 波の波高(µV) */
  waveUv: number
  /** T 波(心室リード。µV)。0 はなし */
  tWaveUv: number
  /** 遠隔 R 波(心房リード。µV)。0 はなし */
  farFieldUv: number
  /** 心室の興奮から遠隔 R 波を拾うまで(ms) */
  farFieldDelayMs: number
  /** クロストーク(心室リード。µV)。0 はなし */
  crosstalkUv: number
  /** 出力にかかわらず刺激が届かない確率(%。断線) */
  intermittentPercent: number
  /** 心室期外収縮の R 波の波高(心室リード。µV)。心房リードでは使わない */
  pvcWaveUv: number
}

export interface VirtualState {
  heart: HeartState
  leads: { a: LeadState; v: LeadState }
}

/** 時値(もとのリードと同じ。パネルでは変えない) */
const _CHRONAXIE_US = BASE_LEADS.v.chronaxie_us
/** 閾値を出すパルス幅 */
export const THRESHOLD_PULSE_WIDTH_US = 400
const _NANOVOLTS_PER_CV = 10_000_000

/** パルス幅ごとの閾値(0.01 V)。コアの Lead::threshold_cv と同じ式(I = I_rh × (1 + 時値 / パルス幅)・V = I × R) */
export function thresholdCv(
  lead: Pick<LeadState, 'rheobaseNa' | 'impedanceOhm'>,
  pulseWidthUs = THRESHOLD_PULSE_WIDTH_US
): number {
  const pw = Math.max(1, pulseWidthUs)
  return Math.ceil(
    (lead.rheobaseNa * (pw + _CHRONAXIE_US) * Math.max(1, lead.impedanceOhm)) /
      (pw * _NANOVOLTS_PER_CV)
  )
}

/** 0.4 ms での閾値を volts にする基電流(nA) */
export function rheobaseFor(volts: number, impedanceOhm: number): number {
  const cv = Math.round(volts * 100)
  const rheobase = Math.floor(
    (cv * THRESHOLD_PULSE_WIDTH_US * _NANOVOLTS_PER_CV) /
      ((THRESHOLD_PULSE_WIDTH_US + _CHRONAXIE_US) * impedanceOhm)
  )
  // 抵抗が低いまま閾値を高くすると、コアの基電流の上限を超える(超えた分は上限で止める)
  return clamp(rheobase, LEAD_RANGES.rheobaseNa)
}

const _rate = (cycleMs: number) => Math.round(60_000 / cycleMs)
const _cycle = (rate: number) => Math.round(60_000 / rate)

/** もとのシナリオの状態 */
export function baseState(): VirtualState {
  return {
    heart: {
      rhythm: BASE_HEART.atrial_rhythm,
      sinusRate: _rate(BASE_HEART.sinus_cycle_ms),
      activeRate: _rate(BASE_HEART.sinus_cycle_active_ms),
      pauseEvery: 0,
      pauseMs: BASE_HEART.sinus_pause_ms,
      avBlock: BASE_HEART.av_block,
      avConductionMs: BASE_HEART.av_conduction_ms,
      blockEvery: BASE_HEART.block_every,
      wenckebachIncrementMs: BASE_HEART.wenckebach_increment_ms,
      avNodeErpMs: BASE_HEART.av_node_erp_ms,
      escapeRate: _rate(BASE_HEART.escape_cycle_ms),
      vaConductionMs: 0,
      aErpMs: BASE_HEART.a_erp_ms,
      vErpMs: BASE_HEART.v_erp_ms,
      pvcMode: 'none',
      pvcEvery: 2,
      pvcPercent: 10,
      pvcCouplingMs: 450
    },
    leads: {
      a: {
        rheobaseNa: BASE_LEADS.a.rheobase_na,
        impedanceOhm: BASE_LEADS.a.impedance_ohm,
        waveUv: BASE_LEADS.a.p_wave_uv,
        tWaveUv: 0,
        farFieldUv: 0,
        farFieldDelayMs: BASE_LEADS.a.far_field_delay_ms,
        crosstalkUv: 0,
        intermittentPercent: 0,
        pvcWaveUv: 0
      },
      v: {
        rheobaseNa: BASE_LEADS.v.rheobase_na,
        impedanceOhm: BASE_LEADS.v.impedance_ohm,
        waveUv: BASE_LEADS.v.r_wave_uv,
        tWaveUv: 0,
        farFieldUv: 0,
        farFieldDelayMs: 30,
        crosstalkUv: 0,
        intermittentPercent: 0,
        pvcWaveUv: BASE_LEADS.v.r_wave_uv
      }
    }
  }
}

/** 心臓の状態を、コアの patch_heart の全項目にする */
function _heartPatch(heart: HeartState): Required<Omit<HeartPatch, 'af_cycle_ms'>> {
  return {
    atrial_rhythm: heart.rhythm,
    sinus_cycle_ms: _cycle(heart.sinusRate),
    // 0 は「なし」。スライダーの小さすぎる値は、コアの範囲の端に寄せる
    sinus_cycle_active_ms: heart.activeRate > 0 ? _cycle(Math.max(20, heart.activeRate)) : 0,
    sinus_pause_every: heart.pauseEvery,
    sinus_pause_ms: heart.pauseMs,
    av_block: heart.avBlock,
    av_conduction_ms: heart.avConductionMs,
    block_every: heart.blockEvery,
    wenckebach_increment_ms: heart.wenckebachIncrementMs,
    av_node_erp_ms: heart.avNodeErpMs,
    escape_cycle_ms: heart.escapeRate > 0 ? _cycle(Math.max(15, heart.escapeRate)) : 0,
    va_conduction_ms: heart.vaConductionMs > 0 ? Math.max(50, heart.vaConductionMs) : 0,
    a_erp_ms: heart.aErpMs,
    v_erp_ms: heart.vErpMs,
    overdrive_suppression_ms: BASE_HEART.overdrive_suppression_ms,
    // 出方の切り替えは、もう一方を 0(なし)にして同じコマンドで送る
    pvc_every: heart.pvcMode === 'every' ? Math.max(2, heart.pvcEvery) : 0,
    pvc_percent: heart.pvcMode === 'random' ? Math.max(1, heart.pvcPercent) : 0,
    // 連結期は心室の不応期より長くないと出ない(コアが断る)ので、不応期の外へ寄せる
    pvc_coupling_ms: Math.max(heart.pvcCouplingMs, heart.vErpMs + 10)
  }
}

function _leadPatch(chamber: 'a' | 'v', lead: LeadState): Omit<LeadPatch, 'chronaxie_us'> {
  const common = {
    chamber,
    rheobase_na: lead.rheobaseNa,
    impedance_ohm: lead.impedanceOhm,
    intermittent_failure_percent: lead.intermittentPercent
  }
  return chamber === 'a'
    ? {
        ...common,
        p_wave_uv: lead.waveUv,
        far_field_uv: lead.farFieldUv,
        far_field_delay_ms: lead.farFieldDelayMs
      }
    : {
        ...common,
        r_wave_uv: lead.waveUv,
        t_wave_uv: lead.tWaveUv,
        crosstalk_uv: lead.crosstalkUv,
        pvc_r_wave_uv: lead.pvcWaveUv
      }
}

/** 2 つのオブジェクトの、値が変わった項目だけ */
function _changed<T extends object>(before: T, after: T): Partial<T> {
  const out: Partial<T> = {}
  for (const key of Object.keys(after) as (keyof T)[])
    if (before[key] !== after[key]) out[key] = after[key]
  return out
}

/** prev から next へ変えるコマンド(変わった項目だけ。変わらなければ空) */
export function patchCommands(prev: VirtualState, next: VirtualState): Command[] {
  const commands: Command[] = []
  const heart = _changed(_heartPatch(prev.heart), _heartPatch(next.heart))
  if (Object.keys(heart).length > 0) commands.push({ type: 'patch_heart', ...heart })
  for (const chamber of ['a', 'v'] as const) {
    // chamber は両方で同じなので、差分には入らない
    const lead = _changed(
      _leadPatch(chamber, prev.leads[chamber]),
      _leadPatch(chamber, next.leads[chamber])
    )
    if (Object.keys(lead).length > 0) commands.push({ type: 'patch_lead', chamber, ...lead })
  }
  return commands
}

/** パネルの入力の範囲(URL から戻すときにも使う)。[最小, 最大, 刻み] */
export const HEART_RANGES: Record<
  Exclude<keyof HeartState, 'rhythm' | 'avBlock' | 'pvcMode'>,
  [number, number, number]
> = {
  sinusRate: [20, 190, 1],
  activeRate: [0, 180, 1],
  pauseEvery: [0, 20, 1],
  pauseMs: [500, 6000, 100],
  avConductionMs: [40, 600, 10],
  blockEvery: [2, 12, 1],
  wenckebachIncrementMs: [0, 200, 10],
  avNodeErpMs: [0, 2000, 50],
  escapeRate: [0, 100, 1],
  vaConductionMs: [0, 600, 10],
  aErpMs: [100, 500, 10],
  vErpMs: [150, 500, 10],
  pvcEvery: [2, 10, 1],
  pvcPercent: [1, 100, 1],
  pvcCouplingMs: [250, 1500, 10]
}

export const LEAD_RANGES: Record<keyof LeadState, [number, number, number]> = {
  rheobaseNa: [1_000, 50_000_000, 1],
  impedanceOhm: [100, 3000, 10],
  waveUv: [0, 20_000, 100],
  tWaveUv: [0, 5000, 100],
  farFieldUv: [0, 5000, 100],
  farFieldDelayMs: [0, 300, 10],
  crosstalkUv: [0, 5000, 100],
  intermittentPercent: [0, 100, 5],
  pvcWaveUv: [0, 20_000, 100]
}

/** 閾値の電圧(V。0.4 ms)の範囲 */
export const THRESHOLD_RANGE: [number, number, number] = [0.1, 10, 0.1]

export const clamp = (value: number, [min, max]: readonly [number, number, number]) =>
  Math.min(max, Math.max(min, value))

/** 範囲に収め、刻みに丸める(URL から読んだ値。コアは整数しか受け付けない) */
export function snap(value: number, range: readonly [number, number, number]): number {
  const [min, , step] = range
  return clamp(min + Math.round((value - min) / step) * step, range)
}
