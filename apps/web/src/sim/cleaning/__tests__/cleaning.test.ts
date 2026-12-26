import { SURFACE_DEVICES } from '@/sim/cleaning/surfaces'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { initSync } from '@/wasm/sim-cleaning/sim_cleaning'
import { VIEWS } from '@/sim/cleaning/exterior'
import { deviceAt, toolFor } from '@/sim/cleaning/devices'
import { cleaningGamification, coverage } from '@/sim/cleaning/gamification'
import { chooseTip, type Tip } from '@/sim/cleaning/tips'
import { readAgents } from '@/sim/cleaning/readAgents'
import { readTips } from '@/sim/cleaning/readTips'
import { pattern } from '@/sim/cleaning/pattern'
import { Board } from '@/sim/cleaning/board'
import { Dirt } from '@/sim/cleaning/dirt'
import { FACES, faceAngle, facing, modelPoint, panelMask } from '@/sim/cleaning/faces'

const _rules = readAgents()
const _bytes = readFileSync(
  new URL('../../../wasm/sim-cleaning/sim_cleaning_bg.wasm', import.meta.url)
)
initSync({ module: new Uint8Array(_bytes) })

function _clearPanel(board: Board) {
  for (let n = 0; n < 600 && !board.cleared; n++) {
    const [x, y] = board.target()
    board.advance(5)
    expect(board.wipe(x, y, 0, -1, false)?.worked).toBeGreaterThan(0)
    board.lift()
  }
  expect(board.cleared).toBe(true)
}

