import { CONTROLS } from '@/sim/cleaning/details'
import type { DeviceView } from '@/sim/cleaning/exterior'
import { TOPS } from '@/sim/cleaning/tops'

export const PUMP: DeviceView = {
  center: [-14, 350, 60],
  width: 165,
  height: 185,
  panels: [
    {
      face: 'front',
      x: 0,
      y: 386.5,
      controls: CONTROLS['infusion-pump'],
      z: 99,
      width: 58,
      height: 21,
      material: 'controls',
      label: '上部の操作パネル'
    },
    {
      face: 'right',
      x: -62,
      y: 343,
      z: 34,
      width: 49,
      height: 102,
      depth: 3,
      label: '右側の外装',
      exclude: [[-68, 362, -52, 376]]
    },
    {
      face: 'back',
      x: 0,
      y: 343,
      z: -22,
      width: 54,
      height: 102,
      depth: 3,
      label: '背面の上下の外装',
      exclude: [[-30, 323, 30, 373]]
    },
    { face: 'left', x: 61, y: 343, z: 34, width: 49, height: 102, depth: 3, label: '左側の外装' },
    ...TOPS['infusion-pump']
  ]
}
