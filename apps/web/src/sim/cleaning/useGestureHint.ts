import { ref } from 'vue'

const _key = 'cet:cleaning:two-finger:v1'

function _needsHint() {
  if (typeof window === 'undefined' || !window.matchMedia('(any-pointer: coarse)').matches)
    return false
  try {
    return localStorage.getItem(_key) !== '1'
  } catch {
    return true
  }
}

/** 閲覧や清拭だけでは消さず、2本指で実際に視点を変えたことを端末に記録する。 */
export function useGestureHint() {
  const gestureHint = ref(_needsHint())
  function learned() {
    if (!gestureHint.value) return
    gestureHint.value = false
    try {
      localStorage.setItem(_key, '1')
    } catch {
      // 保存できない場合も、このプレイ中は再表示しない。
    }
  }
  return { gestureHint, learned }
}
