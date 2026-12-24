export const HEART_VERTEX = /* glsl */ `
attribute vec3 restMm;
varying vec3 local;
varying vec3 world;
void main(){
  local = restMm;
  world = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`

/** 表と裏の差で X 線が通過した厚みを得る。軟部のむらは表面に沿った等価厚の差(mm)。 */
export const HEART_FRAGMENT = /* glsl */ `
uniform float uReference;
uniform float uLength;
varying vec3 local;
varying vec3 world;

float hash(vec3 p) {
  vec3 a = fract(p * vec3(0.1031, 0.11369, 0.13787));
  a += dot(a, a.yzx + 19.19);
  return fract((a.x + a.y) * a.z);
}

float tissue(vec3 p) {
  vec3 i = floor(p);
  vec3 w = fract(p);
  w = w*w*(3.0 - 2.0*w);
  vec3 a = vec3(1,0,0);
  vec3 b = vec3(0,1,0);
  vec3 c = vec3(0,0,1);
  return mix(
    mix(mix(hash(i),hash(i+a),w.x),mix(hash(i+b),hash(i+a+b),w.x),w.y),
    mix(mix(hash(i+c),hash(i+a+c),w.x),mix(hash(i+b+c),hash(i+a+b+c),w.x),w.y),
    w.z) - 0.5;
}

void main(){
  float chord = length(world - cameraPosition) - uReference;
  float side = gl_FrontFacing ? -1.0 : 1.0;
  // 心臓と肺は別々に動く。それぞれの静止時の座標で模様を作り、表と裏の差を足す。
  vec3 p = mat3(0.80, 0.60, 0.0, -0.48, 0.64, 0.60, 0.36, -0.48, 0.80)*local;
  #ifdef LUNG
  float variation = 4.2*tissue(p/14.0) + 4.8*tissue(local/5.0) + 3.4*tissue(p/2.1);
  // 肺のむらも空気の等価厚に含める。B には肺の血管だけを別に積算する。
  gl_FragColor = side * vec4(0.0, 0.0, 0.0, chord - 1.6 * variation);
  #else
  // 房室溝と室間溝付近の軟部の厚みに緩やかな差を付ける。座標は変形前の心臓に固定する。
  float av = (local.z - uLength + 0.12 * local.y) / 9.0;
  float iv = (local.x - 0.15 * local.y - 0.1 * local.z) / 8.0;
  float groove = 2.0 * exp(-av*av) + 1.3 * exp(-iv*iv) * (1.0 - smoothstep(0.8, 1.1, local.z / uLength));
  float variation = 6.0*tissue(p/15.0) + 3.8*tissue(local/6.8) + 2.0*tissue(p/2.7);
  gl_FragColor = vec4(side * chord, side * variation - groove, 0.0, 0.0);
  #endif
}
`

/** σ = 3.55 画素のガウスぼかし。隣り合う 2 点を線形補間し、21 点を 11 回で読む。 */
export const TISSUE_BLUR = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform vec2 uStep;
in vec2 vUv;
out vec4 fragColor;
vec4 pairAt(float radius) {
  vec2 d = radius * uStep;
  return texture(uMap, vUv-d) + texture(uMap, vUv+d);
}
void main(){
  fragColor = 0.112716 * texture(uMap, vUv)
            + 0.204508 * pairAt(1.47028)
            + 0.138615 * pairAt(3.43101)
            + 0.068825 * pairAt(5.39259)
            + 0.025029 * pairAt(7.35546)
            + 0.006665 * pairAt(9.31999);
}
`

/** 心膜周囲の緩やかな移行帯。軟部チャンネルだけへ加算する。 */
export const COMPOSITE_FRAGMENT = /* glsl */ `
uniform sampler2D uRaw;
uniform sampler2D uSoft;
uniform float uAir;
uniform float uInspiration;
varying vec2 coord;
void main(){
  vec4 raw = texture2D(uRaw, coord);
  vec4 soft = texture2D(uSoft, coord);
  // 心膜をかすめる光線でも肺との境界を残す。心臓の内部の濃淡は縁まで持ち出さない。
  float heart = max(0.0, mix(soft.r, raw.r, 0.50));
  float detail = smoothstep(6.0, 58.0, heart) * (1.65 * raw.g + 0.35 * soft.g);
  float occupied = max(0.0, 0.94 * heart + detail);
  // 肺を長く通る光線で横隔膜の縁が帯状に強調されるのを抑える。
  // 心膜と重なるほど圧縮を弱め、残った空気だけを吸気で明るくする。
  float lung = mix(soft.a, raw.a, 0.30);
  float depth = max(0.0, lung - 0.4 * occupied - 85.0);
  float air = max(lung - occupied - 0.47 * depth, 0.0);
  float gain = 0.46 + 0.015 * uInspiration;
  // 肺門部で重なる枝や、光線と平行な枝の影を圧縮する。空気のない所には足さない。
  float vessels = max(0.0, mix(soft.b, raw.b, 0.71));
  float marking = smoothstep(0.0, 48.0, air) * 1.42 * vessels / (1.0 + vessels / 20.0);
  gl_FragColor = vec4(0.0, 0.0, uAir * (-gain * air + marking), 0.0);
}
`
