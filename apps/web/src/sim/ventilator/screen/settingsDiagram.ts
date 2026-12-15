/**
 * 設定の「絵」の形(純粋な関数。2026-12-15 オーナー指示: 設定を、設定値から描いた模式の 1 呼吸の波形の各部分に置く。
 * 1 回換気量は流量の面・トリガーは立ち上がり・PEEP は基線・吸気時間は横の幅、など)。
 * 圧と流量の 2 つの模式の曲線を、設定値(調整中の値を含む)から作る。値を変えると形も変わる(吸気時間を延ばすと幅が延びる)。
 * 患者で決まる量(量規定の圧の高さ・流量の大きさ)は、形が分かる程度の目安で描き、数値は付けない。
 * 単位は 時間 = 秒・圧 = cmH2O・流量 = L/min。描く場所(ピクセル)は settingsDiagramView.ts が決める
 */
import type { DraftValue } from './panelModel'

export type DiagramPlot = 'pressure' | 'flow'
/** 札を置く段: 圧の上・圧と流量の間・流量の下 */
export type DiagramRail = 'top' | 'middle' | 'bottom'

export interface DiagramPoint {
  t: number
  v: number
}

/** 曲線の上の飾り(選んだ項目の飾りは色を変える) */
export type DiagramMark =
  /** 横の幅(吸気時間・ポーズ・周期など)。v の高さに両矢印 */
  | { kind: 'span'; field: string; plot: DiagramPlot; t0: number; t1: number; v: number }
  /** 横の破線(PEEP・吸気圧・終了基準など) */
  | { kind: 'level'; field: string; plot: DiagramPlot; t0: number; t1: number; v: number }
  /** 面(1 回換気量 = 吸気の流量の下の面) */
  | { kind: 'area'; field: string; plot: DiagramPlot; points: DiagramPoint[] }
  /** 点(トリガー・立ち上がり・流量の形) */
  | { kind: 'dot'; field: string; plot: DiagramPlot; t: number; v: number }

export interface DiagramAnchor {
  field: string
  rail: DiagramRail
  /** 札から線を引く先(曲線の上の場所) */
  plot: DiagramPlot
  t: number
  v: number
}

export interface SettingsDiagram {
  pressure: DiagramPoint[]
  flow: DiagramPoint[]
  /** 時間の軸の長さ(秒) */
  duration: number
  /** 圧の軸の上(cmH2O。下は 0) */
  pressureMax: number
  /** 流量の軸の上下(±L/min) */
  flowMax: number
  marks: DiagramMark[]
  anchors: DiagramAnchor[]
  /** 絵に置かない項目(モード・酸素濃度・無呼吸時間・NPPV の型・マスク。絵の横に並べる) */
  aside: string[]
}

/** 絵の横に並べる項目(波形の部分に対応しない) */
const _ASIDE = new Set(['mode', 'nppv_type', 'fio2_pct', 'apnea_ms', 'mask_type'])

const _CCM = 100
/** 呼吸の前の基線の長さ(トリガーの凹みを見せる) */
const _LEAD = 0.5
/** 次の呼吸の始まりを少し見せる長さ */
const _TAIL = 0.35
const _STEP = 0.02
/** 吸気の流量の減り方・呼気の流量の減り方の時定数(目安・秒) */
const _TAU_INSP = 0.25
const _TAU_EXP = 0.35
/** 自発の呼吸の吸気の流量の高さ(目安・L/min) */
const _SPONT_PEAK = 45

type Values = Record<string, DraftValue | undefined>

function _num(values: Values, field: string, fallback: number): number {
  const v = values[field]
  return typeof v === 'number' ? v : fallback
}

function _str(values: Values, field: string, fallback: string): string {
  const v = values[field]
  return typeof v === 'string' ? v : fallback
}

/** 曲線を組み立てる(時間の順に点を足す) */
class _Curve {
  readonly points: DiagramPoint[] = []
  push(t: number, v: number): void {
    this.points.push({ t, v })
  }
  /** t0〜t1 を f(経過秒) で埋める */
  fill(t0: number, t1: number, f: (dt: number) => number): void {
    for (let t = t0; t < t1; t += _STEP) this.push(t, f(t - t0))
    this.push(t1, f(t1 - t0))
  }
}