describe('機器清拭マスター', () => {
  it('どちら向きに回しても、表示面の右と手前を機器の座標に変換する', () => {
    expect(FACES.map(face => modelPoint(face, 1, 2, 3))).toEqual([
      [1, 2, 3],
      [3, 2, -1],
      [-1, 2, -3],
      [-3, 2, 1],
      [1, 3, -2]
    ])
    for (const face of FACES) {
      if (face === 'top') {
        expect(facing(1, Math.PI / 2)).toBe('top')
        continue
      }
      expect(facing(faceAngle(face) + Math.PI * 2 + 0.3)).toBe(face)
      expect(facing(faceAngle(face) - Math.PI * 4 - 0.3)).toBe(face)
    }
  })
  it('同じ場所を拭き直しても側面の進捗は重複せず、他の面と分母は変わらない', () => {
    const dirt = new Dirt()
    const board = new Board('patient-monitor', dirt, 1, false, _rules)
    const total = board.total
    board.select('right')
    const [x, y] = board.target()
    const removed = board.wipe(x, y, 0, -1, false)!.removed
    const partial = board.faces[1]!.rate
    expect(partial).toBeGreaterThan(0)
    board.select('back')
    board.advance(150)
    expect(board.faces.map(item => item.rate)).toEqual([0, partial, 0, 0, 0])
    board.select('right')
    expect(board.wipe(x, y, 0, -1, false)!.removed).toBe(0)
    expect(board.metrics).toMatchObject({ total, remaining: total - removed, elapsedMs: 150 })
    expect(board.next()).toBe(false)
    board.dispose()
    dirt.dispose()
  })
  it('輸液ポンプ背面の固定部を除外し、手動で先に拭いた面は飛ばして一周する', () => {
    const dirt = new Dirt()
    const board = new Board('infusion-pump', dirt, 1, false, _rules)
    board.select('back')
    const { cells, width, height } = panelMask(board.panel)
    const middle = Math.floor(height / 2) * width
    expect(cells.slice(middle, middle + width).every(cell => cell === 0)).toBe(true)
    _clearPanel(board)
    board.select('right')
    _clearPanel(board)
    expect(board.next()).toBe(true)
    expect(board.panel.face).toBe('left')
    _clearPanel(board)
    expect(board.next()).toBe(true)
    expect(board.panel.label).toBe('上面の丸い縁')
    _clearPanel(board)
    expect(board.next()).toBe(true)
    expect(board.panel.label).toBe('上面の外装')
    _clearPanel(board)
    expect(board.next()).toBe(true)
    expect(board.panel.face).toBe('front')
    expect(board.faces.map(item => item.rate)).toEqual([0, 1000, 1000, 1000, 1000])
    board.select('back')
    const elapsed = board.elapsedMs
    board.advance(200)
    expect(board.elapsedMs).toBe(elapsed + 200)
    board.dispose()
    dirt.dispose()
  })
  it.each([
    [-1, 2, 2],
    [0, 3, 0]
  ])('清掃剤の指定 %i で濃い跡の完了までの回数と使用記録を照合する', (manual, passes, applied) => {
    const dirt = new Dirt()
    const board = new Board('defibrillator', dirt, 4, false, _rules)
    board.focus(1)
    const p = board.panel
    const { width, height, cells } = panelMask(p)
    const n = pattern(cells, width, height, board.soil, 5).layers.indexOf(5)
    expect(n).toBeGreaterThanOrEqual(0)
    const x = p.x + (((n % width) + 0.5) / width - 0.5) * p.width
    const y = p.y + ((Math.floor(n / width) + 0.5) / height - 0.5) * p.height
    const wipe = () => board.wipe(x, y, 0, 0, false, manual)!
    for (let i = 1; i <= passes; i++) {
      const { worked, removed } = wipe()
      expect(worked).toBeGreaterThan(0)
      if (i < passes) expect(removed).toBeLessThan(worked)
      else expect(removed).toBe(worked)
      expect(wipe().worked).toBe(0)
      board.lift()
    }
    expect(wipe().worked).toBe(0)
    expect(board.treatments).toEqual([{ panel: p.label, stain: 'blood', agent: applied }])
    expect(board.challenge).toBe('blood')
    board.dispose()
    dirt.dispose()
  })
  it('95%の境界と残り1マスを区別し、時間で加点しない', () => {
    const m = {
      device: 'patient-monitor' as const,
      total: 10000,
      remaining: 500,
      priority: 0,
      elapsedMs: 1
    }
    expect(coverage({ ...m, remaining: 1 })).toBe(999)
    expect(coverage({ ...m, remaining: 501 })).toBe(949)
    expect(cleaningGamification.score(m).stars).toBe(2)
    expect(cleaningGamification.score({ ...m, priority: 1 }).stars).toBe(1)
    expect(cleaningGamification.score({ ...m, elapsedMs: 5000 }).points).toBe(
      cleaningGamification.score(m).points
    )
  })
  it('10台で大型機器が加わる。道具の獲得と部位を自動で反映する', () => {
    expect(deviceAt(10, 9)).not.toBe('dialysis-console')
    expect(deviceAt(10, 10)).toBe('dialysis-console')
    expect(toolFor(2, -1, false, false)).toBe(1)
    expect(toolFor(5, -1, true, false)).toBe(2)
    expect(toolFor(1, -1, false, true)).toBe(1)
  })
  it('各機器に1件のTipsがあり、同じ文を続けない', () => {
    const tips = readTips()
    let previous: Tip | undefined
    for (let i = 0; i < 100; i++) {
      const device = deviceAt(i, i)
      const tip = chooseTip(tips, i, device, previous)
      expect(tip.device ?? device).toBe(device)
      expect(tip.text).not.toBe(previous?.text)
      previous = tip
    }
  })
  it.each(SURFACE_DEVICES.flatMap(device => [1, 4, 5].map(seed => ({ device, seed }))))(
    '$device の全対象面を初期装備で100%にできる（シード $seed）',
    ({ device, seed }) => {
      const dirt = new Dirt()
      const board = new Board(device, dirt, seed, false, _rules)
      const total = board.total
      board.advance(250)
      expect(board.metrics.elapsedMs).toBe(0)
      for (let i = 0; i < VIEWS[device].panels.length; i++) {
        expect(board.index).toBe(i)
        _clearPanel(board)
        board.next()
      }
      expect(board.next()).toBe(false)
      expect(board.faces.map(item => item.rate)).toEqual([1000, 1000, 1000, 1000, 1000])
      expect(board.metrics.total).toBe(total)
      expect(board.metrics.elapsedMs).toBeGreaterThan(0)
      expect(board.metrics.priority).toBe(0)
      expect(coverage(board.metrics)).toBe(1000)
      expect(cleaningGamification.score(board.metrics).stars).toBe(3)
      board.dispose()
      dirt.dispose()
    }
  )
})
