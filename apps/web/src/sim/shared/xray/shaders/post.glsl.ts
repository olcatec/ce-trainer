/**
 * 画像の流れのシェーダー(全画面)。厚み → 透過 → 散乱 → ノイズ → ぼけ → 残像 → 表示。
 * 乱数は画素・コマ・種の整数のハッシュから作る(どの GPU でも同じ値になる)
 */
export const FULLSCREEN_VERTEX = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

/** 厚み(R: 造影剤・G: 骨・B: 軟部・A: カテーテル)から、透過の割合(Beer–Lambert) */
export const TRANSMIT_FRAGMENT = /* glsl */ `
precision highp float;
out vec4 fragColor;
uniform sampler2D uThickness;
uniform vec4 uMu;
uniform float uIodineCompression;
uniform float uBoneSmoothing;
uniform float uBoneCompression;
in vec2 vUv;

// 骨の縁だけを 5 × 5 画素でならす。線形補間を使い、中心と周囲 8 回の参照で合成。
float smoothBone(float center) {
  vec2 d = 1.4 / vec2(textureSize(uThickness, 0));
  vec2 h = vec2(d.x, 0.0), v = vec2(0.0, d.y);
  float sides = texture(uThickness, vUv+h).g + texture(uThickness, vUv-h).g
              + texture(uThickness, vUv+v).g + texture(uThickness, vUv-v).g;
  float corners = texture(uThickness, vUv+h+v).g + texture(uThickness, vUv-h+v).g
                + texture(uThickness, vUv+h-v).g + texture(uThickness, vUv-h-v).g;
  return max(0.0, 0.09 * center + 0.105 * sides + 0.1225 * corners);
}

void main() {
  vec4 t = max(texture(uThickness, vUv), 0.0);
  if (uBoneSmoothing > 0.0) t.g = mix(t.g, smoothBone(t.g), uBoneSmoothing);
  // 斜位で骨が重なる部分は濃さの増え方を緩める。
  t.g /= 1.0 + uBoneCompression * t.g;
  // 交差や奥行き方向の走行で造影柱が局所的に厚いときだけ、周囲を超える分を圧縮。
  // 周囲の濃さは基準にだけ使い、細い枝や内腔の欠損へ造影を広げない。
  if (uIodineCompression > 0.0 && t.r > 0.75) {
    // 画面上の向きで補正が偏らないよう、半径約 3.7 画素の円周上で 8 点を読む。
    vec2 d = 2.6 / vec2(textureSize(uThickness, 0));
    vec2 e = vec2(d.x, -d.y);
    vec2 h = vec2(d.x * 1.414, 0.0), v = vec2(0.0, d.y * 1.414);
    float around = (textureLod(uThickness, vUv+d, 0.0).r + textureLod(uThickness, vUv-d, 0.0).r
                  + textureLod(uThickness, vUv+e, 0.0).r + textureLod(uThickness, vUv-e, 0.0).r
                  + textureLod(uThickness, vUv+h, 0.0).r + textureLod(uThickness, vUv-h, 0.0).r
                  + textureLod(uThickness, vUv+v, 0.0).r + textureLod(uThickness, vUv-v, 0.0).r) * 0.125;
    float excess = max(0.0, t.r - clamp(around, 0.75, 1.6));
    t.r += excess / (1.0 + uIodineCompression * excess) - excess;
  }
  fragColor = vec4(exp(-dot(uMu, t)));
}
`

/** 1 方向のぼけ(5 点)。散乱のかすみ(縮めた画像を広く)と検出器のぼけの両方に使う */
export const BLUR_FRAGMENT = /* glsl */ `
precision highp float;
out vec4 fragColor;
uniform sampler2D uMap;
uniform vec2 uStep;
uniform vec3 uWeights;
in vec2 vUv;
void main() {
  vec4 sum = texture(uMap, vUv) * uWeights.x;
  sum += (texture(uMap, vUv + uStep) + texture(uMap, vUv - uStep)) * uWeights.y;
  sum += (texture(uMap, vUv + 2.0 * uStep) + texture(uMap, vUv - 2.0 * uStep)) * uWeights.z;
  fragColor = sum;
}
`

/**
 * 一次線に散乱のかすみを足し、信号に応じた量子ノイズと読み出しノイズを乗せる。
 * ノイズは明るさの基準(uExposure。自動露出で測った透過の平均)に対する割合で決める: 体が厚くて透過が少ないときは、
 * 実機は線量を上げて検出器の信号をそろえるので、粒の粗さは体の厚さによらない
 */
