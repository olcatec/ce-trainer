/**
 * 動画の書き出しの道具(tools/cath-studio)が、ヘッドレスのブラウザの中から使う入口。
 * `/cath/capture/` のページが `window.cathStudio` に置く。1 コマずつ決まった時刻で描き、グレーの画素をそのまま返す。
 * いまの場面は測定用の仮のもの(sim/cath/spike/)。コアの症例から描けるようになったら、症例を受け取る形に変える
 */
import type { OstiaSpec } from '@/sim/cath/quiz/caseDoc'
import type { CatheterSpec, RefluxSpec } from '../aortaCore'
import spineInfo from '@/sim/shared/xray/assets/spine.json'
import { DEFAULT_TREE, type TreeSpec } from '../coronaryCore'
import { cathCoreVersion } from '../core'
import type { Rhythm } from '../core'
import { createSpikeScene, DEFAULT_RHYTHM } from '../spike/spikeScene'
import { DEFAULT_CATHETER, defaultInjection, TEST_AORTA } from '../spike/testAorta'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import type { XrayParams } from '@/sim/shared/xray/params'

/** 1 本の動画の指定 */
export interface StudioJob {
  view: CarmAngles
  /** 心拍・RR のゆらぎ・呼吸(省いた項目は既定: 心拍 70・息止め・RR のゆらぎ ±15 ms) */
  rhythm?: Partial<Rhythm>
  /** カテーテル(省いた項目は既定: 大腿からの JL 4 で左)。かけた側の冠動脈だけが造影される */
  catheter?: Partial<CatheterSpec>
  /** 冠動脈の木の指定(省いた項目は既定: 右優位・蛇行 35・ばらつき 0・種 1) */
  anatomy?: Partial<TreeSpec>
  /** 走行に合わせた冠動脈入口部の高さと方向。省略時は標準の大動脈。 */
  aorta?: OstiaSpec
  /** 肺紋理を入れるか(既定: 入れる) */
  lungMarkings?: boolean
  /** 注入と逆流の値の上書き(省いた項目は、その冠動脈の既定) */
  injection?: Partial<RefluxSpec>
  /** レンダラーの数値の上書き(調整の画面で書き出した設定) */
  params?: Partial<XrayParams>
  /** 明るさの基準を自動で合わせるか(既定: 合わせる) */
  autoExposure?: boolean
}

export interface StudioInfo {
  ok: boolean
  reason: string
  gpu: string
  engine: string
  size: number
  loopSeconds: number
  /** 動画に写っている素材の出典(配るときに表示する) */
  credits: string[]
}

export interface Studio {
  info: StudioInfo
  /** 動画の指定を入れる(明るさの基準もここで合わせる)。使った数値を返す */
  prepare(job: StudioJob): XrayParams
  /** コマ frame(時刻は frame ÷ fps)を描き、上の行から並べたグレー 8 ビットの画素を base64 で返す */
  renderFrame(frame: number, fps: number): string
}

function _base64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export async function createStudio(canvas: HTMLCanvasElement): Promise<Studio> {
  const scene = await createSpikeScene(canvas)
  const { xray } = scene
  const size = xray.params.size
  const gl = xray.renderer.getContext()
  const rgba = new Uint8Array(size * size * 4)
  const gray = new Uint8Array(size * size)
  const defaults = { ...xray.params }
  let view: CarmAngles = { lao: 0, cranial: 0 }
  return {
    info: {
      ok: xray.capabilities.ok,
      reason: xray.capabilities.reason,
      gpu: xray.capabilities.gpu,
      engine: cathCoreVersion(),
      size,
      loopSeconds: scene.loopSeconds,
      credits: [spineInfo.source.credit]
    },
    prepare(job) {
      view = job.view
      // 画像の大きさは、開いているレンダラーと変えられない
      xray.params = { ...defaults, ...job.params, size }
      scene.setRhythm({ ...DEFAULT_RHYTHM, ...job.rhythm })
      scene.setAnatomy({ ...DEFAULT_TREE, ...job.anatomy }, { ...TEST_AORTA, ...job.aorta })
      scene.setLungMarkings(job.lungMarkings !== false)
      scene.setCatheter({ ...DEFAULT_CATHETER, ...job.catheter })
      scene.setInjection({ ...defaultInjection(scene.engagement().vessel), ...job.injection })
      if (job.autoExposure !== false) scene.calibrate(view)
      xray.resetTemporal()
      return { ...xray.params }
    },
    renderFrame(frame, fps) {
      scene.renderAt(frame / fps, view, frame)
      // 描いた直後(画面に出す前)なら、描画のバッファをそのまま読める。readPixels は下の行から返す
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
      for (let y = 0; y < size; y++) {
        const from = (size - 1 - y) * size * 4
        for (let x = 0; x < size; x++) gray[y * size + x] = rgba[from + x * 4]!
      }
      return _base64(gray)
    }
  }
}
