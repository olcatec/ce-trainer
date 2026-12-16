/** 深度をカメラからの距離(m)に戻す。透視投影の near,far と視野角はカメラから渡す。 */
const _depth = /* glsl */ `
  varying vec2 vUv;
  uniform highp sampler2D depthMap;
  uniform vec2 clipPlanes;
  uniform vec2 pixel;
  float viewDistance(vec2 uv) {
    float d=texture2D(depthMap,uv).x;
    return clipPlanes.x*clipPlanes.y/mix(clipPlanes.y,clipPlanes.x,d);
  }
`

export const screenVertex = /* glsl */ `
  varying vec2 vUv;
  void main(){
    vUv=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }
`

/** 手前と奥をまたがない方の隣接点から法線を求め、近くの面が光を遮る割合を積算する。 */
export const occlusionFragment = /* glsl */ `
  ${_depth}
  uniform vec2 tangent;
  uniform vec2 offsetUV;
  vec3 positionAt(vec2 uv){
    vec2 center=(floor(uv/pixel)+.5)*pixel;
    return vec3((2.*center-1.+offsetUV)*tangent,-1.)*viewDistance(center);
  }
  vec3 slope(vec3 p,vec2 d){
    vec3 a=p-positionAt(vUv-d);
    vec3 b=positionAt(vUv+d)-p;
    return abs(a.z)<abs(b.z)?a:b;
  }
  void main(){
    vec3 p=positionAt(vUv);
    vec3 dx=slope(p,vec2(2.*pixel.x,0.));
    vec3 dy=slope(p,vec2(0.,2.*pixel.y));
    vec3 n=normalize(cross(dx,dy));
    float angle=6.2831853*fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00583))));
    vec2 dir=vec2(cos(angle),sin(angle));
    float radius=clamp(-p.z*.075,.059,.205);
    vec2 projected=radius/(-2.*p.z*tangent);
    float sum=0.;
    for(int i=0;i<24;i++){
      float r=(float(i)+.65)/24.;
      vec2 q=vUv+dir*projected*(.023+.977*r*r);
      vec3 delta=positionAt(q)-p;
      float d=length(delta);
      float faced=max(0.,dot(n,delta)/max(.0001,d)-.067);
      sum+=faced*(1.-smoothstep(radius*.28,radius,d))*smoothstep(.0003,.002,d);
      dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
    }
    gl_FragColor=vec4(min(1.,sum/12.),0.,0.,1.);
  }
`

/** 深度差を見て陰だけを拡大する。液晶は輝度変換も陰影処理も通さない。 */
export const compositeFragment = /* glsl */ `
  ${_depth}
  uniform sampler2D lightMap;
  uniform sampler2D room;
  void main(){
    vec4 c=texture2D(room,vUv);
    gl_FragColor=vec4(c.rgb,1.);
    if(c.a>.5) {
      float z=viewDistance(vUv);
      float total=.001;
      float sum=0.;
      for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
        vec2 offset=vec2(float(x),float(y));
        vec2 q=vUv+offset*pixel*2.;
        float dz=abs(z-viewDistance(q));
        float weight=1./(1.+.56*dot(offset,offset)+dz*dz*46000.);
        total+=weight;
        sum+=texture2D(lightMap,q).r*weight;
      }
      float shade=sum/total;
      gl_FragColor.rgb*=exp(-shade*vec3(2.35,2.22,2.06));
      #include <tonemapping_fragment>
    }
    #include <colorspace_fragment>
  }
`
