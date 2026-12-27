/**
 * 両側同時の造影(CTO だけ。2026-12-12 オーナー決定)。かけたカテーテルの反対側の冠動脈に、もう 1 本のカテーテルをかけ、
 * 同じ時刻に注入する。反対側の造影剤は、側副血行路を通って CTO の先を逆行性に染める(コアの cross)
 */
import type { Scene } from 'three'
import {
  InjectionModel,
  type InjectionState,
  type AortaModel,
  type CatheterSpec,
  type RefluxSpec,
  type VesselName
} from '../aortaCore'
import type { Rhythm } from '../core'
import { createEngagement, type Engagement } from './engagement'
import { defaultInjection, withAcceptance } from './testAorta'
import { INLET_STEP_MS, LOOP_SECONDS, type ContrastSource } from './testTree'

/** 注入の指定と心拍から、1 回の造影の長さぶんの入口の濃さと、流れで進む時間を作る */
export function contrastSource(
  spec: RefluxSpec,
  rhythm: Rhythm
): { model: InjectionModel; source: ContrastSource } {
  const model = new InjectionModel(spec, rhythm)
  const count = Math.ceil((LOOP_SECONDS * 1000) / INLET_STEP_MS)
  return {
    model,
    source: {
      inlet: model.inletCurve(INLET_STEP_MS, count),
      arterialInlet: model.inletCurve(INLET_STEP_MS, count, true),
      flowTime: model.flowTimeCurve(INLET_STEP_MS, count)
    }
  }
}

export interface SecondInjection {
  vessel: VesselName
  source: ContrastSource
  engaged: Engagement
  /** 時刻(秒)の注入の状態と、入口部の拍動の動き shift(mm)で、カテーテルとカスプを書き直す */
  update(seconds: number, shift: readonly number[]): InjectionState
  dispose(): void
}

/**
 * main は、いまかけているカテーテル。反対側には、同じ太さ・同じ穿刺部位の Judkins 4 をかける。
 * acceptance は冠動脈(0: 左・1: 右)ごとの、注入を受け入れられる割合
 */
export function createSecondInjection(
  scene: Scene,
  aorta: AortaModel,
  main: CatheterSpec,
  rhythm: Rhythm,
  acceptance: readonly [number, number] = [1, 1]
): SecondInjection {
  const vessel: VesselName = main.vessel === 'lca' ? 'rca' : 'lca'
  const spec: CatheterSpec = {
    ...main,
    kind: vessel === 'lca' ? 'jl' : 'jr',
    vessel,
    size: 4
  }
  const engaged = createEngagement(scene, aorta, spec)
  const { model, source } = contrastSource(
    withAcceptance(defaultInjection(vessel), acceptance[vessel === 'rca' ? 1 : 0]),
    rhythm
  )
  return {
    vessel,
    source,
    engaged,
    update(seconds, shift) {
      const state = model.state((seconds % LOOP_SECONDS) * 1000)
      engaged.update(state, shift, seconds)
      return state
    },
    dispose() {
      engaged.dispose()
      model.dispose()
    }
  }
}