/** 圧規定・PS の 1 呼吸(立ち上がり → 平ら → 呼気)。終わりの時刻と流量の頂点を返す */
interface _PressureBreath {
  start: number
  /** 吸気の終わり(秒)。終了基準で終わるなら、その時刻 */
  end: number
  peakFlow: number
  /** 吸気の圧(絶対) */
  top: number
}

export interface DiagramInput {
  mode: string
  /** 項目の値(調整中なら調整中の値) */
  values: Values
  /** いまのモードで出す項目(この順で札を置く) */
  fields: string[]
}

export function settingsDiagram(input: DiagramInput): SettingsDiagram {
  const { mode, values } = input
  const fields = new Set(input.fields)
  const p = new _Curve()
  const f = new _Curve()
  const marks: DiagramMark[] = []
  const anchors: DiagramAnchor[] = []
  const anchor = (field: string, rail: DiagramRail, plot: DiagramPlot, t: number, v: number) => {
    if (fields.has(field)) anchors.push({ field, rail, plot, t, v })
  }
  const mark = (m: DiagramMark) => {
    if (fields.has(m.field)) marks.push(m)
  }

  const nppvType = _str(values, 'nppv_type', 'ST')
  const isNppv = mode === 'NPPV'
  const isAprv = mode === 'APRV'
  const peepField = isNppv ? 'epap_ccm' : isAprv ? 'aprv_low_ccm' : 'peep_ccm'
  const base = _num(values, peepField, 500) / _CCM
  const riseField = isNppv ? 'nppv_rise_ms' : 'rise_ms'
  const rise = Math.max(0.02, _num(values, riseField, 100) / 1000)
  const cyclePct = _num(values, 'psv_cycle_pct', 25)
  const triggerType = _str(values, 'trigger_type', 'flow')

  // 吸気の前の基線と、トリガーの凹み(圧は少し下がり、流量は少し入る)
  const trigger = (t: number, show: boolean) => {
    if (!show) {
      p.push(t, base)
      f.push(t, 0)
      return
    }
    p.push(t - 0.12, base)
    f.push(t - 0.12, 0)
    p.push(t - 0.04, base - 0.8)
    f.push(t - 0.04, 3)
    p.push(t, base - 0.4)
    f.push(t, 4)
  }

  // 圧規定・PS の吸気: 立ち上がり rise で top へ、流量は頂点から指数で減る。
  // endAt が決まっていればその時刻まで、無ければ流量が頂点の cyclePct % に落ちたら終える
  const pressureBreath = (
    start: number,
    top: number,
    peakFlow: number,
    endAt: number | null
  ): _PressureBreath => {
    const cycleT = -_TAU_INSP * Math.log(Math.max(0.05, cyclePct / 100))
    const length = endAt === null ? rise + cycleT : endAt - start
    const flowAt = (dt: number) =>
      dt < rise ? (peakFlow * dt) / rise : peakFlow * Math.exp(-(dt - rise) / _TAU_INSP)
    p.fill(start, start + length, dt => (dt < rise ? base + ((top - base) * dt) / rise : top))
    f.fill(start, start + length, flowAt)
    return { start, end: start + length, peakFlow, top }
  }

  // 呼気: 圧は基線へ、流量は負の頂点から 0 へ
  const expire = (t0: number, t1: number, peak: number, from: number) => {
    p.fill(t0, t1, dt => base + (from - base) * Math.exp(-dt / 0.06))
    f.fill(t0, t1, dt => -peak * Math.exp(-dt / _TAU_EXP))
  }

  let duration: number
  let pressureTop: number
  let flowMax: number

  if (isAprv) {
    const high = _num(values, 'aprv_high_ccm', 2500) / _CCM
    const tHigh = _num(values, 'aprv_high_ms', 4500) / 1000
    const tLow = _num(values, 'aprv_low_ms', 500) / 1000
    const start = _LEAD
    p.push(0, high)
    f.push(0, 0)
    // 低圧へ解放 → 低圧の時間 → 高圧へ戻る → 高圧の時間(自発の呼吸の小さな揺れ)
    p.fill(0, start, () => high)
    f.fill(0, start, () => 0)
    const releasePeak = Math.max(30, (high - base) * 4)
    p.fill(start, start + tLow, dt => base + (high - base) * Math.exp(-dt / 0.05))
    f.fill(start, start + tLow, dt => -releasePeak * Math.exp(-dt / 0.3))
    const back = start + tLow
    p.fill(back, back + tHigh, dt => (dt < rise ? base + ((high - base) * dt) / rise : high))
    f.fill(back, back + tHigh, dt => {
      const fill =
        dt < rise
          ? (releasePeak * 0.7 * dt) / rise
          : releasePeak * 0.7 * Math.exp(-(dt - rise) / 0.3)
      return fill + 6 * Math.sin((dt / 1.6) * Math.PI * 2) * Math.min(1, dt / 0.8)
    })
    const end = back + tHigh
    p.fill(end, end + _TAIL, dt => base + (high - base) * Math.exp(-dt / 0.05))
    f.fill(end, end + _TAIL, dt => -releasePeak * Math.exp(-dt / 0.3))
    duration = end + _TAIL
    pressureTop = high
    flowMax = releasePeak
    mark({ kind: 'level', field: 'aprv_high_ccm', plot: 'pressure', t0: back, t1: end, v: high })
    mark({ kind: 'level', field: 'aprv_low_ccm', plot: 'pressure', t0: 0, t1: duration, v: base })
    mark({ kind: 'span', field: 'aprv_low_ms', plot: 'pressure', t0: start, t1: back, v: base - 2 })
    mark({ kind: 'span', field: 'aprv_high_ms', plot: 'pressure', t0: back, t1: end, v: base - 2 })
    mark({
      kind: 'dot',
      field: 'rise_ms',
      plot: 'pressure',
      t: back + rise / 2,
      v: (base + high) / 2
    })
    anchor('aprv_high_ccm', 'top', 'pressure', back + tHigh * 0.55, high)
    anchor('rise_ms', 'top', 'pressure', back + rise / 2, (base + high) / 2)
    anchor('aprv_low_ccm', 'middle', 'pressure', start + tLow * 0.7, base)
    anchor('aprv_low_ms', 'middle', 'pressure', (start + back) / 2, base - 2)
    anchor('aprv_high_ms', 'middle', 'pressure', (back + end) / 2, base - 2)
  } else if (isNppv) {
    const ipap = _num(values, 'ipap_ccm', 1200) / _CCM
    const rate = _num(values, 'nppv_rate_bpm', 12)
    const period = 60 / Math.max(1, rate)
    const tiSet = _num(values, 'nppv_ti_ms', 1000) / 1000
    const tiMax = _num(values, 'nppv_max_ti_ms', 1500) / 1000
    const start = _LEAD
    p.fill(0, start - 0.12, () => base)
    f.fill(0, start - 0.12, () => 0)
    let breath: _PressureBreath
    if (nppvType === 'CPAP') {
      // CPAP: 圧は平らのまま、自発の呼吸の流量だけ
      trigger(start, false)
      const length = 1.2
      p.fill(start, start + length, () => base)
      f.fill(start, start + length, dt => _SPONT_PEAK * Math.sin((Math.PI * dt) / length))
      breath = { start, end: start + length, peakFlow: _SPONT_PEAK, top: base }
    } else {
      // S は患者のトリガーと終了基準(最大吸気時間まで)、T・S/T の強制は吸気時間で終える
      trigger(start, true)
      const peak = Math.max(30, (ipap - base) * 5)
      const cycled = start + rise - _TAU_INSP * Math.log(Math.max(0.05, cyclePct / 100))
      const end = nppvType === 'S' ? Math.min(cycled, start + tiMax) : start + tiSet
      breath = pressureBreath(start, ipap, peak, end)
    }
    const next = Math.max(breath.end + 1.0, start + period)
    expire(breath.end, next - 0.12, breath.peakFlow * 0.8, breath.top)
    trigger(next, nppvType !== 'CPAP')
    p.fill(next, next + _TAIL, dt => base + (breath.top - base) * Math.min(1, dt / rise))
    f.fill(next, next + _TAIL, dt => breath.peakFlow * Math.min(1, dt / rise))
    duration = next + _TAIL
    pressureTop = Math.max(ipap, base + 4)
    flowMax = breath.peakFlow
    mark({ kind: 'level', field: 'epap_ccm', plot: 'pressure', t0: 0, t1: duration, v: base })
    mark({ kind: 'level', field: 'ipap_ccm', plot: 'pressure', t0: start, t1: breath.end, v: ipap })
    mark({
      kind: 'span',
      field: 'nppv_rate_bpm',
      plot: 'pressure',
      t0: start,
      t1: next,
      v: pressureTop + 3
    })
    mark({
      kind: 'span',
      field: 'nppv_ti_ms',
      plot: 'pressure',
      t0: start,
      t1: start + tiSet,
      v: base - 2
    })
    mark({
      kind: 'span',
      field: 'nppv_max_ti_ms',
      plot: 'pressure',
      t0: start,
      t1: start + tiMax,
      v: base - 4
    })
    mark({
      kind: 'dot',
      field: 'nppv_rise_ms',
      plot: 'pressure',
      t: start + rise / 2,
      v: (base + ipap) / 2
    })
    const cycleFlow = (breath.peakFlow * cyclePct) / 100
    mark({
      kind: 'level',
      field: 'psv_cycle_pct',
      plot: 'flow',
      t0: start,
      t1: breath.end + 0.3,
      v: cycleFlow
    })
    anchor('ipap_ccm', 'top', 'pressure', (start + breath.end) / 2 + 0.1, ipap)
    anchor('nppv_rise_ms', 'top', 'pressure', start + rise / 2, (base + ipap) / 2)
    anchor('nppv_rate_bpm', 'top', 'pressure', (start + next) / 2, pressureTop + 3)
    anchor('epap_ccm', 'middle', 'pressure', breath.end + 0.6, base)
    anchor('nppv_ti_ms', 'middle', 'pressure', start + tiSet / 2, base - 2)
    anchor('nppv_max_ti_ms', 'middle', 'pressure', start + tiMax * 0.8, base - 4)
    anchor('psv_cycle_pct', 'bottom', 'flow', breath.end, cycleFlow)
  } else {
    // VCV・PCV・PSV・SIMV
    const volume = mode === 'VCV' || mode === 'SIMV_VC'
    const pressureMode = mode === 'PCV' || mode === 'SIMV_PC'
    const simv = mode === 'SIMV_VC' || mode === 'SIMV_PC'
    const psv = mode === 'PSV'
    const rate = _num(values, 'rate_bpm', 12)
    const period = 60 / Math.max(1, rate)
    const ti = _num(values, 'ti_ms', 1000) / 1000
    const pause = volume ? _num(values, 'pause_ms', 0) / 1000 : 0
    const ps = _num(values, 'ps_ccm', 800) / _CCM
    const start = _LEAD
    p.fill(0, start - 0.12, () => base)
    f.fill(0, start - 0.12, () => 0)
    trigger(start, true)
    let inspEnd: number
    let topP: number
    let peakFlow: number
    let vtArea: DiagramPoint[] = []
    if (volume) {
      // 量規定: 矩形は一定の流量・漸減は頂点から直線で減る。圧は流量の抵抗の分と、入った量の分で上がる(目安)
      const vt = _num(values, 'vt_ml', 450)
      const shape = _str(values, 'flow_shape', 'square')
      const flowL = (vt / 1000) * (60 / Math.max(0.2, ti))
      peakFlow = shape === 'decelerating' ? flowL * 2 : flowL
      const flowAt = (dt: number) =>
        shape === 'decelerating' ? peakFlow * (1 - dt / ti) : peakFlow
      const drive = Math.max(8, vt / 40)
      const resist = peakFlow / 12
      const pressureAt = (dt: number) => {
        const filled = shape === 'decelerating' ? 2 * (dt / ti) - (dt / ti) ** 2 : dt / ti
        return base + drive * filled + (resist * flowAt(dt)) / peakFlow
      }
      p.fill(start, start + ti, pressureAt)
      f.fill(start, start + ti, flowAt)
      vtArea = [
        { t: start, v: 0 },
        ...f.points.filter(pt => pt.t >= start && pt.t <= start + ti),
        { t: start + ti, v: 0 }
      ]
      topP = base + drive
      if (pause > 0) {
        p.fill(start + ti, start + ti + pause, () => base + drive)
        f.fill(start + ti, start + ti + pause, () => 0)
      }
      inspEnd = start + ti + pause
      pressureTop = base + drive + peakFlow / 12
    } else if (pressureMode) {
      const pinsp = _num(values, 'pinsp_ccm', 1500) / _CCM
      topP = base + pinsp
      peakFlow = Math.max(30, pinsp * 4)
      pressureBreath(start, topP, peakFlow, start + ti)
      inspEnd = start + ti
      pressureTop = topP
    } else {
      // PSV: 患者のトリガーで始まり、流量が頂点の終了基準 % に落ちたら終える
      topP = base + ps
      peakFlow = Math.max(30, ps * 5)
      inspEnd = pressureBreath(start, topP, peakFlow, null).end
      pressureTop = topP
    }
    flowMax = peakFlow
    let next: number
    let psBreath: _PressureBreath | null = null
    if (simv) {
      // SIMV: 強制換気の後に、PS で支える自発の呼吸を 1 つ
      const spont = inspEnd + Math.max(1.2, (period - (inspEnd - start)) * 0.45)
      expire(inspEnd, spont - 0.12, peakFlow * 0.8, p.points[p.points.length - 1]!.v)
      trigger(spont, true)
      psBreath = pressureBreath(spont, base + ps, Math.max(25, ps * 5), null)
      next = Math.max(psBreath.end + 1.0, start + period)
      expire(psBreath.end, next - 0.12, psBreath.peakFlow * 0.8, base + ps)
      pressureTop = Math.max(pressureTop, base + ps)
    } else if (psv) {
      next = inspEnd + 2.4
      expire(inspEnd, next - 0.12, peakFlow * 0.8, topP)
    } else {
      next = Math.max(inspEnd + 0.8, start + period)
      expire(inspEnd, next - 0.12, peakFlow * 0.8, p.points[p.points.length - 1]!.v)
    }
    trigger(next, true)
    p.fill(next, next + _TAIL, dt => base + (topP - base) * Math.min(1, dt / Math.max(rise, 0.15)))
    f.fill(next, next + _TAIL, dt => peakFlow * Math.min(1, dt / Math.max(rise, 0.1)))
    duration = next + _TAIL

    mark({ kind: 'level', field: 'peep_ccm', plot: 'pressure', t0: 0, t1: duration, v: base })
    if (!psv) {
      mark({
        kind: 'span',
        field: 'rate_bpm',
        plot: 'pressure',
        t0: start,
        t1: next,
        v: pressureTop + 3
      })
      mark({
        kind: 'span',
        field: 'ti_ms',
        plot: 'pressure',
        t0: start,
        t1: start + ti,
        v: base - 2
      })
      anchor('rate_bpm', 'top', 'pressure', start + (next - start) * 0.75, pressureTop + 3)
    }
    if (volume) {
      mark({ kind: 'area', field: 'vt_ml', plot: 'flow', points: vtArea })
      mark({
        kind: 'dot',
        field: 'flow_shape',
        plot: 'flow',
        t: start + ti * 0.5,
        v: vtArea[Math.floor(vtArea.length / 2)]?.v ?? peakFlow
      })
      if (pause > 0 || fields.has('pause_ms')) {
        mark({
          kind: 'span',
          field: 'pause_ms',
          plot: 'pressure',
          t0: start + ti,
          t1: start + ti + Math.max(pause, 0.05),
          v: topP + 1.5
        })
      }
      anchor('pause_ms', 'top', 'pressure', start + ti + Math.max(pause, 0.05) / 2, topP + 1.5)
      anchor('vt_ml', 'bottom', 'flow', start + ti * 0.3, peakFlow * 0.45)
      anchor('flow_shape', 'bottom', 'flow', start + ti * 0.7, peakFlow * (volume ? 0.9 : 0.5))
    }
    if (pressureMode) {
      mark({
        kind: 'level',
        field: 'pinsp_ccm',
        plot: 'pressure',
        t0: start,
        t1: start + ti,
        v: topP
      })
      anchor('pinsp_ccm', 'top', 'pressure', start + ti * 0.6, topP)
    }
    const psStart = psBreath ? psBreath.start : psv ? start : null
    if (psStart !== null) {
      const b = psBreath ?? { start, end: inspEnd, peakFlow, top: topP }
      mark({
        kind: 'level',
        field: 'ps_ccm',
        plot: 'pressure',
        t0: b.start,
        t1: b.end,
        v: base + ps
      })
      anchor('ps_ccm', 'top', 'pressure', (b.start + b.end) / 2 + 0.1, base + ps)
      const cycleFlow = (b.peakFlow * cyclePct) / 100
      mark({
        kind: 'level',
        field: 'psv_cycle_pct',
        plot: 'flow',
        t0: b.start,
        t1: b.end + 0.3,
        v: cycleFlow
      })
      anchor('psv_cycle_pct', 'bottom', 'flow', b.end, cycleFlow)
    }
    if (!volume) {
      const riseAt = psBreath && !pressureMode ? psBreath.start : start
      const riseTop = psBreath && !pressureMode ? base + ps : topP
      mark({
        kind: 'dot',
        field: 'rise_ms',
        plot: 'pressure',
        t: riseAt + rise / 2,
        v: (base + riseTop) / 2
      })
      anchor('rise_ms', 'top', 'pressure', riseAt + rise / 2, (base + riseTop) / 2)
    } else if (psBreath) {
      mark({
        kind: 'dot',
        field: 'rise_ms',
        plot: 'pressure',
        t: psBreath.start + rise / 2,
        v: base + ps / 2
      })
      anchor('rise_ms', 'top', 'pressure', psBreath.start + rise / 2, base + ps / 2)
    }
    anchor('peep_ccm', 'middle', 'pressure', Math.max(0.15, start - 0.3), base)
    if (!psv) anchor('ti_ms', 'middle', 'pressure', start + ti / 2, base - 2)
    // トリガー: 圧トリガーは圧の凹み、流量トリガーは流量の入り始め
    const pDot = triggerType === 'pressure'
    mark({
      kind: 'dot',
      field: 'pressure_trigger_ccm',
      plot: 'pressure',
      t: start - 0.04,
      v: base - 0.8
    })
    mark({ kind: 'dot', field: 'flow_trigger_mlpm', plot: 'flow', t: start, v: 4 })
    anchor(
      'trigger_type',
      'middle',
      pDot ? 'pressure' : 'flow',
      start - 0.04,
      pDot ? base - 0.8 : 4
    )
    anchor('pressure_trigger_ccm', 'middle', 'pressure', start - 0.04, base - 0.8)
    anchor('flow_trigger_mlpm', 'bottom', 'flow', start, 4)
  }

  const aside = input.fields.filter(field => _ASIDE.has(field))
  // 札の場所が決まらなかった項目も、横に並べて押せるようにする
  for (const field of input.fields) {
    if (!_ASIDE.has(field) && !anchors.some(a => a.field === field)) aside.push(field)
  }
  return {
    pressure: p.points,
    flow: f.points,
    duration,
    pressureMax: Math.max(
      20,
      Math.ceil((Math.max(pressureTop, ...p.points.map(pt => pt.v)) + 6) / 5) * 5
    ),
    // 軸は描いた曲線が収まる大きさ(目安の頂点より、自発の呼吸や解放の流量が大きいことがある)
    flowMax: Math.max(30, flowMax, ...f.points.map(pt => Math.abs(pt.v))) * 1.15,
    marks,
    anchors,
    aside
  }
}
