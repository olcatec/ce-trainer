/**
 * 入口部からあふれた造影剤の雲(カスプの溜まりと、上行大動脈へ流れる分)。
 * 視線に沿って濃さを積分して厚みにする(楕円体のメッシュの中だけ)。濃さは時刻と心周期の時相から式で決まり、
 * 前のコマに依らない(コマ送り・見直しで時刻を飛ばしても同じ絵)。
 *
 * 見え方の考え方(docs/models/cath.md「カスプの雲」。2026-12-15 オーナー依頼「渦巻きが不自然。実際の症例・理論から」):
 * - 拡張期: 弁は閉じ、洞の血流は遅い。あふれた造影剤は入口部から洞の底(閉じた弁尖)へ広がって溜まる。
 *   下の縁(弁尖と洞の壁)はくっきり、上(大動脈へ開いた側)は薄くぼける。ほとんど動かない
 * - 収縮期(駆出): 弁が開いて洞が押され、駆出に引かれて、溜まった分の多く(コアの 1 拍で残る割合の残り)が
 *   上へ吸い出される(上ほど速く伸びる)。伸びながらちぎれ、上行大動脈を上って薄まり、駆出の後 0.25 秒ほどで消える。
 *   洞に残る分は、その場で薄くなる。洞の中の渦は駆出の間だけで、速く薄まるので回して見せない
 * - むらは雲に貼り付いて一緒に運ばれる(回さない)。上行大動脈の分は、駆出の間だけ上へ流れる
 */
import {
  AddEquation,
  CustomBlending,
  FrontSide,
  Matrix4,
  Mesh,
  OneFactor,
  ShaderMaterial,
  SphereGeometry,
  Vector3
} from 'three'
import type { InjectionState } from '../aortaCore'

/** 1 本の視線あたりの積分の段数 */
const _STEPS = 28
/** 駆出で、洞の雲が上へ吸い出される量(洞の楕円体の縦の半径を 1 とする) */
const _LIFT = 2.2
/** 駆出が終わってから、吸い出された分が薄まって消えるまでの時間(ms)と、その間にさらに上へ動く量 */
const _FADE_MS = 250
const _LIFT_AFTER = 2.5
/** 上行大動脈の壁沿いで、むらが上へ運ばれる速さ(mm/ms。駆出の間だけ) */
const _PLUME_SPEED_MM_MS = 0.25

