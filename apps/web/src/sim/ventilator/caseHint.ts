/**
 * 症例のプレイ中の案内(2026-12-16 オーナー指示)。基礎の課題の問いと同じ場所に「全体を見て問題点を探し、解決してください」を出し、
 * しばらく経っても終えていなければ、問題のある画面の切り替えボタンに印(!)を出す。
 * どの画面に出すかは、正解の病態の場所(所見の問 1)から決める
 */
import type { BedsideView as VentTab } from './bedside/views'

/** 印を出すまでの時間(シミュレーションの ms。早送りも数える) */
export const HINT_AFTER_MS = 180_000

/** 病態の場所 → 見るとよい画面 */
const _TABS: Record<string, VentTab[]> = {
  // 設定・気道・吸気努力は、呼吸器の波形と測定値で分かる。吸気努力は患者の様子も
  settings: ['control'],
  airway: ['control'],
  effort: ['control', 'patient'],
  // 肺は、呼吸器の測定値と、血液ガス・レントゲン
  lung: ['control', 'exam'],
  // 胸腔は、患者の様子とレントゲン
  pleura: ['patient', 'exam'],
  // チューブと回路・電源とガスの供給は、回路点検で見つける
  tube_circuit: ['device'],
  supply: ['device']
}

export function hintTabs(location: string | null): VentTab[] {
  return location === null ? [] : (_TABS[location] ?? [])
}
