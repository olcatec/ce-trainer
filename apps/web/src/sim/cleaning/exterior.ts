import { PUMP } from '@/sim/cleaning/pump'
import { CONTROLS } from '@/sim/cleaning/details'
import { loadSurfaces } from '@/sim/cleaning/surfaces'
import type { Device } from '@/sim/cleaning/devices'
import type { Panel } from '@/sim/cleaning/faces'
import { DIALYSIS_PANELS } from '@/sim/cleaning/dialysisPanels'
import { OXIMETER } from '@/sim/cleaning/oximeter'
import { TOPS } from '@/sim/cleaning/tops'

export interface DeviceView {
  center: [number, number, number]
  width: number
  height: number
  panels: Panel[]
  variants?: DeviceView[] | undefined
}
export function viewFor(device: Device, unit = 0) {
  const main = VIEWS[device]
  return main.variants?.[unit - 1] ?? main
}
export const VIEWS: Record<Device, DeviceView> = {
  ...loadSurfaces(),
  'pulse-oximeter': OXIMETER,
  'patient-monitor': {
    center: [0, 90, 10],
    width: 238,
    height: 216,
    panels: [
      {
        face: 'front',
        x: 0,
        y: 82,
        controls: CONTROLS['patient-monitor'],
        z: 56,
        width: 188,
        height: 126,
        material: 'screen',
        label: '画面と操作部'
      },
      {
        face: 'right',
        x: -3,
        y: 79,
        z: 99,
        width: 91,
        height: 115,
        depth: 7,
        label: '記録部まわりの外装',
        exclude: [[-14, 43, 44, 125]]
      },
      {
        face: 'back',
        x: 0,
        y: 82,
        z: 54,
        width: 73,
        height: 73,
        depth: 3,
        label: '背面の中央パネル'
      },
      {
        face: 'left',
        x: 32,
        y: 79,
        z: 102,
        width: 31,
        height: 112,
        depth: 4,
        label: '端子横の外装'
      },
      ...TOPS['patient-monitor']
    ]
  },
  'infusion-pump': PUMP,
  defibrillator: {
    center: [0, 99, 10],
    width: 278,
    height: 220,
    panels: [
      {
        face: 'front',
        x: -25,
        y: 80,
        z: 76,
        width: 134,
        height: 112,
        material: 'screen',
        label: '画面と操作部'
      },
      {
        face: 'front',
        x: 72,
        controls: CONTROLS['defibrillator'],
        y: 80,
        z: 80,
        width: 42,
        height: 110,
        material: 'controls',
        label: 'ダイヤル周辺'
      },
      {
        face: 'right',
        x: -37,
        y: 80,
        z: 103,
        width: 38,
        height: 113,
        depth: 4,
        label: 'コード横の外装'
      },
      {
        face: 'back',
        x: 0,
        y: 47,
        z: 80,
        width: 151,
        height: 42,
        depth: 4,
        label: '背面の下部カバー'
      },
      {
        face: 'left',
        x: 40,
        y: 62,
        z: 103,
        width: 29,
        height: 69,
        depth: 4,
        label: '端子下の外装'
      },
      ...TOPS.defibrillator
    ]
  },
  'temporary-pacemaker': {
    center: [0, 64, -4],
    width: 112,
    height: 154,
    panels: [
      {
        face: 'front',
        x: 0,
        y: 62,
        z: 15,
        controls: CONTROLS['temporary-pacemaker'],
        width: 44,
        height: 106,
        depth: 4,
        material: 'screen',
        label: '画面と操作部'
      },
      { face: 'right', x: 1, y: 63, z: 26, width: 22, height: 110, depth: 2, label: '右側の外装' },
      {
        face: 'back',
        x: 0,
        y: 36,
        z: 16,
        width: 42,
        height: 58,
        depth: 3,
        label: '背面の下部カバー'
      },
      { face: 'left', x: -1, y: 63, z: 26, width: 22, height: 110, depth: 2, label: '左側の外装' },
      ...TOPS['temporary-pacemaker']
    ]
  },
  'dialysis-console': {
    center: [0, 540, 20],
    width: 820,
    height: 1300,
    panels: [...DIALYSIS_PANELS, ...TOPS['dialysis-console']]
  }
}
