import { FACES, type Face, type Panel } from '@/sim/cleaning/faces'
import { huntPanel } from '@/sim/cleaning/hunt'
import { coverage } from '@/sim/cleaning/gamification'
import type { makePart } from '@/sim/cleaning/part'

export type Scope = Face | 'full'
export const ALL_FACES = (1 << FACES.length) - 1

/** 10台に正面4、正面と側面3、正面と背面・上面2、全面1。最初の2台は正面だけ。 */
export function normalScope(index: number, draw: number): Scope {
  const side = draw & 1 ? 'right' : 'left'
  const other = side === 'left' ? 'right' : 'left'
  const faces: Scope[] = [
    'front',
    'front',
    side,
    draw & 2 ? 'back' : 'top',
    'front',
    other,
    'full',
    'front',
    draw & 2 ? 'top' : 'back',
    side
  ]
  return faces[index % faces.length]!
}

export function targetPanels(
  all: Panel[],
  scope: Scope,
  seed: number,
  hunt: boolean,
  rush: boolean
) {
  if (hunt) return [huntPanel(seed)]
  if (rush) return [all[0]!]
  if (scope === 'full') return all
  // 支柱の周囲は回転が必要なので、全面清拭にだけ出す。
  return all.filter(p => (p.face === 'front' || p.face === scope) && !p.postRadius)
}

export function faceMask(panels: Panel[]) {
  return panels.reduce((bits, p) => bits | (1 << FACES.indexOf(p.face)), 0)
}

/** 汚れていない面を0%として並べない。 */
export function faceProgress(parts: ReturnType<typeof makePart>[], active: Face) {
  return FACES.flatMap(face => {
    let total = 0,
      remaining = 0
    for (const part of parts) {
      if (part.panel.face !== face) continue
      total += part.total
      remaining += part.surface.remaining()
    }
    return total ? [{ face, rate: coverage({ total, remaining }), active: face === active }] : []
  })
}
