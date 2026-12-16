/** タッチ端末は縦横を切り替えても同じメッシュを使い続ける。 */
export function lightweight(screenWidth: number, screenHeight: number, touch: boolean): boolean {
  const short = Math.min(screenWidth, screenHeight)
  return short < 1024 && (touch || Math.max(screenWidth, screenHeight) < 1024)
}

/** PC は物理ピクセルを使う。GPU の描画上限を超えるときだけ縮める。 */
export function roomRatio(
  lite: boolean,
  dpr: number,
  moving: boolean,
  size: number,
  limit: number
): number {
  const ratio = lite ? Math.min(dpr, 1.5) * (moving ? 0.75 : 1) : dpr
  return Math.min(ratio, limit / Math.max(1, size))
}
