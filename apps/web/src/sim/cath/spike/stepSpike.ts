/**
 * 測定用の仮の形を、決まった時刻のコマで 1 枚ずつ描く(見本の動画の書き出し用)。
 * `/cath/spike/?capture` で開くと、測定を始めずに `window.cathSpike` にこの道具を置く。
 * 動画の書き出しの本体(tools/cath-studio)ができたら消す
 */
import type { CarmAngles } from '../xray/carmCamera'
import { POINT_STRIDE, VesselLayer } from '../xray/vesselLayer'
import { XrayRenderer } from '../xray/XrayRenderer'
import { addTestBackground } from './testBackground'
import { animateTestTree, buildTestTree } from './testTree'

export interface SpikeStepper {
  ok: boolean
  /** コマ frame(fps で割った時刻)を、角度 view で描く。描いた直後の画像を PNG の data URL で返す */
  renderFrame(frame: number, fps: number, view: CarmAngles): string
}

export function createSpikeStepper(canvas: HTMLCanvasElement): SpikeStepper {
  const xray = new XrayRenderer(canvas)
  const tree = buildTestTree()
  const vessels = new VesselLayer(tree.branches, 'iodine')
  const catheter = new VesselLayer(
    [{ first: 0, count: tree.catheter.length / POINT_STRIDE }],
    'catheter'
  )
  catheter.update(tree.catheter)
  xray.scene.add(vessels.mesh, catheter.mesh)
  addTestBackground(xray.scene, xray.params.sourceToIso)
  const points = new Float32Array(tree.points * POINT_STRIDE)
  return {
    ok: xray.capabilities.ok,
    renderFrame(frame, fps, view) {
      animateTestTree(tree, frame / fps, points)
      vessels.update(points)
      xray.setView(view)
      xray.render(frame)
      // 描いた直後(画面に出す前)なら、描画のバッファをそのまま読める
      return canvas.toDataURL('image/png')
    }
  }
}