const _VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const _FRAGMENT = /* glsl */ `
uniform vec4 uChannel;
// 世界 → メッシュの単位球
uniform mat4 uInverse;
// メッシュの単位球 → 雲の座標(洞: 洞の楕円体を単位球にした座標。筋: 筋の楕円体の座標)
uniform mat4 uMeshToCloud;
uniform int uKind;
uniform float uTime;
uniform float uSeed;
uniform float uLift;
uniform float uTear;
uniform float uResident;
uniform float uTongue;
uniform float uFill;
uniform float uTransport;
varying vec3 vWorld;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3) + uSeed);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
        mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
        mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

float fbm(vec3 p) {
  return 0.55 * noise(p) + 0.3 * noise(p * 2.03 + 7.1) + 0.15 * noise(p * 4.1 + 13.7);
}

// 位置をノイズで少しずらして、縁を綿のように崩す
vec3 warp(vec3 q) {
  return q + 0.35 * (vec3(noise(q * 0.8 + 3.1), noise(q * 0.8 + 8.3), noise(q * 0.8 + 1.7)) - 0.5);
}

// 洞の雲の形。c は雲に貼り付いた座標(洞の楕円体を単位球にした座標。x: 外向き・y: 周り・z: 大動脈の軸の上向き)。
// 入口部は上の外側の角(0.95, 0, 0.95)あたり。soft は下の縁のぼけ(0: 弁尖と壁でくっきり)、tear はちぎれ方
float sinusShape(vec3 c, float soft, float tear) {
  // むらは雲と一緒に運ばれ、ゆっくり形を変える
  float n = fbm(warp(c * 1.9 + vec3(0.0, uTime * 0.07, -uTime * 0.05)));
  // 洞の形: 壁と閉じた弁尖の側(下半分)はくっきり。上は大動脈へ開いていて、上へ行くほど縁がぼける
  float up = clamp(c.z, 0.0, 1.0);
  float low = length(vec3(c.x, c.y, min(c.z, 0.0))) + (n - 0.5) * (0.15 + 0.35 * soft);
  float pocket = 1.0 - smoothstep(0.86 - 0.35 * soft - 0.25 * up, 1.0 + 0.15 * up, low);
  float top = 1.0 - smoothstep(0.55, 1.35, c.z + (n - 0.5) * 0.6);
  // 入口部から広がる: 少ないうちは入口部の近く、多いと洞の底まで
  float reach = mix(0.9, 2.6, uFill);
  float fromOstium = distance(c, vec3(0.95, 0.0, 0.95)) + (n - 0.5) * 0.5;
  float near = 1.0 - smoothstep(reach * 0.55, reach, fromOstium);
  // 洞を満たしても一様な塊にせず、入口部を離れて血液と混ざるほど淡くする
  float dilution = 1.0 - 0.78 * smoothstep(0.3, 1.85, fromOstium);
  float puffs = smoothstep(0.25 + 0.3 * tear, 0.65 + 0.15 * tear, n);
  return pocket * top * near * dilution * (0.25 + 0.75 * puffs);
}

// 洞の雲 = 洞に残っている分 + その駆出で吸い出された分(上へ伸びながら、上行大動脈で薄まって消える)
float sinus(vec3 p) {
  float sum = uResident > 0.0 ? uResident * sinusShape(p, 0.0, uTear * 0.5) : 0.0;
  if (uTongue > 0.0) {
    // 上ほど大きく動いて伸びる・少し大動脈の中ほどへ寄る
    float rise = uLift * (0.55 + 0.45 * clamp((p.z + 1.0) * 0.5, 0.0, 1.5));
    vec3 c = p - vec3(-0.25 * uLift, 0.0, rise);
    // 吸い出されながら細くなる(壁沿いの流れに引き込まれる)
    c.xy *= 1.0 + 0.3 * uLift;
    float fade = 1.0 - smoothstep(1.4, 3.4, p.z);
    sum += uTongue * sinusShape(c, 1.0, 1.0) * fade;
  }
  return sum;
}

// 上行大動脈へ流れる筋。p は筋の楕円体を単位球にした座標(z: 入口部 -1 → 上 +1)
float plume(vec3 p) {
  float t = clamp((p.z + 1.0) * 0.5, 0.0, 1.0);
  // 上へ行くほど広がる
  float width = mix(0.35, 1.0, t);
  float body = 1.0 - smoothstep(0.5, 1.0, length(p.xy) / width);
  // むらは駆出の間だけ上へ流れる。上ほどちぎれて薄まる
  float n = fbm(warp(vec3(p.xy * 2.2 / width, (p.z - uTransport) * 1.5) + vec3(0.0, uTime * 0.05, 0.0)));
  float puffs = smoothstep(0.35 + 0.2 * t, 0.7, n);
  float along = pow(1.0 - t, 1.5) * smoothstep(-1.0, -0.85, p.z);
  return body * along * puffs;
}

void main() {
  vec3 dirWorld = normalize(vWorld - cameraPosition);
  vec3 origin = (uInverse * vec4(vWorld, 1.0)).xyz;
  vec3 dir = (uInverse * vec4(dirWorld, 0.0)).xyz;
  // 単位球と視線の交わり(t は世界の mm)
  float a = dot(dir, dir);
  float b = dot(origin, dir);
  float c = dot(origin, origin) - 1.0;
  float disc = b * b - a * c;
  if (disc <= 0.0) discard;
  float root = sqrt(disc);
  float near = max((-b - root) / a, 0.0);
  float far = (-b + root) / a;
  float step = (far - near) / float(${_STEPS});
  float sum = 0.0;
  for (int i = 0; i < ${_STEPS}; i++) {
    vec3 m = origin + dir * (near + (float(i) + 0.5) * step);
    vec3 p = (uMeshToCloud * vec4(m, 1.0)).xyz;
    sum += uKind == 0 ? sinus(p) : plume(p);
  }
  gl_FragColor = uChannel * (sum * step);
}
`

