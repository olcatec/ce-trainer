import { Mesh, MeshBasicMaterial, PerspectiveCamera } from 'three'
import { describe, expect, it } from 'vitest'
import { SEGMENT_LABELS } from '@/sim/cath/coronaryCore'
import { patientDirections } from '@/sim/cath/review/patientDirections'
import { hitVessel, segmentGroup } from '@/sim/cath/review/vesselFocus'
import { buildVesselGeometry } from '@/sim/cath/review/vesselTubes'

describe('患者の向き', () => {
  it('正面では患者の左が画面の右、頭が上。背と重なる前を残す', () => {
    const points = patientDirections({ lao: 0, cranial: 0 })
    expect(points.find(p => p.label === '左')!.x).toBeGreaterThan(0)
    expect(points.find(p => p.label === '頭')!.y).toBeLessThan(0)
    expect(points.at(-1)?.label).toBe('前')
    expect(points.some(p => p.label === '背')).toBe(false)
  })
  it('LAO では左、RAO では右、頭側では頭、尾側では足が手前', () => {
    for (const sign of [-1, 1]) {
      const points = patientDirections({ lao: sign * 40, cranial: sign * 30 })
      const near = points.filter(p => p.depth > 0).map(p => p.label)
      expect(near.sort()).toEqual((sign > 0 ? ['左', '前', '頭'] : ['右', '前', '足']).sort())
    }
  })
})

describe('血管の強調', () => {
  it('左主幹部と左前下行枝、回旋枝、右冠動脈の3系統に分ける', () => {
    expect(['5', '6', '10', '11', '15', '1', '4PD'].map(segmentGroup)).toEqual([
      'lad',
      'lad',
      'lad',
      'lcx',
      'lcx',
      'rca',
      'rca'
    ])
  })
  it('交差する血管の手前を選び、背景は選ばない', () => {
    const geometry = buildVesselGeometry({
      points: new Float32Array([-3, 0, 0, 1, 0, 3, 0, 0, 1, 0, 0, -3, 3, 1, 0, 0, 3, 3, 1, 0]),
      branches: [
        { first: 0, count: 2 },
        { first: 2, count: 2 }
      ],
      segments: new Uint8Array([SEGMENT_LABELS.indexOf('6'), SEGMENT_LABELS.indexOf('6'), 1, 1]),
      side: new Uint8Array([0, 0, 1, 1])
    })
    const mesh = new Mesh(geometry, new MeshBasicMaterial())
    const camera = new PerspectiveCamera(45, 1, 1, 100)
    camera.position.z = 15
    camera.updateMatrixWorld()
    expect(hitVessel(mesh, camera, 0.5, 0.5)).toBe('rca')
    expect(hitVessel(mesh, camera, 0.7, 0.5)).toBe('lad')
    expect(hitVessel(mesh, camera, 0, 0)).toBeNull()
    geometry.dispose()
    mesh.material.dispose()
  })
})
