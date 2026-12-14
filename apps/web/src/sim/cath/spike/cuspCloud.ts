/**
 * カスプ(バルサルバ洞)に逆流した造影剤の雲。洞の楕円体の中を、X 線の向きに沿って積分して厚みにする。
 * 一様な塊ではなく、洞の中の渦(入口部の外向きと大動脈の軸を含む面で回る)に乗って、
 * もやもやした濃淡が回りながら形を変えていく:
 * - 濃淡: 3 次元のノイズ(3 段)。時刻とともにゆっくり形を変える
 * - 渦: ノイズを引く位置を、洞の「周り」の軸の周りに回す。中心ほど角度を足して、渦の腕にする
 * - 縁: 楕円体の縁へ向けて薄くする(塊の輪郭を出さない)
 * 楕円体の中の造影剤の総量が、前の一様な塊とおおよそ同じになるように、濃さを合わせてある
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
import { CHANNEL } from '../xray/params'

/** 雲は洞の楕円体のこの倍の大きさまで、薄くにじみ出る */
const _SPILL = 1.3
/** 1 本の視線あたりの積分の段数 */
const _STEPS = 28
/** 渦の回る速さ(回転/秒)。洞の渦は収縮期に速いが、透視の雲の見え方に合わせて遅めにしてある */
const _SWIRL_TURNS_PER_S = 0.45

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
uniform mat4 uInverse;
uniform float uTime;
uniform float uSwirl;
uniform float uSeed;
uniform float uSpill;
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

// 雲の中の位置 m(雲のメッシュの単位球の座標)の濃さ。洞の楕円体は、その 1 / uSpill の大きさ。
// 座標の向きは x: 外向き・y: 周り・z: 大動脈の軸
float density(vec3 m) {
  vec3 p = m * uSpill;
  float r = length(p);
  // 縁: 洞の中はほぼ一様に濃く、洞の外へ少しにじみ出て消える
  float edge = 1.0 - smoothstep(0.45, uSpill, r);
  if (edge <= 0.0) return 0.0;
  // 渦: x と z の面で回す。中心ほど角度を足して、渦の腕にする
  float rxz = length(p.xz);
  float angle = uSwirl + 3.2 * (1.0 - min(rxz, 1.0));
  float c = cos(angle);
  float s = sin(angle);
  vec3 q = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
  // 筋を引き伸ばすように、位置をノイズでずらす。濃淡はゆっくり湧き上がるように形を変える
  vec3 drift = vec3(0.0, uTime * 0.2, uTime * 0.15);
  q += 0.45 * (vec3(noise(q * 1.3 + drift), noise(q * 1.3 + drift + 5.2), noise(q * 1.3 + drift + 9.7)) - 0.5);
  float n = fbm(q * 1.7 + drift);
  float wisp = smoothstep(0.38, 0.72, n);
  return edge * (0.12 + 0.88 * wisp);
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
    sum += density(origin + dir * (near + (float(i) + 0.5) * step));
  }
  gl_FragColor = uChannel * (sum * step);
}
`

/**
 * 一様な塊と比べた濃さの合わせ。density を雲の全体で積分すると、洞の楕円体の容積(一様に 1)の約 0.34 倍
 * (縁の薄まり 0.76 × ノイズの平均 0.44。ノイズは数値で見積もった)なので、その逆数を掛けて総量をそろえる
 */
const _NORMALIZE = 1 / 0.34
const _SCALE = new Vector3(_SPILL, _SPILL, _SPILL)

export interface CuspCloud {
  mesh: Mesh
  /** basis は単位球を洞の楕円体に移す行列(中心の移動まで含む)。amount は濃さ(溜まった量 × 密度) */
  update(basis: Matrix4, amount: number, seconds: number): void
  dispose(): void
}

/** seed で、左右の洞の雲の模様を変える */
export function createCuspCloud(seed = 0): CuspCloud {
  const material = new ShaderMaterial({
    vertexShader: _VERTEX,
    fragmentShader: _FRAGMENT,
    uniforms: {
      uChannel: { value: [0, 0, 0, 0] },
      uInverse: { value: new Matrix4() },
      uTime: { value: 0 },
      uSwirl: { value: 0 },
      uSeed: { value: seed },
      uSpill: { value: _SPILL }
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
  const iodine = CHANNEL.iodine
  return {
    mesh,
    update(basis, amount, seconds) {
      mesh.matrix.copy(basis).scale(_SCALE)
      mesh.matrixWorldNeedsUpdate = true
      const uniforms = material.uniforms
      ;(uniforms.uInverse!.value as Matrix4).copy(mesh.matrix).invert()
      uniforms.uTime!.value = seconds
      uniforms.uSwirl!.value = seconds * _SWIRL_TURNS_PER_S * Math.PI * 2
      const k = amount * _NORMALIZE
      uniforms.uChannel!.value = iodine.map(value => value * k)
    },
    dispose() {
      mesh.geometry.dispose()
      material.dispose()
    }
  }
}