export const NOISE_FRAGMENT = /* glsl */ `
precision highp float;
out vec4 fragColor;
precision highp int;
uniform sampler2D uPrimary;
uniform sampler2D uScatter;
uniform float uScatterRatio;
uniform float uQuantum;
uniform float uRead;
uniform float uExposure;
uniform uint uFrame;
uniform uint uSeed;
in vec2 vUv;

uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

// 4 つの一様な値の和から、およそ正規分布(分散 1)の値
float gauss(uint h) {
  float sum = float(h & 255u) + float((h >> 8u) & 255u) + float((h >> 16u) & 255u) + float(h >> 24u);
  return (sum / 255.0 - 2.0) * 1.7320508;
}

void main() {
  float primary = texture(uPrimary, vUv).r;
  float scatter = texture(uScatter, vUv).r;
  float signal = (primary + uScatterRatio * scatter) / (1.0 + uScatterRatio);
  uvec3 h = pcg3d(uvec3(uvec2(gl_FragCoord.xy), uFrame * 7919u + uSeed));
  float noisy = signal
    + (sqrt(max(signal / uExposure, 0.0)) * uQuantum * gauss(h.x) + uRead * gauss(h.y)) * uExposure;
  fragColor = vec4(max(noisy, 1e-4));
}
`

/** コマの残像(前のコマを少し残す) */
export const LAG_FRAGMENT = /* glsl */ `
precision highp float;
out vec4 fragColor;
uniform sampler2D uCurrent;
uniform sampler2D uPrevious;
uniform float uLag;
in vec2 vUv;
void main() {
  fragColor = mix(texture(uCurrent, vUv), texture(uPrevious, vUv), uLag);
}
`

/** 表示: 対数 → 輪郭の強調 → 階調(血管は暗く。uInvert で反転)→ 黒と白の明るさ → 表示の段の粒 → コリメータと周辺の減光 → 左右の反転 */
export const DISPLAY_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
out vec4 fragColor;
uniform float uBlack;
uniform float uWhite;
uniform float uDisplayNoise;
uniform float uInvert;
uniform uint uFrame;
uniform uint uSeed;
uniform sampler2D uMap;
uniform sampler2D uLow;
uniform float uCompress;
uniform sampler2D uAround;
uniform float uSharpen;
uniform float uSharpenCompression;
uniform float uCenter;
uniform float uContrast;
uniform float uCollimator;
uniform float uSoftness;
uniform float uVignette;
in vec2 vUv;

uint hash2(uvec2 p) {
  uvec3 v = uvec3(p, uFrame * 7919u + uSeed) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v.x;
}

// およそ正規分布(分散 1)の値(4 つの一様な値の和)
float gaussAt(ivec2 p) {
  uint h = hash2(uvec2(p));
  float sum = float(h & 255u) + float((h >> 8u) & 255u) + float((h >> 16u) & 255u) + float(h >> 24u);
  return (sum / 255.0 - 2.0) * 1.7320508;
}

// 隣とゆるく相関する粒(十字の重み 2・1・1・1・1。隣の画素との相関は約 0.4)
float grain() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float n = 2.0 * gaussAt(p) + gaussAt(p + ivec2(1, 0)) + gaussAt(p - ivec2(1, 0))
    + gaussAt(p + ivec2(0, 1)) + gaussAt(p - ivec2(0, 1));
  return n / 2.828427;
}

void main() {
  vec2 uv = vec2(1.0 - vUv.x, vUv.y);
  float center = log(max(texture(uMap, uv).r, 1e-4));
  float around = log(max(texture(uAround, uv).r, 1e-4));
  // アンシャープマスクの小さな差は保ち、血管の外側の白い縁は強めに抑える。
  float detail = center - around;
  float scaled = uSharpenCompression * detail * (detail > 0.0 ? 5.0 : 1.0);
  float value = center + uSharpen * detail * inversesqrt(1.0 + scaled * scaled);
  // 大きな明暗の差を縮める(縮めてぼかした透過の明暗を、基準の明るさからの差の割合だけ引く)
  value -= uCompress * (log(max(texture(uLow, uv).r, 1e-4)) - log(uCenter));
  // 対数の値を、基準の明るさを中心に S 字の階調へ
  float gray = 1.0 / (1.0 + exp(-uContrast * (value - log(uCenter))));
  // 胸部の X 線写真は白黒が逆(空気が黒・骨が白)。透視(心カテ)は 0 のまま
  if (uInvert > 0.5) gray = 1.0 - gray;
  gray = mix(uBlack, uWhite, gray) + uDisplayNoise * grain();
  vec2 p = abs(vUv - 0.5) * 2.0;
  gray *= 1.0 - uVignette * dot(p, p) * 0.5;
  float edge = max(p.x, p.y);
  gray *= 1.0 - smoothstep(uCollimator - uSoftness, uCollimator + uSoftness, edge);
  fragColor = vec4(vec3(gray), 1.0);
}
`
