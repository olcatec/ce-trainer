import {
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  DynamicDrawUsage
} from 'three'
import { BEAD_LIMIT, beadAt, Droplets } from '@/sim/cleaning/droplets'
import { panelNormal, panelPoint } from '@/sim/cleaning/faces'

const _vertex = `
attribute vec3 center3d;
attribute vec3 outward;
attribute vec3 bead;
varying vec2 point;
varying vec2 state;
void main(){
  vec4 center=modelViewMatrix*vec4(center3d,1.);
  vec3 n=normalize(normalMatrix*outward);
  point=position.xy;
  state=vec2(bead.y*smoothstep(.06,.42,n.z),bead.z);
  center.xy+=point*bead.x;
  gl_Position=projectionMatrix*center;
}`

// 白い泡の薄膜と、水滴の下端の集光を別々に描く。
const _fragment = `
varying vec2 point;
varying vec2 state;
void main(){
  float d=length(point);
  if(d>1. || state.x<=0.)discard;
  float aa=max(fwidth(d),.025);
  float rim=smoothstep(.56,.9,d);
  float edge=1.-smoothstep(1.-aa,1.,d);
  float light=1.-smoothstep(.09,.30,length(point-vec2(-.3,.42)));
  float crescent=smoothstep(.12,.83,-point.y)*smoothstep(.48,.81,d);
  vec3 drop=mix(vec3(.028,.32,.55),vec3(.28,.96,1.),crescent);
  vec3 bubble=mix(vec3(.19,.77,.9),vec3(.96,1.,1.),rim);
  vec3 tint=mix(drop,bubble,state.y)+vec3(light+.37*crescent);
  float alpha=.21+.45*rim+.14*state.y+.62*light+.21*crescent;
  gl_FragColor=vec4(tint,edge*min(1.,alpha)*state.x);
  #include <colorspace_fragment>
}`

/** 機器と同じ座標系で水滴を追跡する。全ての粒を1回で描画し、機器の裏側は隠す。 */
export function makeFoam() {
  const drops = new Droplets()
  const geometry = new InstancedBufferGeometry()
  const quad = new PlaneGeometry(2, 2)
  geometry.setIndex(quad.index)
  geometry.setAttribute('position', quad.getAttribute('position'))
  const attribute = (name: string) => {
    const a = new InstancedBufferAttribute(new Float32Array(BEAD_LIMIT * 3), 3).setUsage(
      DynamicDrawUsage
    )
    geometry.setAttribute(name, a)
    return a
  }
  const center = attribute('center3d'),
    normal = attribute('outward'),
    bead = attribute('bead')
  const material = new ShaderMaterial({
    vertexShader: _vertex,
    fragmentShader: _fragment,
    transparent: true,
    depthWrite: false,
    toneMapped: false
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.visible = false
  function step(now: number) {
    let n = 0
    for (const b of drops.beads) {
      const point = beadAt(b, now)
      if (!point) continue
      const { x, y, radius, alpha } = point
      const lift = (b.panel.depth ?? b.panel.height * 0.055) + 0.16 * radius
      center.setXYZ(n, ...panelPoint(b.panel, x, y, lift))
      normal.setXYZ(n, ...panelNormal(b.panel, y, x))
      bead.setXYZ(n, radius, alpha, Number(b.foam))
      n++
    }
    geometry.instanceCount = n
    mesh.visible = n > 0
    if (n) center.needsUpdate = normal.needsUpdate = bead.needsUpdate = true
    return mesh.visible
  }
  function reset() {
    drops.reset()
    mesh.visible = false
  }
  return {
    mesh,
    drops,
    step,
    reset,
    dispose() {
      geometry.dispose()
      material.dispose()
    }
  }
}
