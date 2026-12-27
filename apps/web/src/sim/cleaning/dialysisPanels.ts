import { CONTROLS } from '@/sim/cleaning/details'
import type { Panel } from '@/sim/cleaning/faces'

export const DIALYSIS_PANELS: Panel[] = [
  {
    face: 'front',
    x: 0,
    material: 'screen',
    y: 767,
    controls: CONTROLS['dialysis-console'],
    z: 118,
    width: 186,
    height: 144,
    label: '上部の操作パネル'
  },
  { face: 'front', x: 0, y: 324, z: 123, width: 64, height: 14, label: '中央の外装' },
  { face: 'front', x: 0, y: 178, z: 136, width: 118, height: 78, label: '下部の外装' },
  { face: 'right', x: -26, y: 451, z: 95, width: 139, height: 94, depth: 5, label: '右側の外装' },
  {
    face: 'back',
    x: 0,
    y: 341,
    z: 136,
    width: 154,
    height: 52,
    depth: 5,
    label: '背面の中央パネル'
  },
  { face: 'left', x: -34, y: 510, z: 95, width: 173, height: 199, depth: 5, label: '左側の外装' }
]
