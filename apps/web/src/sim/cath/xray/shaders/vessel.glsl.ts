/**
 * 血管・カテーテルの 1 区間(円錐台)を X 線が通る長さを、式で求めて足すシェーダー。
 * 区間ごとに箱を 1 つ描き、箱の表の面の画素ごとに、線源からの直線と円錐台の交わる区間を求める。
 * 隣の区間との継ぎ目は、2 つの区間の向きを半分に割る平面で切る(重ならず、すき間もできない)。
 * 値は 0〜10 mm ほどなので、半精度の描画先に足し合わせても精度が足りる
 */
export const VESSEL_VERTEX = /* glsl */ `
in vec4 iA;      // 始点 xyz と半径
in vec4 iB;      // 終点 xyz と半径
in vec2 iConc;   // 始点・終点の濃さ(0〜1)
in vec3 iN0;     // 始点の継ぎ目の平面の法線(流れの向き)
in vec3 iN1;     // 終点の継ぎ目の平面の法線

out vec3 vWorld;
flat out vec4 vA;
flat out vec4 vB;
flat out vec2 vConc;
flat out vec3 vN0;
flat out vec3 vN1;

void main() {
  vec3 axis = iB.xyz - iA.xyz;
  float len = max(length(axis), 1e-4);
  vec3 u = axis / len;
  vec3 helper = abs(u.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 v = normalize(cross(u, helper));
  vec3 w = cross(u, v);
  // 継ぎ目の平面が傾く分だけ、箱を軸の向きに半径ぶん延ばす
  float radius = max(iA.w, iB.w) * 1.05 + 0.02;
  vec3 mid = (iA.xyz + iB.xyz) * 0.5;
  vec3 world = mid
    + u * (position.x * (len + 2.0 * radius))
    + v * (position.y * 2.0 * radius)
    + w * (position.z * 2.0 * radius);
  vWorld = world;
  vA = iA;
  vB = iB;
  vConc = iConc;
  vN0 = iN0;
  vN1 = iN1;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`

export const VESSEL_FRAGMENT = /* glsl */ `
precision highp float;
out vec4 fragColor;

uniform vec4 uChannel;

in vec3 vWorld;
flat in vec4 vA;
flat in vec4 vB;
flat in vec2 vConc;
flat in vec3 vN0;
flat in vec3 vN1;

void main() {
  // 起点は箱の面の上の点にとる(線源は 780 mm 先なので、線源を起点にすると桁落ちする)
  vec3 dir = normalize(vWorld - cameraPosition);
  vec3 axis = vB.xyz - vA.xyz;
  float len = max(length(axis), 1e-4);
  vec3 u = axis / len;
  float slope = (vB.w - vA.w) / len;

  vec3 w0 = vWorld - vA.xyz;
  float du = dot(dir, u);
  float wu = dot(w0, u);
  float rr = vA.w + slope * wu;
  float a = 1.0 - du * du - slope * slope * du * du;
  float b = dot(w0, dir) - wu * du - slope * du * rr;
  float c = dot(w0, w0) - wu * wu - rr * rr;
  float disc = b * b - a * c;
  if (disc <= 0.0 || abs(a) < 1e-6) discard;
  float root = sqrt(disc);
  float t0 = (-b - root) / a;
  float t1 = (-b + root) / a;

  // 始点の平面より先・終点の平面より手前だけを残す
  float d0 = dot(dir, vN0);
  float e0 = dot(w0, vN0);
  if (abs(d0) > 1e-6) {
    float tp = -e0 / d0;
    if (d0 > 0.0) t0 = max(t0, tp); else t1 = min(t1, tp);
  } else if (e0 < 0.0) discard;

  float d1 = dot(dir, vN1);
  float e1 = dot(vWorld - vB.xyz, vN1);
  if (abs(d1) > 1e-6) {
    float tp = -e1 / d1;
    if (d1 > 0.0) t1 = min(t1, tp); else t0 = max(t0, tp);
  } else if (e1 > 0.0) discard;

  float chord = t1 - t0;
  if (chord <= 0.0) discard;
  float along = clamp((wu + du * (t0 + t1) * 0.5) / len, 0.0, 1.0);
  float conc = mix(vConc.x, vConc.y, along);
  #ifdef BLUSH
    // 灌流域の中心から縁へ 1 - (距離/半径)² で薄める。区間内の距離の二乗を光線に沿って平均。
    vec3 mid = w0 + dir * (0.5 * (t0 + t1));
    vec3 radial = mid - u * dot(mid, u);
    float meanR2 = dot(radial, radial) + chord * chord * (1.0 - du * du) / 12.0;
    float radius = mix(vA.w, vB.w, along);
    conc *= clamp(1.0 - meanR2 / max(radius * radius, 1e-6), 0.0, 1.0);
  #endif
  fragColor = uChannel * (chord * conc);
}
`
