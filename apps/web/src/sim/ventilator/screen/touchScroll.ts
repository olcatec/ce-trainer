/**
 * スマホでキャンバスの上を縦にスワイプしてもページをスクロールできるようにする(VentStage.vue)。
 * 操作パネルを出すとキャンバスが画面のほとんどを覆うので、touch-action: none だと縦にスクロールできなかった。
 * PixiJS は始めるときにキャンバスへ touch-action: none を書くので、作った後に pan-y に戻す
 * (横のスワイプ・押す・押し続けるは今までどおりキャンバスの操作になる。スライダーは横に動かす)。
 * 押したまま縦に動かしてブラウザがスクロールに切り替えると pointercancel だけが来て pointerup が来ず、
 * ボタン(ホールドなど)が押されたまま残るので、pointercancel を pointerup に換えて PixiJS に渡す
 */
export function allowVerticalPan(canvas: HTMLCanvasElement): () => void {
  canvas.style.touchAction = 'pan-y'
  const onCancel = (event: PointerEvent) => {
    canvas.dispatchEvent(
      new PointerEvent('pointerup', {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        isPrimary: event.isPrimary,
        clientX: event.clientX,
        clientY: event.clientY,
        screenX: event.screenX,
        screenY: event.screenY,
        button: 0,
        buttons: 0,
        bubbles: true,
        cancelable: true
      })
    )
  }
  canvas.addEventListener('pointercancel', onCancel)
  return () => canvas.removeEventListener('pointercancel', onCancel)
}
