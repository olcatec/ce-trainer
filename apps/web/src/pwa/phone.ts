// ブラウザの幅や画面の回転でページとオフライン保存の選択が変わらないようにする。
export function isPhone(
  screenSize: Pick<Screen, 'width' | 'height'> = window.screen,
  touchPoints = navigator.maxTouchPoints
) {
  return touchPoints > 0 && Math.min(screenSize.width, screenSize.height) <= 600
}
