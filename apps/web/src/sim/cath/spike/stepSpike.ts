/**
 * 測定用の仮の形を、決まった時刻のコマで 1 枚ずつ描く(見本の動画の書き出し用)。
 * `/cath/spike/?capture` で開くと、測定を始めずに `window.cathSpike` にこの道具を置く。
 * 動画の書き出しの本体(tools/cath-studio)ができたら消す
 */
import type { CarmAngles } from '../xray/carmCamera'
import { createSpikeScene } from './spikeScene'

export interface SpikeStepper {
  ok: boolean
  /** コマ frame(fps で割った時刻)を、角度 view で描く。描いた直後の画像を PNG の data URL で返す */
  renderFrame(frame: number, fps: number, view: CarmAngles): string
}

export async function createSpikeStepper(canvas: HTMLCanvasElement): Promise<SpikeStepper> {
  const scene = await createSpikeScene(canvas)
  return {
    ok: scene.xray.capabilities.ok,
    renderFrame(frame, fps, view) {
      scene.renderAt(frame / fps, view, frame)
      // 描いた直後(画面に出す前)なら、描画のバッファをそのまま読める
      return canvas.toDataURL('image/png')
    }
  }
}
