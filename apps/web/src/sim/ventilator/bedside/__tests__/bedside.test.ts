import { CylinderGeometry, Group, Mesh, TubeGeometry, Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { VentilatorEngine } from '../../engine'
import { loadVentilatorCore, scenarioJson } from '../../__tests__/coreFixture'
import type { View } from '../../types'
import { buildCircuit } from '../circuitModel'
import { buildDevice } from '../deviceModel'
import { Kit } from '../kit'
import { circuitKey, circuitSpec, humidificationOf, patientLook, type CircuitSpec } from '../look'

beforeAll(() => loadVentilatorCore())

function _view(id: string, ms = 0): View {
  const engine = new VentilatorEngine(scenarioJson(id), '1')
  if (ms > 0) engine.step(ms)
  const view = engine.view()
  engine.free()
  return view
}

/** 回路を作って、点検の印の場所と、作った物の数を返す */
function _build(spec: CircuitSpec) {
  const kit = new Kit()
  const root = new Group()
  const device = buildDevice(kit, root, spec.interface === 'mask', spec.humidification === 'heated')
  const sites = buildCircuit(kit, root, spec, device, {
    port: [0.1, 1.0, -0.6],
    outward: [1, 0, 0]
  })
  const result = { device, sites: { ...device.sites, ...sites }, root }
  kit.dispose()
  return result
}

const _BASE: CircuitSpec = {
  interface: 'tube',
  humidification: 'heated',
  mask: 'oronasal',
  water: {},
  disconnected: false
}

describe('場面の部品は症例の回路の種類で変わる', () => {
  it.each([
    { ..._BASE, water: { exp_limb: 'high' as const } },
    { ..._BASE, humidification: 'hme' as const, disconnected: true },
    { ..._BASE, interface: 'mask' as const, water: { insp_limb: 'low' as const } }
  ])(
    '呼吸器のホルダーを各回路が通り、状態が変わっても接続位置が保たれる ($interface / $humidification)',
    spec => {
      const { device, root } = _build(spec)
      const paths: TubeGeometry[] = []
      root.traverse(node => {
        if (!(node instanceof Mesh) || !(node.geometry instanceof TubeGeometry)) return
        const tube = node.geometry
        if (tube.parameters.radius === 0.011) paths.push(tube)
        expect(tube.getAttribute('position').array.every(Number.isFinite)).toBe(true)
      })
      const clips = new Set([device.support.insp, device.support.exp].map(at => at.join(',')))
      expect(clips.size).toBe(spec.interface === 'mask' ? 1 : 2)
      for (const at of [device.support.insp, device.support.exp]) {
        expect(at[0]).toBeLessThan(0.44)
        expect(at[1]).toBeGreaterThan(1)
        expect(
          paths.filter(tube =>
            tube.parameters.path.getPoints(60).some(p => p.distanceTo(new Vector3(...at)) < 0.001)
          )
        ).toHaveLength(1)
      }
    }
  )

  it('気管チューブ+加温加湿器: 二重回路・チャンバー・呼気側のフィルター', () => {
    const { device, sites } = _build(_BASE)
    expect(device.chamberIn).not.toBeNull()
    expect(device.expPort).not.toBeNull()
    for (const site of [
      'insp_limb',
      'exp_limb',
      'water_trap',
      'humidifier',
      'exp_filter',
      'y_piece',
      'gas_supply'
    ]) {
      expect(sites).toHaveProperty(site)
    }
  })

  it('人工鼻: チャンバーが無く、加湿の場所は Y ピースの先(患者の側)', () => {
    const { device, sites } = _build({ ..._BASE, humidification: 'hme' })
    expect(device.chamberIn).toBeNull()
    expect(sites.humidifier![0]).toBeCloseTo(0.14, 2)
  })

  it('NPPV: 一本回路(呼気の枝と呼気側のフィルターが無い)', () => {
    const { device, sites } = _build({ ..._BASE, interface: 'mask' })
    expect(device.expPort).toBeNull()
    expect(sites).not.toHaveProperty('exp_limb')
    expect(sites).not.toHaveProperty('exp_filter')
    expect(sites).toHaveProperty('insp_limb')
  })

  it('症例から: vt-020 はマスク、vt-009 は気管チューブ。加湿は tube.humidifier.type', () => {
    expect(circuitSpec(_view('vt-020'), 'heated').interface).toBe('mask')
    expect(circuitSpec(_view('vt-009'), 'heated').interface).toBe('tube')
    expect(humidificationOf(scenarioJson('vt-001'))).toBe('hme')
    expect(humidificationOf(scenarioJson('vt-009'))).toBe('heated')
    expect(humidificationOf('{')).toBe('heated')
  })
})

describe('点検の前から見えるもの(view.visible)', () => {
  it('回路の水は症例の出来事が起きてから出る(カフ圧などは出さない)', () => {
    const before = circuitSpec(_view('vt-009'), 'heated')
    expect(before.water).toEqual({})
    const after = circuitSpec(_view('vt-009', 40_000), 'heated')
    expect(after.water.exp_limb).toMatch(/low|high/)
    expect(circuitKey(after)).not.toBe(circuitKey(before))
    const cuff = circuitSpec(_view('vt-008', 60_000), 'heated')
    expect(cuff.water).toEqual({})
    expect(cuff.disconnected).toBe(false)
  })

  it('水の量でウォータートラップの水の高さが変わる・外れると Y ピースが離れる', () => {
    const water = (level?: 'low' | 'high') => {
      const { root } = _build({ ..._BASE, water: level ? { water_trap: level } : {} })
      let height = 0
      root.traverse(object => {
        const geometry = (object as Mesh).geometry
        if (geometry instanceof CylinderGeometry && geometry.parameters.radiusTop === 0.023) {
          height = geometry.parameters.height
        }
      })
      return height
    }
    expect(water('low')).toBeGreaterThan(water())
    expect(water('high')).toBeGreaterThan(water('low'))
    const near = _build(_BASE).sites.y_piece!
    const far = _build({ ..._BASE, disconnected: true }).sites.y_piece!
    const gap = Math.hypot(far[0] - near[0], far[1] - near[1], far[2] - near[2])
    expect(gap).toBeGreaterThan(0.1)
  })
})

describe('患者の様子', () => {
  it('view.patient の段階を読み、無ければ null', () => {
    const look = patientLook(_view('vt-020'))
    expect(look?.interface).toBe('mask')
    expect(look?.effort).toBeGreaterThanOrEqual(0)
    expect(patientLook(null)).toBeNull()
  })

  it('壊れた値は落ち着いた段階に丸める', () => {
    const view = {
      ..._view('vt-009'),
      patient: { interface: 'x', effort: 9, cyanosis: -1, consciousness: 'z' }
    }
    expect(patientLook(view)).toMatchObject({
      interface: 'tube',
      effort: 3,
      cyanosis: 0,
      consciousness: 'deep'
    })
  })
})
