/**
 * 共通の生体情報モニタ。読み込むのは pixi.js と、このフォルダのファイルだけ
 * (どのシミュレータの型も読み込まない。eslint.config.js の no-restricted-imports で禁じている)。
 */
export { PatientMonitor, type PatientMonitorOptions } from './PatientMonitor'
export { createMonitorApp, type MonitorApp, type MonitorAppOptions } from './app'
export { topAlarmOf } from './alarmOrder'
export { MonitorAlarmSound, alarmTonePattern, type AlarmSoundOptions } from './audio'
export { computeMonitorLayout, defaultMonitorConfig, type MonitorLayout } from './layout'
export { evaluateLimits, type MonitorLimitViolation } from './limits'
export { startSynth, synthBlock, type SynthBlock, type SynthClock, type SynthInput } from './synth'
export type * from './types'
