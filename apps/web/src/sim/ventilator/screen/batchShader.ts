/**
 * pixi.js 8.23 の文字化けの回避(試作 sim/ventilator/spike/spikeScreen.ts から移した)。
 * DefaultBatcher のシェーダーはモジュールで 1 つで、最初に作ったときの maxTextures のまま使い回される。
 * canvas の描画(16)のあとで同じページに WebGL の描画を作ると、WebGL が 16 より多くのテクスチャを 1 回にまとめ、
 * 17 枚目からの文字が別の文字のテクスチャで描かれる。アプリを作るたびに、いまのレンダラーの数で作り直させる
 */
import { DefaultBatcher, type Application } from 'pixi.js'

export function syncBatchShader(app: Application): void {
  const maxTextures = app.renderer.limits.maxBatchableTextures
  const batcher = new DefaultBatcher({ maxTextures })
  batcher._updateMaxTextures(maxTextures)
  batcher.destroy()
}