/**
 * 洞の雲の濃さの合わせ。広がり(uFill)ごとの、雲の濃さを洞の楕円体の中で積分した値(一様に 1 の楕円体を 1 とする。
 * ノイズを数値で見積もった)。溜まった量 ÷ これで広がりの小さいうちは入口付近を濃くし、その後で距離に応じて薄める
 */
const _SINUS_FILLS = [0, 0.1, 0.25, 0.5, 0.75, 1]
const _SINUS_OCCUPIED = [0.047, 0.074, 0.13, 0.275, 0.45, 0.584]
/** 筋の濃さの合わせ(前の、太さ 3→8 mm の管と総量をそろえる。ノイズで抜ける分を数値で見積もった) */
const _PLUME_NORMALIZE = 7.6
/** 洞の雲のメッシュ: 洞の楕円体の座標で、x・y は ±1.15、z は -1.1〜3.5(吸い出された分まで入る) */
const _SINUS_MESH = new Matrix4().makeTranslation(0, 0, 1.2).scale(new Vector3(1.15, 1.15, 2.3))

function occupied(fill: number): number {
  for (let i = 1; i < _SINUS_FILLS.length; i++) {
    const hi = _SINUS_FILLS[i]!
    if (fill <= hi) {
      const lo = _SINUS_FILLS[i - 1]!
      const k = (fill - lo) / (hi - lo)
      return _SINUS_OCCUPIED[i - 1]! + (_SINUS_OCCUPIED[i]! - _SINUS_OCCUPIED[i - 1]!) * k
    }
  }
  return _SINUS_OCCUPIED[_SINUS_OCCUPIED.length - 1]!
}

const _smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

/**
 * 駆出で吸い出された分の動き: lift は上へ動いた量(洞の楕円体の縦の半径を 1 とする)、
 * left はまだ見えている割合(駆出が終わると、上行大動脈で薄まって消える)
 */
export function sinusTongue(state: Pick<InjectionState, 'ejection' | 'sinceEjectionMs'>): {
  lift: number
  left: number
} {
  if (state.ejection <= 0) return { lift: 0, left: 0 }
  if (state.ejection < 1) return { lift: _LIFT * state.ejection ** 1.2, left: 1 }
  const after = state.sinceEjectionMs / _FADE_MS
  return { lift: _LIFT + _LIFT_AFTER * after, left: 1 - _smooth(after) }
}

/** 洞の雲の値(density は溜まった量 1 のときの濃さ)。どれも時間に対して連続(拍の切れ目・消え終わりで跳ばない) */
export function sinusUniforms(
  state: Pick<InjectionState, 'pool' | 'poolBeforeEjection' | 'ejection' | 'sinceEjectionMs'>,
  density: number
): { lift: number; tear: number; fill: number; resident: number; tongue: number } {
  const tongue = sinusTongue(state)
  const pool = Math.max(0, state.pool)
  const washed = Math.max(0, state.poolBeforeEjection - pool) * tongue.left
  // 広がりは、吸い出される前の量で決める(吸い出されている間に形が縮まないように)。
  // 吸い出された分が消えるのに合わせて、残っている分の量へ戻す
  const fill = Math.min(1, Math.sqrt((pool + washed) * 4))
  const scale = density / occupied(fill)
  return {
    lift: tongue.lift,
    // 残っている分のちぎれ方も、吸い出された分と一緒に戻す(拡張期は 0。正規化の表は 0 で見積もった)
    tear: Math.min(1, tongue.lift / _LIFT) * tongue.left,
    fill,
    resident: pool * scale,
    tongue: washed * scale
  }
}

