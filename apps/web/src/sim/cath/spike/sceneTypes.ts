import type { WebGLRenderTarget } from 'three'
import type { AortaSpec, CatheterSpec, RefluxSpec, VesselName } from '@/sim/cath/aortaCore'
import type { TreeSpec } from '@/sim/cath/coronaryCore'
import type { Rhythm } from '@/sim/cath/core'
import type { CarmAngles } from '@/sim/shared/xray/carmCamera'
import type { XrayRenderer } from '@/sim/shared/xray/XrayRenderer'
import type { TableTransition } from '@/sim/cath/spike/tablePan'

export interface SpikeScene {
  xray: XrayRenderer
  triangles: { vessels: number; heart: number; background: number }
  /** 1 回の造影の長さ(秒)。この長さで繰り返す */
  loopSeconds: number
  /** 時刻(秒)を角度 view で描く。frame はノイズの乱数に使うコマの番号 */
  renderAt(
    seconds: number,
    view: CarmAngles,
    frame: number,
    seed?: number,
    transition?: TableTransition
  ): void
  /**
   * いまの時刻のまま(直前の renderAt と同じ場面)、別の角度 view で描く(心カテクイック判定の 2 方向。output を省くとキャンバスへ)。
   * 残像と明るさの基準は、呼ぶ前に xray.useChannel で替えておく。seed はノイズの乱数(2 方向で粒をそろえない)
   */
  renderView(
    view: CarmAngles,
    frame: number,
    output: WebGLRenderTarget | null,
    seed: number,
    transition?: TableTransition
  ): void
  /** 明るさの基準を、角度 view の造影前の画面に合わせる(自動露出にあたる)。測った透過の平均を返す */
  calibrate(view: CarmAngles): number
  /** 心拍・RR のゆらぎ・呼吸を替える */
  setRhythm(rhythm: Rhythm): void
  /** カテーテルを替える(かけられない組み合わせは例外)。注入は、その冠動脈の既定の値に戻る */
  setCatheter(spec: CatheterSpec): void
  /**
   * 注入と逆流の値を替える。冠動脈の流れは、病変で注入を受け入れられない分を減らして使う
   * (強い狭窄・近位の閉塞ほど、カスプへの逆流が増える)
   */
  setInjection(spec: RefluxSpec): void
  /** いまのカテーテルの、かかっている冠動脈と、腕と対側の壁の角度(度。JR には無い) */
  engagement(): { vessel: VesselName; contactAngleDeg: number | null }
  /**
   * 冠動脈の木を作り直す(優位の型・蛇行・ばらつき・種)。base は姿勢を当てる前の大動脈
   * (入口部の高さ・向きを症例のパターンで変えるとき。省くと TEST_AORTA)
   */
  setAnatomy(spec: TreeSpec, base?: AortaSpec): void
  /** 左室の AHA 17 区域ごとの収縮の倍率(正常 1。木を作り直すと変わる) */
  wallSegments(): number[]
  /** 反対側の冠動脈にも同時に造影するか(CTO の両側同時の造影) */
  setDual(on: boolean): void
  /** 肺紋理を入れるか(既定は入れる) */
  setLungMarkings(on: boolean): void
  /** 最後に描いたコマの、造影している冠動脈の AHA の区域の番号の位置(画面の左上を 0、右下を 1。表示の左右の反転も入れた値) */
  segmentMarks(): { label: string; x: number; y: number }[]
}
