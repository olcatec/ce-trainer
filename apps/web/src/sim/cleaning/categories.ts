import { entry, type Collection } from '@/sim/cleaning/collection'
import type { Device } from '@/sim/cleaning/devices'

// 図鑑内では各機器を1分野だけに所属させる。機種の通し番号は変えない。
export const GROUPS = {
  呼吸療法: [
    'ventilator',
    'transport-ventilator',
    'sleep-cpap',
    'high-flow-oxygen',
    'oxygen-concentrator',
    'cough-assist',
    'nebulizer',
    'inhaled-no-system',
    'humidifier',
    'eit-monitor',
    'hyperbaric-chamber'
  ],
  '輸液・栄養': ['infusion-pump', 'enteral-feeding-pump', 'insulin-pump', 'rapid-infuser'],
  '救急・蘇生': [
    'defibrillator',
    'aed',
    'chest-compression-device',
    'video-laryngoscope',
    'suction'
  ],
  '新生児・周産期': [
    'incubator',
    'radiant-warmer',
    'phototherapy-unit',
    'fetal-monitor',
    'transcutaneous-gas-monitor',
    'neonatal-ventilator'
  ],
  '透析・血液浄化': [
    'dialysis-console',
    'peritoneal-dialysis-cycler',
    'apheresis-centrifuge',
    'ascites-concentrator',
    'access-flow-monitor',
    'ecp-system',
    'water-treatment',
    'dialysate-supply',
    'crrt'
  ],
  '集中治療・モニタ': [
    'patient-monitor',
    'pulse-oximeter',
    'capnometer',
    'regional-oximeter',
    'continuous-eeg',
    'icp-monitor',
    'chest-drainage',
    'low-pressure-suction',
    'pneumatic-compression',
    'negative-pressure-wound-therapy'
  ],
  心臓カテーテル: [
    'intravascular-oct',
    'coronary-pressure',
    'rotational-atherectomy',
    'intravascular-lithotripsy',
    'intracardiac-echo',
    'polygraph',
    'ivus',
    'contrast-injector'
  ],
  '不整脈・心電図': [
    'temporary-pacemaker',
    'holter-ecg',
    'wearable-defibrillator',
    'cryoablation',
    'pulsed-field-ablation',
    'electrocardiograph',
    'mapping-system',
    'ablation-generator',
    'pacemaker-programmer',
    'cardiac-stimulator'
  ],
  '体外循環・補助循環': [
    'heart-lung-machine',
    'heater-cooler',
    'cell-saver',
    'ecmo',
    'iabp',
    'impella',
    'cardioplegia',
    'inline-blood-gas-monitor',
    'intraoperative-flowmeter'
  ],
  '手術室・麻酔': [
    'surgical-microscope',
    'ultrasonic-surgical-system',
    'neuromuscular-monitor',
    'surgical-robot',
    'surgical-navigation',
    'surgical-laser',
    'nerve-monitor',
    'forced-air-warmer',
    'surgical-light',
    'bis-monitor',
    'operating-table',
    'anesthesia-machine',
    'electrosurgical-unit',
    'laparoscopy'
  ],
  消化器内視鏡: [
    'capsule-endoscopy',
    'endoscopic-ultrasound',
    'balloon-enteroscopy',
    'endoscope-system',
    'endoscope-washer',
    'endoscope-water-jet',
    'endoscope-co2'
  ],
  '検査・測定': [
    'blood-gas-analyzer',
    'act-meter',
    'automatic-blood-pressure',
    'thermometer',
    'blood-glucose-meter',
    'ultrasound',
    'safety-analyzer'
  ]
} as const satisfies Record<string, readonly Device[]>
export type Category = keyof typeof GROUPS
export const CATEGORIES = Object.keys(GROUPS) as Category[]

export function categoryOf(id: Device) {
  return CATEGORIES.find(name => GROUPS[name].some(device => device === id))!
}

export function progressOf(book: Collection, name: Category) {
  const devices = GROUPS[name]
  const missing = devices.filter(id => !entry(book, id).collected)
  return {
    name,
    total: devices.length,
    collected: devices.length - missing.length,
    missing,
    complete: missing.length === 0
  }
}