export interface RefluxCloud {
  mesh: Mesh
  dispose(): void
}

function createCloudMesh(kind: 0 | 1, seed: number): { mesh: Mesh; material: ShaderMaterial } {
  const material = new ShaderMaterial({
    vertexShader: _VERTEX,
    fragmentShader: _FRAGMENT,
    uniforms: {
      uChannel: { value: [0, 0, 0, 0] },
      uInverse: { value: new Matrix4() },
      uMeshToCloud: { value: new Matrix4() },
      uKind: { value: kind },
      uTime: { value: 0 },
      uSeed: { value: seed },
      uLift: { value: 0 },
      uTear: { value: 0 },
      uResident: { value: 0 },
      uTongue: { value: 0 },
      uFill: { value: 0 },
      uTransport: { value: 0 }
    },
    // 表の面だけで、視線の通る区間を 1 回だけ積分する
    side: FrontSide,
    depthTest: false,
    depthWrite: false,
    // 足し合わせは、ほかの厚みの層と同じ
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor
  })
  const mesh = new Mesh(new SphereGeometry(1, 24, 16), material)
  mesh.frustumCulled = false
  mesh.matrixAutoUpdate = false
  return { mesh, material }
}

export interface SinusCloud extends RefluxCloud {
  /** basis は単位球を洞の楕円体に移す行列(中心の移動まで含む)。density は溜まった量 1 のときの濃さ */
  update(basis: Matrix4, state: InjectionState, density: number, seconds: number): void
}

/** 洞(カスプ)の雲。seed で左右の模様を変える */
export function createSinusCloud(seed = 0): SinusCloud {
  const { mesh, material } = createCloudMesh(0, seed)
  ;(material.uniforms.uMeshToCloud!.value as Matrix4).copy(_SINUS_MESH)
  return {
    mesh,
    update(basis, state, density, seconds) {
      mesh.matrix.copy(basis).multiply(_SINUS_MESH)
      mesh.matrixWorldNeedsUpdate = true
      const uniforms = material.uniforms
      ;(uniforms.uInverse!.value as Matrix4).copy(mesh.matrix).invert()
      const values = sinusUniforms(state, density)
      uniforms.uTime!.value = seconds
      uniforms.uLift!.value = values.lift
      uniforms.uTear!.value = values.tear
      uniforms.uFill!.value = values.fill
      uniforms.uResident!.value = values.resident
      uniforms.uTongue!.value = values.tongue
      uniforms.uChannel!.value = [1, 0, 0, 0]
    },
    dispose() {
      mesh.geometry.dispose()
      material.dispose()
    }
  }
}

export interface PlumeCloud extends RefluxCloud {
  /** basis は単位球を筋の楕円体に移す行列。density は濃さ 1 のときの濃さ */
  update(basis: Matrix4, state: InjectionState, density: number, seconds: number): void
}

/** 上行大動脈へ流れる筋。halfLengthMm は筋の楕円体の縦の半径(むらの流れる速さを座標に直すのに使う) */
export function createPlumeCloud(halfLengthMm: number, seed = 0): PlumeCloud {
  const { mesh, material } = createCloudMesh(1, seed + 0.5)
  return {
    mesh,
    update(basis, state, density, seconds) {
      mesh.matrix.copy(basis)
      mesh.matrixWorldNeedsUpdate = true
      const uniforms = material.uniforms
      ;(uniforms.uInverse!.value as Matrix4).copy(mesh.matrix).invert()
      uniforms.uTime!.value = seconds
      uniforms.uTransport!.value = (state.transportMs * _PLUME_SPEED_MM_MS) / halfLengthMm
      uniforms.uChannel!.value = [state.plume * density * _PLUME_NORMALIZE, 0, 0, 0]
    },
    dispose() {
      mesh.geometry.dispose()
      material.dispose()
    }
  }
}
