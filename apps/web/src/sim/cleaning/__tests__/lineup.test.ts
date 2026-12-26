import { SURFACE_DEVICES } from '@/sim/cleaning/surfaces'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { initSync } from '@/wasm/sim-cleaning/sim_cleaning'
import { Board } from '@/sim/cleaning/board'
import { Dirt } from '@/sim/cleaning/dirt'
import { EXTRA } from '@/sim/cleaning/devices'
import { VIEWS } from '@/sim/cleaning/exterior'
import { FACES } from '@/sim/cleaning/faces'
import { coverage } from '@/sim/cleaning/gamification'
import { STARTERS, lineup, recentDevices, rememberDevice } from '@/sim/cleaning/lineup'
import { readAgents } from '@/sim/cleaning/readAgents'
import { ALL_FACES, faceMask, normalScope, targetPanels } from '@/sim/cleaning/scope'

const _wasm = readFileSync(
  new URL('../../../wasm/sim-cleaning/sim_cleaning_bg.wasm', import.meta.url)
)
initSync({ module: new Uint8Array(_wasm) })

describe('通常清拭の出題', () => {
  it('初回の2台以外は抽選し、直近、登録済み、プレイ済みの順で後ろに回す', () => {
    expect(lineup({}, 11, []).slice(0, 2)).toEqual(['patient-monitor', 'infusion-pump'])
    const book = {
      'plays_patient-monitor': 1,
      'rate_patient-monitor': 1000,
      'plays_infusion-pump': 1
    }
    const starts = new Set()
    for (let draw = 0; draw < 20; draw++) {
      const list = lineup(book, draw, ['defibrillator'])
      expect(list).toEqual(lineup(book, draw, ['defibrillator']))
      expect(list.slice(-3)).toEqual(['infusion-pump', 'patient-monitor', 'defibrillator'])
      expect(new Set(list.slice(0, -3))).toEqual(new Set(EXTRA))
      expect(STARTERS).toContain(list[0])
      starts.add(list[0])
    }
    expect(starts.size).toBeGreaterThan(1)
  })
  it('登録済み・復元待ちでも定番から始め、直近の定番を避ける', () => {
    const data = Object.fromEntries(STARTERS.map(id => ['rate_' + id, 1000]))
    for (const loading of [true, false]) {
      const first = lineup(
        data,
        33,
        ['infusion-pump', 'patient-monitor', 'thermometer'],
        loading
      )[0]
      expect(first).toBe('automatic-blood-pressure')
    }
  })
  it('中断した台も3機種まで覚え、壊れた履歴は無視する', () => {
    let saved = 'invalid'
    vi.stubGlobal('localStorage', {
      getItem: () => saved,
      setItem: (_: string, v: string) => {
        saved = v
      }
    })
    try {
      expect(recentDevices()).toEqual([])
      saved = '[null,5,"unknown","defibrillator"]'
      expect(recentDevices()).toEqual(['defibrillator'])
      for (const id of ['infusion-pump', 'patient-monitor', 'infusion-pump', EXTRA[0]!] as const)
        rememberDevice(id)
      expect(recentDevices()).toEqual([EXTRA[0], 'infusion-pump', 'patient-monitor'])
      expect(recentDevices()).not.toContain(lineup({}, 2, recentDevices())[0])
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('全機種で対象と指定面が一致する。10台に正面4台、2面5台、全面1台', () => {
    for (const draw of [0, 1, 2, 3]) {
      const scopes = Array.from({ length: 10 }, (_, i) => normalScope(i, draw))
      expect(scopes.slice(0, 2)).toEqual(['front', 'front'])
      expect(scopes.filter(s => s === 'front')).toHaveLength(4)
      expect(scopes.filter(s => s === 'full')).toHaveLength(1)
      expect(new Set(scopes)).toEqual(new Set([...FACES, 'full']))
    }
    for (const id of SURFACE_DEVICES) {
      const panels = VIEWS[id].panels
      expect(faceMask(panels), id).toBe(ALL_FACES)
      for (const face of FACES) {
        const target = targetPanels(panels, face, 1, false, false)
        expect(new Set(target.map(p => p.face)), id).toEqual(new Set(['front', face]))
        expect(target.some(p => p.postRadius)).toBe(false)
      }
    }
  })
  it('正面完了で単面は100%、2面なら残りの面に案内し、その面だけで完了', () => {
    const dirt = new Dirt()
    for (const scope of ['front', 'back'] as const) {
      const board = new Board(
        'patient-monitor',
        dirt,
        1,
        false,
        readAgents(),
        false,
        false,
        false,
        scope
      )
      for (let n = 0; n < 1000 && board.metrics.remaining; n++) {
        if (board.cleared) {
          if (board.faces[0]!.rate === 1000 && board.panel.face === 'front')
            expect(board.guide?.panel.face).toBe('back')
          board.next()
        }
        const [x, y] = board.target()
        board.wipe(x, y, 0, -1, false)
        board.lift()
        board.flush()
        if (scope === 'front') expect(coverage(board.metrics)).toBe(board.faces[0]!.rate)
      }
      expect(coverage(board.metrics)).toBe(1000)
      expect(board.guide).toBeUndefined()
      board.dispose()
    }
    dirt.dispose()
  })
})
