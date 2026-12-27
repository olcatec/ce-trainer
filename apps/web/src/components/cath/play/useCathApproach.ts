import { inject, provide, ref, type InjectionKey, type Ref } from 'vue'
import type { Approach } from '@/sim/cath/aortaCore'

export type CathApproach = Extract<Approach, 'right_arm' | 'femoral'>
const _key: InjectionKey<Ref<CathApproach>> = Symbol('cathApproach')

/** 同じプレイの透視と結果の見直しで共有。症例・採点データには含めない。 */
export function provideCathApproach(): void {
  provide(_key, ref<CathApproach>('femoral'))
}

export function useCathApproach(): Ref<CathApproach> {
  return inject(_key, () => ref<CathApproach>('femoral'), true)
}
