/** 画像の流れの段ごとの材料(透過 → ぼけ → ノイズ → 残像 → 表示)。数値は XrayRenderer が毎コマ入れる */
import type { ShaderMaterial } from 'three'
import { createPassMaterial } from './passes'
import {
  BLUR_FRAGMENT,
  DISPLAY_FRAGMENT,
  LAG_FRAGMENT,
  NOISE_FRAGMENT,
  TRANSMIT_FRAGMENT
} from './shaders/post.glsl'

export interface PipelineMaterials {
  transmit: ShaderMaterial
  blur: ShaderMaterial
  noise: ShaderMaterial
  lag: ShaderMaterial
  display: ShaderMaterial
}

export function createPipelineMaterials(): PipelineMaterials {
  return {
    transmit: createPassMaterial(TRANSMIT_FRAGMENT, {
      uThickness: { value: null },
      uIodineCompression: { value: 0 },
      uBoneSmoothing: { value: 0 },
      uBoneCompression: { value: 0 },
      uMu: { value: [0, 0, 0, 0] }
    }),
    blur: createPassMaterial(BLUR_FRAGMENT, {
      uMap: { value: null },
      uStep: { value: [0, 0] },
      uWeights: { value: [1, 0, 0] }
    }),
    noise: createPassMaterial(NOISE_FRAGMENT, {
      uPrimary: { value: null },
      uScatter: { value: null },
      uScatterRatio: { value: 0 },
      uQuantum: { value: 0 },
      uRead: { value: 0 },
      uExposure: { value: 0.1 },
      uFrame: { value: 0 },
      uSeed: { value: 1 }
    }),
    lag: createPassMaterial(LAG_FRAGMENT, {
      uCurrent: { value: null },
      uPrevious: { value: null },
      uLag: { value: 0 }
    }),
    display: createPassMaterial(DISPLAY_FRAGMENT, {
      uMap: { value: null },
      uLow: { value: null },
      uCompress: { value: 0 },
      uAround: { value: null },
      uSharpen: { value: 0 },
      uSharpenCompression: { value: 0 },
      uCenter: { value: 0.2 },
      uContrast: { value: 1 },
      uCollimator: { value: 1 },
      uSoftness: { value: 0.02 },
      uVignette: { value: 0 },
      uBlack: { value: 0 },
      uWhite: { value: 1 },
      uDisplayNoise: { value: 0 },
      uInvert: { value: 0 },
      uFrame: { value: 0 },
      uSeed: { value: 1 }
    })
  }
}
