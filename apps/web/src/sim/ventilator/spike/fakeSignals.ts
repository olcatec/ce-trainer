/**
 * 描画の試作(/ventilator/spike/)の仮の波形と数値。本物の生理ではなく、描く量を本番に近づけるためだけのもの。
 * 波形は時間(秒)から帯の中の高さ(-1〜1)を返す。WebAssembly は使わない
 */

export type SignalId = 'ecg' | 'art' | 'pleth' | 'co2' | 'paw' | 'flow' | 'volume'

/** 心拍の周期(75 回/分)と呼吸の周期(15 回/分)・吸気の時間(秒) */
export const HEART_PERIOD_S = 0.8
export const BREATH_PERIOD_S = 4
export const INSPIRATION_S = 1.2

/** 周期の中の位置(0〜1 未満)。負の時間でも正しく返す */
export function phaseOf(timeS: number, periodS: number): number {
  const phase = (timeS % periodS) / periodS
  return phase < 0 ? phase + 1 : phase
}

function _bump(x: number, center: number, width: number): number {
  const d = (x - center) / width
  return Math.exp(-d * d)
}

function _ecg(p: number): number {
  return (
    0.12 * _bump(p, 0.12, 0.03) -
    0.12 * _bump(p, 0.24, 0.008) +
    0.95 * _bump(p, 0.26, 0.01) -
    0.25 * _bump(p, 0.285, 0.01) +
    0.25 * _bump(p, 0.52, 0.05)
  )
}

/** 動脈圧と脈波(立ち上がり・減衰・切痕)。delay は心電図からの遅れ(周期の割合) */
function _pulse(p: number, delay: number): number {
  const x = phaseOf(p - delay, 1)
  const rise = x < 0.12 ? Math.sin((x / 0.12) * (Math.PI / 2)) : Math.exp(-(x - 0.12) * 3.2)
  return rise * 1.6 - 0.8 + 0.12 * _bump(x, 0.38, 0.03)
}

function _breath(timeS: number): { inspiring: boolean; sinceS: number } {
  const inBreath = phaseOf(timeS, BREATH_PERIOD_S) * BREATH_PERIOD_S
  return inBreath < INSPIRATION_S
    ? { inspiring: true, sinceS: inBreath }
    : { inspiring: false, sinceS: inBreath - INSPIRATION_S }
}

/** 波形の高さ(-1〜1) */
export function signalAt(id: SignalId, timeS: number): number {
  const heart = phaseOf(timeS, HEART_PERIOD_S)
  const { inspiring, sinceS } = _breath(timeS)
  const decay = Math.exp(-sinceS / 0.45)
  switch (id) {
    case 'ecg':
      return _ecg(heart) * 1.5 - 0.5
    case 'art':
      return _pulse(heart, 0.18)
    case 'pleth':
      return _pulse(heart, 0.3) * 0.8
    case 'co2':
      return inspiring ? -0.85 : -0.85 + 1.6 * (1 - Math.exp(-sinceS / 0.25)) + 0.05 * sinceS
    case 'paw':
      return inspiring ? -0.6 + 1.4 * (sinceS / INSPIRATION_S) : -0.6 + 1.4 * decay
    case 'flow':
      return inspiring ? 0.7 : -0.9 * decay
    case 'volume':
      return inspiring ? -0.85 + 1.6 * (sinceS / INSPIRATION_S) : -0.85 + 1.6 * decay
  }
}

export interface SpikeNumerics {
  hr: number
  systolic: number
  diastolic: number
  mean: number
  spo2: number
  etco2: number
  rr: number
  ppeak: number
  peep: number
  vte: number
  mve: number
}

/** 表示の数値(少しずつ揺らして、毎フレーム文字を描き直させる) */
export function numericsAt(timeS: number): SpikeNumerics {
  const drift = (periodS: number, amount: number) =>
    Math.round(Math.sin((timeS / periodS) * Math.PI * 2) * amount)
  const systolic = 118 + drift(7, 6)
  const diastolic = 64 + drift(11, 3)
  const vte = 452 + drift(3.3, 18)
  const rr = 15
  return {
    hr: 75 + drift(5, 3),
    systolic,
    diastolic,
    mean: Math.round((systolic + 2 * diastolic) / 3),
    spo2: 96 + drift(13, 1),
    etco2: 38 + drift(9, 2),
    rr,
    ppeak: 22 + drift(4.1, 2),
    peep: 5,
    vte,
    mve: Math.round(vte * rr) / 1000
  }
}
