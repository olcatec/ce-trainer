/**
 * 画面の実寸(CSS の 1 px の mm)。ペースメーカの波形をいつも実寸で描くのに使う
 * (2026-12-20 オーナー決定: バーチャルペースメーカプログラマと症例の練習で同じ)。
 * 端末の種類から推定し、カードに合わせた値があればそれを使う(sim/pacemaker/explore/screenScale.ts)
 */
import { computed, ref, watch } from 'vue'
import {
  estimateMmPerCssPx,
  loadCalibratedMmPerCssPx,
  readScreenInfo,
  saveCalibratedMmPerCssPx
} from '@/sim/pacemaker/explore/screenScale'

export function useScreenScale(apply: (mmPerCssPx: number) => void) {
  const open = ref(false)
  const estimated = ref(0.25)
  const calibrated = ref<number | null>(null)
  const mmPerCssPx = computed(() => calibrated.value ?? estimated.value)
  /** このページで合わせた値(端末の画素あたりの mm)。端末に保存できなくても、ページを開いている間は使う */
  let session: number | null = null
  const storage = (() => {
    try {
      return window.localStorage
    } catch {
      return null
    }
  })()

  /** 推定と覚えた値を読み直す(ブラウザの拡大率を変えると CSS の 1 px の大きさが変わる) */
  function refresh(): void {
    estimated.value = estimateMmPerCssPx(readScreenInfo())
    const dpr = window.devicePixelRatio || 1
    calibrated.value =
      loadCalibratedMmPerCssPx(storage, dpr) ?? (session === null ? null : session * dpr)
  }

  /** カードに合わせた値を覚える。null で推定に戻す */
  function save(value: number | null): void {
    const dpr = window.devicePixelRatio || 1
    saveCalibratedMmPerCssPx(storage, value, dpr)
    session = value === null ? null : value / dpr
    calibrated.value = value
    open.value = false
  }

  refresh()
  watch(mmPerCssPx, value => apply(value))
  return { open, estimated, calibrated, mmPerCssPx, refresh, save }
}
