import { GRID } from '@/sim/cleaning/faces'
import { SOIL_SHADER } from '@/sim/cleaning/soilShader'
// 汚れは外装上に投影する。色や模様は表示専用で、拭き取り率はRustの格子から求める。
export function wipeShader(slots: number) {
  return `
uniform float wipeGuide;
uniform float wipeStreak;
uniform vec4 wipeFinish;
varying vec3 wipePosition;
uniform mat4 wipeLocal;
uniform vec4 wipeProfile[${slots}];
uniform vec4 wipeZone[${slots}];
uniform vec4 wipeNormal[${slots}];
uniform vec4 wipeTile[${slots}];
uniform sampler2D wipeMask;
uniform float wipeKind[${slots}];

${SOIL_SHADER}
// 視線の移動に合わせて細い反射を動かす。区画の完了時だけ光が1回横切る。
vec3 polished(vec3 base,vec2 uv,float phase,float tilt) {
  float slant=uv.x+uv.y*.31;
  float d=abs(slant-.64+tilt*.56);
  float reflection=.065*(1.-smoothstep(.0,.19,d))+.035*(1.-smoothstep(.0,.04,abs(d-.23)));
  float wave=abs(slant-mix(-.24,1.55,phase));
  float second=abs(slant-.87+tilt*.56);
  float band=.055*(1.-smoothstep(.02,.125,second));
  float gloss=reflection+band+.30*(1.-smoothstep(.0,.21,wave))+.38*(1.-smoothstep(.0,.035,wave));
  return base + vec3(.61,.91,1.)*gloss + vec3(.10,.078,.03)*(1.-smoothstep(.0,.08,abs(wave-.16)));
}
vec3 surfaceColor(vec3 base) {
  vec3 eye=wipeLocal[2].xyz;
  for(int i=0;i<${slots};i++){
    vec4 axis=wipeNormal[i];
    if(axis.w==0.)continue;
    vec4 zone=wipeZone[i];
    vec4 profile=wipeProfile[i];
    float depth;
    float tilt;
    vec2 pos;
    if(profile.w==1. || profile.w==4.) {
      vec2 offset=vec2(wipePosition.y-axis.z,wipePosition.z+zone.y);
      pos=vec2(wipePosition.x-zone.x,-offset.y);
      tilt=eye.x;
      depth=offset.x;
      if(profile.w==1. && profile.x>0.){
        depth=length(offset)-profile.x;
        if(abs(depth)>axis.w)continue;
        pos.y=(profile.y-atan(offset.y,offset.x))*profile.x;
      }
    }else{
      depth=dot(wipePosition.xz,axis.xy)-axis.z;
      vec2 across=vec2(axis.y,-axis.x);
      pos=vec2(dot(wipePosition.xz,across),wipePosition.y)-zone.xy;
      tilt=dot(eye.xz,across);
      if(profile.w<0.){
        vec2 section=vec2(pos.x,depth);
        depth=length(section)-profile.x;
        if(abs(depth)>axis.w)continue;
        pos.x=atan(section.x,section.y)*profile.x;
      }
    }
    if(profile.w<3. && (depth < -axis.w || depth>2.*axis.w))continue;
    vec2 uv=pos/zone.zw + .5;
    if(any(greaterThan(abs(uv-.5),vec2(.5))))continue;
    vec4 tile=wipeTile[i];
    vec2 texel=clamp(uv*tile.xy,vec2(.5),tile.xy-.5);
    vec2 coord=(texel+vec2(0.,float(i)*${GRID}.0))/vec2(${GRID}.0,${GRID * slots}.0);
    vec4 sampleMask=texture2D(wipeMask,coord);
    if(profile.w>=3.){
      float facing=profile.w==4.?eye.y:dot(eye.xz,axis.xy);
      if(facing<.16)continue;
      vec2 cell=(floor(texel)+vec2(.5,float(i)*${GRID}.0+.5))/vec2(${GRID}.0,${GRID * slots}.0);
      float detail=sampleMask.b;
      sampleMask=texture2D(wipeMask,cell);
      sampleMask.b=detail;
      float z=floor(sampleMask.g*255.+.5);
      if(z==0. || abs(depth-(z-128.)*profile.x)>axis.w)continue;
      sampleMask.g=1.;
    }
    vec3 mask=sampleMask.rgb;
    if(mask.g==0.)continue;
    vec3 clean=mix(base,polished(base,uv,profile.z,tilt),mask.g-mask.r);
    vec2 q=pos/max(min(zone.z,zone.w),max(zone.z,zone.w)*.38);
    vec3 color=mask.r==0.?clean:dustColor(clean,q,mask,tile.z,tile.w,wipeKind[i]);
    // 細い拭き残しも内側から縁取る。別の区画や清拭済みのセルに光を移さない。
    if((wipeGuide>0. || tile.w>0.) && mask.r>0.){
      vec2 stepUV=1./vec2(${GRID}.0,${GRID * slots}.0);
      vec2 edgeDist=min(texel,tile.xy-texel);
      float low=min(edgeDist.x,edgeDist.y)<1.5 ? 0. : min(min(texture2D(wipeMask,coord+vec2(stepUV.x,0.)).r,
                        texture2D(wipeMask,coord-vec2(stepUV.x,0.)).r),
                    min(texture2D(wipeMask,coord+vec2(0.,stepUV.y)).r,
                        texture2D(wipeMask,coord-vec2(0.,stepUV.y)).r));
      float rim=1.-smoothstep(.015,.68,low);
      float strength=mix(.35,1.,wipeGuide);
      color=mix(color,vec3(1.,.46,.012),strength*(.46+.46*rim));
      color+=vec3(.68,.48,.08)*rim*strength;
    }
    float life=sampleMask.a;
    if(life>0.){
      // 拭いた直後の筋と、濃い跡が粒に分かれて消える様子を表す。
      float fleck=grain(floor(texel*1.7)+tile.z);
      float crumble=smoothstep(.06,.31,mask.b)*smoothstep(.52,1.02,life*fleck);
      color=mix(color,dustColor(clean,q,vec3(1.,1.,mask.b),tile.z,0.,wipeKind[i]),crumble*.68);
      // 直後は薄い水膜が広がり、繊維に沿った線が乾くと鏡面の反射だけが残る。
      float fiber=grain(vec2(floor(texel.y*1.6),tile.z));
      float film=smoothstep(.06,.68,life)*(.22+.19*fiber);
      color=mix(color,vec3(.25,.75,.94)+.42*color,film);
      float edge=1.-smoothstep(.01,.12,abs(life-.43-.11*fiber));
      color+=vec3(.21,.26,.29)*edge;
      float shine=life*(1.-life)*(.6+.5*fleck);
      color+=vec3(.49,.92,1.)*shine+vec3(1.,.91,.6)*step(.94,fleck)*shine;
    }
    return color;
  }
  return base;
}
vec3 finishColor(vec3 base){
  if(wipeFinish.w<0.)return base;
  vec2 p=(wipePosition.xy-wipeFinish.xy)/wipeFinish.z;
  float d=abs(p.x+.38*p.y-mix(-.54,.72,wipeFinish.w));
  float flash=sin(wipeFinish.w*3.14159);
  float glow=.055+flash*(.21+.17*wipeStreak)+.38*(1.-smoothstep(.0,.42,d));
  float beam=.65*(1.-smoothstep(.0,.085,d))+.5*wipeStreak*(1.-smoothstep(.0,.045,abs(d-.18)));
  vec3 tint=mix(vec3(.32,.91,1.),vec3(1.,.66,.15),smoothstep(.17,.5,wipeStreak));
  float wake=1.-smoothstep(.0,.14,abs(d-.13));
  float twinkle=pow(max(0.,sin(41.*p.x+17.*p.y)),12.)*wake;
  return base+tint*(glow+.22*flash)+vec3(1.,1.,.88)*(beam+.68*twinkle);
}`
}
