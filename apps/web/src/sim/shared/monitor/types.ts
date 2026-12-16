/**
 * 共通の生体情報モニタの形(docs/specs/ventilator-screen.md の「生体情報モニタは共通の部品」)。
 * どのシミュレータの型も読み込まない。各シミュレータは、自分のコアの値をこの形に詰め替えて渡す。
 */

/** 数値の窓に出せる項目 */
export type MonitorNumericKey = 'hr' | 'abp' | 'spo2' | 'etco2' | 'rr' | 'nibp' | 'temp'

/** 血圧(mmHg) */
export interface MonitorPressure {
  sys: number
  dia: number
  mean: number
}

/** アラームの優先度。緊急(赤の点滅)・警戒(黄の点滅)・注意(青の点灯) */
export type MonitorAlarmPriority = 'crisis' | 'warning' | 'advisory'

/** 鳴っているアラーム。鳴らすかと文は呼び出す側が決める */
export interface MonitorAlarm {
  /** 上の帯に出す文(呼び出す側で翻訳したもの) */
  message: string
  priority: MonitorAlarmPriority
  /** 関わる数値の窓。あれば、その窓も優先度の色で知らせる */
  key?: MonitorNumericKey
}

/** 1 回の更新で渡す数値(無い項目は「--」にする) */
export interface MonitorFrame {
  /** 心拍数(/分) */
  hr?: number
  /** SpO2(%) */
  spo2?: number
  /** 観血的動脈圧(mmHg) */
  abp?: MonitorPressure
  /** 非観血血圧(mmHg)と、測った時刻(シミュレーションの時計の ms) */
  nibp?: MonitorPressure & { measuredAtMs: number }
  /** EtCO2(mmHg) */
  etco2?: number
  /** 呼吸数(/分) */
  rr?: number
  /** 体温(℃) */
  temp?: number
  /** 鳴っているアラーム */
  alarms: MonitorAlarm[]
}

/** 波形の種類 */
export type MonitorTraceKind = 'ecg' | 'abp' | 'pleth' | 'co2' | 'resp'

/** 共通の部品が数値から作れる波形 */
export type MonitorSynthKind = 'ecg' | 'abp' | 'pleth'

/** 波形の段。コアの点を流し込むか、数値(心拍数・S/D・SpO2)から表示だけの形を作るか */
export type MonitorTrace =
  { kind: MonitorTraceKind; source: 'samples' } | { kind: MonitorSynthKind; source: 'synth' }

/** 上下限(無い側は判定しない)。abp と nibp は収縮期の値で判定する */
export interface MonitorLimitRange {
  low?: number
  high?: number
}

export type MonitorLimits = Partial<Record<MonitorNumericKey, MonitorLimitRange>>

/** wide は PC(4 段+数値の縦一列)、compact はスマホ(心電図と動脈圧の 2 段・数値を大きく) */
export type MonitorLayoutKind = 'wide' | 'compact'

export interface MonitorConfig {
  /** 段の並び(上から) */
  traces: MonitorTrace[]
  /** 数値の窓の並び(上から) */
  numerics: MonitorNumericKey[]
  /** 上下限(窓に小さく出し、外れた数値を反転する) */
  limits?: MonitorLimits
  layout: MonitorLayoutKind
  /** compact のときに残す段の数(既定 2) */
  compactTraces?: number
}

/** 部品が自分で出す文言のキー。呼び出す側の t をそのまま渡せるように、文そのものをキーにする */
export type MonitorTextKey =
  | 'II'
  | 'ART'
  | 'PLETH'
  | 'CO2'
  | 'RESP'
  | 'HR'
  | 'SpO2'
  | 'EtCO2'
  | 'RR'
  | 'NIBP'
  | 'TEMP'
  | 'bpm'
  | 'mmHg'
  | '%'
  | '/min'
  | '℃'
  | '消音中'

export type MonitorTranslate = (key: MonitorTextKey) => string
