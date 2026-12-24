/** 全画面の段を順に描くための小さな道具(三角形 1 枚・材料を差し替えて描く) */
import {
  BufferAttribute,
  BufferGeometry,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type IUniform,
  type WebGLRenderer
} from 'three'
import { FULLSCREEN_VERTEX } from './shaders/post.glsl'

/** 半精度の描画先(線形の補間つき。WebGL2 では半精度の補間は標準で使える) */
export function createTarget(width: number, height = width): WebGLRenderTarget {
  return new WebGLRenderTarget(width, height, {
    type: HalfFloatType,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
    stencilBuffer: false
  })
}

export function createPassMaterial(
  fragment: string,
  uniforms: Record<string, IUniform>
): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: fragment,
    uniforms,
    depthTest: false,
    depthWrite: false
  })
}

export class PassRunner {
  private readonly _scene = new Scene()
  private readonly _camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly _mesh: Mesh

  constructor() {
    // 画面を覆う三角形 1 枚(四角形 2 枚より、対角の継ぎ目が無い)
    const geometry = new BufferGeometry()
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)
    )
    this._mesh = new Mesh(geometry)
    this._mesh.frustumCulled = false
    this._scene.add(this._mesh)
  }

  /** material で target(null なら画面)へ描く */
  run(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this._mesh.material = material
    renderer.setRenderTarget(target)
    renderer.render(this._scene, this._camera)
  }

  dispose(): void {
    this._mesh.geometry.dispose()
  }
}

/** ぼけの 5 点の重み(中心・1 つ隣・2 つ隣)。sigma は画素の単位 */
export function gaussianWeights(sigma: number): [number, number, number] {
  const g = (x: number) => Math.exp(-(x * x) / (2 * sigma * sigma))
  const sum = g(0) + 2 * g(1) + 2 * g(2)
  return [g(0) / sum, g(1) / sum, g(2) / sum]
}
