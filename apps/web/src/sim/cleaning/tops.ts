import { POSTS } from '@/sim/cleaning/posts'
import { grip } from '@/sim/cleaning/grip'
import type { Panel } from '@/sim/cleaning/faces'
import type { Original } from '@/sim/cleaning/devices'

// 上から見た右が x、奥が y、高さが z。取っ手と縁は円柱の中心線・半径・展開した弧長で指定する。
export const TOPS: Record<Original, Panel[]> = {
  'pulse-oximeter': [
    ...grip(1, 142, 65, 7.1, 16),
    ...POSTS['pulse-oximeter'],
    {
      face: 'top',
      x: 0,
      y: -31,
      z: 112,
      width: 122,
      height: 12,
      radius: 10,
      angle: 0.83,
      depth: 3,
      label: '上面の丸い縁'
    },
    { face: 'top', x: 0, y: -20, z: 123, width: 131, height: 20, depth: 4, label: '上面の手前側' },
    {
      face: 'top',
      x: 0,
      y: 23,
      z: 123,
      width: 131,
      height: 22,
      depth: 4,
      label: '取っ手の奥の外装'
    }
  ],
  'patient-monitor': [
    ...grip(7, 175, 104, 8.3, 21, 88),
    ...POSTS['patient-monitor'],
    {
      face: 'top',
      x: 0,
      y: 31,
      z: 143,
      width: 174,
      height: 24,
      depth: 4,
      label: '取っ手の奥の外装'
    },
    { face: 'top', x: 0, y: -32, z: 153, width: 184, height: 24, depth: 4, label: '上面の手前側' },
    {
      face: 'top',
      x: 0,
      y: -44,
      z: 144,
      width: 180,
      height: 12,
      radius: 8.5,
      angle: Math.PI / 4,
      depth: 3,
      label: '上面の丸い縁'
    }
  ],
  'infusion-pump': [
    {
      face: 'top',
      x: 0,
      y: -91,
      z: 396,
      width: 54,
      height: 7,
      radius: 5,
      angle: 0.76,
      depth: 2,
      label: '上面の丸い縁'
    },
    {
      face: 'top',
      x: 0,
      y: -58,
      z: 401,
      width: 56,
      height: 64,
      depth: 3,
      exclude: [[-26, -58, 26, -46]],
      label: '上面の外装'
    }
  ],
  defibrillator: [
    ...grip(45, 188, 110, 9.6, 25),
    ...POSTS.defibrillator,
    {
      face: 'top',
      x: 0,
      y: 22,
      z: 148,
      width: 166,
      height: 16,
      depth: 3,
      label: '取っ手の手前の外装'
    },
    { face: 'top', x: 0, y: -54, z: 147, width: 184, height: 18, depth: 4, label: '上面の手前側' },
    {
      face: 'top',
      x: 0,
      y: -63,
      z: 137,
      width: 182,
      height: 15,
      radius: 10,
      angle: Math.PI / 4,
      depth: 4,
      label: '上面の丸い縁'
    }
  ],
  'temporary-pacemaker': [
    { face: 'top', x: 0, y: -9, z: 126, width: 40, height: 5, depth: 2, label: '上面の手前側' }
  ],
  'dialysis-console': [
    {
      face: 'top',
      x: 0,
      y: 47,
      z: 658,
      width: 148,
      height: 104,
      depth: 6,
      exclude: [[53, 56, 76, 98]],
      label: '本体上面の外装'
    },
    {
      face: 'top',
      x: 0,
      y: -81,
      z: 846,
      width: 186,
      height: 48,
      depth: 10,
      label: 'モニタ上面の外装'
    }
  ]
}
