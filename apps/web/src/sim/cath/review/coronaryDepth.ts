/** 冠動脈だけの深度を先に描き、交差部と心膜の影に共用する。距離はカメラの前方に沿った mm。 */
import {
  DepthTexture,
  Mesh,
  MeshDepthMaterial,
  Scene,
  Vector2,
  WebGLRenderTarget,
  type MeshStandardMaterial,
  type PerspectiveCamera,
  type WebGLRenderer
} from 'three'
import { VESSEL_GROUPS, type VesselFocus } from '@/sim/cath/review/vesselFocus'
import type { ReviewMeshes } from '@/sim/cath/review/reviewMeshes'

const _common = /* glsl */ `
uniform sampler2D vesselDepth;
uniform vec2 viewportPx;
uniform vec2 clipMm;
uniform vec2 treeMm;
uniform float stepPx;
uniform float heartOpacity;

float depthMm(vec2 offset) {
  vec2 uv = (gl_FragCoord.xy + offset * stepPx) / viewportPx;
  float z = texture2D(vesselDepth, uv).x;
  return clipMm.x * clipMm.y / mix(clipMm.y, clipMm.x, z);
}
`

// 同じ管の曲面のわずかな深度差は影にしない。奥でも枝の色は残す。
const _vessel = /* glsl */ `
  float mm = vViewPosition.z;
  float relativeDepth = (mm - treeMm.x) / treeMm.y;
  float back = smoothstep(-0.55, 0.55, relativeDepth);
  vec4 neighbors = vec4(depthMm(vec2(-1,0)), depthMm(vec2(1,0)),
                        depthMm(vec2(0,-1)), depthMm(vec2(0,1)));
  vec4 shade = smoothstep(vec4(2.0), vec4(7.0), mm - neighbors);
  float shadow = min(0.76, dot(shade, vec4(0.42, 0.23, 0.23, 0.42)));
  float gray = dot(outgoingLight, vec3(0.21, 0.72, 0.07));
  outgoingLight = mix(outgoingLight, gray * vec3(0.68, 0.83, 1.0), 0.38 * back);
  outgoingLight *= mix(1.24, 0.52, back) * (1.0 - shadow);
  float fade = heartOpacity * smoothstep(-0.10, 0.38, relativeDepth);
  if (focusGroup < 0.0) {
    diffuseColor.a *= 1.0 - fade;
  } else if (abs(vGroup - focusGroup) < 0.5) {
    outgoingLight *= 1.38;
    diffuseColor.a *= 1.0 - fade * 0.35;
  } else {
    outgoingLight = mix(outgoingLight, vec3(gray), 0.55) * 0.38;
    diffuseColor.a *= 0.38 * (1.0 - fade);
  }
`

// 心膜は血管を包む。左上からの光に合わせて右下に影を落とす。
const _heart = /* glsl */ `
  float mm = vViewPosition.z;
  float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5);
  float shadow = 0.0;
  for (int i = 1; i <= 4; i++) {
    float d = depthMm(vec2(-0.52, 0.75) * float(i)) - mm;
    shadow += 1.0 - smoothstep(0.10, 0.35, abs(d) / treeMm.y);
  }
  outgoingLight = (outgoingLight + vec3(0.28, 0.16, 0.18) * rim) * (1.0 - 0.18 * shadow);
`

export class CoronaryDepth {
  private readonly _target = new WebGLRenderTarget(1, 1, { depthTexture: new DepthTexture(1, 1) })
  private readonly _scene = new Scene()
  private readonly _proxy = new Mesh(undefined, new MeshDepthMaterial({ colorWrite: false }))
  private readonly _uniforms = {
    vesselDepth: { value: this._target.depthTexture },
    viewportPx: { value: new Vector2() },
    clipMm: { value: new Vector2() },
    treeMm: { value: new Vector2() },
    stepPx: { value: 1 },
    heartOpacity: { value: 0 },
    focusGroup: { value: -1 }
  }

  constructor() {
    this._scene.add(this._proxy)
  }

  setFocus(group: VesselFocus): void {
    this._uniforms.focusGroup.value = group === null ? -1 : VESSEL_GROUPS.indexOf(group)
  }

  attach(parts: ReviewMeshes): void {
    this._shade(parts.vessels.material, _vessel)
    this._shade(parts.heart.material, _heart)
  }

  private _shade(material: MeshStandardMaterial, code: string): void {
    material.customProgramCacheKey = () => code
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this._uniforms)
      if (code === _vessel) {
        shader.vertexShader =
          'attribute float vesselGroup; varying float vGroup;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n vGroup = vesselGroup;'
          )
        shader.fragmentShader =
          'uniform float focusGroup; varying float vGroup;\n' + shader.fragmentShader
      }
      shader.fragmentShader =
        _common +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          code + '\n#include <opaque_fragment>'
        )
    }
  }

  resize(width: number, height: number): void {
    this._uniforms.viewportPx.value.set(width, height)
    const scale = Math.min(1, 1024 / Math.max(width, height))
    this._target.setSize(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale))
    )
    this._uniforms.stepPx.value = Math.max(1, Math.min(width, height) / 320)
  }

  render(renderer: WebGLRenderer, camera: PerspectiveCamera, parts: ReviewMeshes): void {
    const { center, radius } = parts.bounds
    this._uniforms.treeMm.value.set(
      -center.clone().applyMatrix4(camera.matrixWorldInverse).z,
      radius
    )
    this._uniforms.heartOpacity.value = parts.heart.material.opacity
    this._uniforms.clipMm.value.set(camera.near, camera.far)
    this._proxy.geometry = (parts.mainVessels.visible ? parts.mainVessels : parts.vessels).geometry
    const previous = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(this._target)
      // 造影のレンダラーは autoClear が無効。回転前の血管の影を残さない。
      if (!renderer.autoClear || !renderer.autoClearDepth) renderer.clearDepth()
      renderer.render(this._scene, camera)
    } finally {
      renderer.setRenderTarget(previous)
    }
  }

  dispose(): void {
    this._proxy.material.dispose()
    this._target.dispose()
  }
}
