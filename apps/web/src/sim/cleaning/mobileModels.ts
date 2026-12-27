import type { Device } from '@/sim/cleaning/devices'

export const MOBILE_MODELS = [
  'patient-monitor',
  'infusion-pump',
  'thermometer',
  'automatic-blood-pressure',
  'dialysis-console'
] as const satisfies readonly Device[]
