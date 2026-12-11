/**
 * レンダラーの補助: 明るさの基準を測る(自動露出にあたる)のと、厚みの層をそのまま表示する確認用の表示。
 *
 * 明るさ: 実機は、検出器に届く線量が一定になるように出力を自動で合わせる。ここでは、造影前の画面の中央の
 * 透過の平均(対数の平均)を測り、それを表示の階調の中心にする。動画の途中では測り直さない(明るさが脈打たないように)
 */
import { UnsignedByteType, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three'
import { CHANNEL, type ChannelName } from './params'
import { createPassMaterial, type PassRunner } from './passes'

/** −log(透過) をこの値で割って 0〜1 に収める */
const _LOG_RANGE = 12

const _METER_FRAGMENT = /* glsl */ `
precision highp float;
out vec4 fragColor;
uniform sampler2D uMap;
void main() {
  // 中央の 40 % の範囲を 5 × 5 点で測る
  float sum = 0.0;
  for (int i = 0; i < 5; i++) {
    for (int j = 0; j < 5; j++) {
      vec2 uv = vec2(0.3) + vec2(float(i), float(j)) * 0.1;
      sum += log(max(texture(uMap, uv).r, 1e-5));
    }
  }
  float m = clamp(-sum / 25.0 / ${_LOG_RANGE.toFixed(1)}, 0.0, 1.0);
  // 8 ビットの描画先に、16 ビットぶんの精度で入れる
  fragColor = vec4(floor(m * 255.0) / 255.0, fract(m * 255.0), 0.0, 1.0);
}
`

const _CHANNEL_FRAGMENT = /* glsl */ `
precision highp float;
out vec4 fragColor;
uniform sampler2D uThickness;
uniform vec4 uChannel;
uniform float uScale;
in vec2 vUv;
void main() {
  float value = dot(texture(uThickness, vec2(1.0 - vUv.x, vUv.y)), uChannel) / uScale;
  // 負の厚み(閉じていないメッシュ・引きすぎ)は赤で出す
  fragColor = value < 0.0 ? vec4(min(-value, 1.0), 0.0, 0.0, 1.0) : vec4(vec3(min(value, 1.0)), 1.0);
}
`

/** 確認用の表示で、白になる厚み(mm) */
const _CHANNEL_SCALE: Record<ChannelName, number> = { iodine: 6, bone: 40, soft: 220, catheter: 3 }

export class RendererExtras {
  private readonly _meterTarget = new WebGLRenderTarget(1, 1, {
    type: UnsignedByteType,
    depthBuffer: false
  })
  private readonly _meter = createPassMaterial(_METER_FRAGMENT, { uMap: { value: null } })
  private readonly _channel = createPassMaterial(_CHANNEL_FRAGMENT, {
    uThickness: { value: null },
    uChannel: { value: [1, 0, 0, 0] },
    uScale: { value: 1 }
  })

  /** ぼかした透過の画像 map の、中央の平均の透過(対数の平均。0〜1) */
  meter(renderer: WebGLRenderer, passes: PassRunner, map: Texture): number {
    this._meter.uniforms.uMap!.value = map
    passes.run(renderer, this._meter, this._meterTarget)
    const pixel = new Uint8Array(4)
    renderer.readRenderTargetPixels(this._meterTarget, 0, 0, 1, 1, pixel)
    renderer.setRenderTarget(null)
    return decodeMeter(pixel[0]!, pixel[1]!)
  }

  /** 厚みの層 channel を、そのまま画面に出す */
  showChannel(
    renderer: WebGLRenderer,
    passes: PassRunner,
    thickness: Texture,
    channel: ChannelName
  ): void {
    this._channel.uniforms.uThickness!.value = thickness
    this._channel.uniforms.uChannel!.value = [...CHANNEL[channel]]
    this._channel.uniforms.uScale!.value = _CHANNEL_SCALE[channel]
    passes.run(renderer, this._channel, null)
  }

  dispose(): void {
    this._meterTarget.dispose()
    this._meter.dispose()
    this._channel.dispose()
  }
}

/** 測った 2 バイトから、平均の透過(0〜1)に戻す */
export function decodeMeter(high: number, low: number): number {
  return Math.exp(-((high + low / 255) / 255) * _LOG_RANGE)
}
