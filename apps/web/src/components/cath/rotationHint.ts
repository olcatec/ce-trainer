import { ref } from 'vue'

const _key = 'cet:cath:two-finger-rotation'

/** 同じタブのバーチャル冠動脈・心カテマスター・クイック判定で共有する。 */
export const hasRotatedWithTwoFingers = ref(false)

export function restoreRotationHint(): void {
  try {
    if (sessionStorage.getItem(_key) === '1') hasRotatedWithTwoFingers.value = true
  } catch {
    // ストレージを使えない場合も、このページ内では表示済みの状態を保つ。
  }
}

export function recordTwoFingerRotation(): void {
  if (hasRotatedWithTwoFingers.value) return
  hasRotatedWithTwoFingers.value = true
  try {
    sessionStorage.setItem(_key, '1')
  } catch {
    // 保存できなくても操作は続ける。
  }
}
