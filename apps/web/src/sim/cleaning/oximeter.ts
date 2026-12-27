import { CONTROLS } from '@/sim/cleaning/details'
import type { DeviceView } from '@/sim/cleaning/exterior'
import { TOPS } from '@/sim/cleaning/tops'

export const OXIMETER: DeviceView = {
  center: [0, 74, 0],
  width: 181,
  height: 178,
  panels: [
    {
      face: 'front',
      x: 0,
      y: 73,
      controls: CONTROLS['pulse-oximeter'],
      z: 41,
      width: 134,
      height: 75,
      depth: 4,
      material: 'screen',
      label: '画面と操作部'
    },
    { face: 'right', x: 0, y: 33, z: 74, width: 58, height: 36, depth: 3, label: '右側の外装' },
    {
      face: 'back',
      x: 16,
      y: 57,
      z: 41,
      width: 64,
      height: 60,
      depth: 3,
      label: '背面の中央パネル'
    },
    { face: 'left', x: 0, y: 33, z: 74, width: 58, height: 36, depth: 3, label: '左側の外装' },
    ...TOPS['pulse-oximeter']
  ]
}
