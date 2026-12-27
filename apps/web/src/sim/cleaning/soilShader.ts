// 濃い跡の輪郭を判定マスクと共有する。ノイズや反射は表示だけに使う。
export const SOIL_SHADER = `
float grain(vec2 p) {
  vec3 n = fract(p.xyx * vec3(.1031,.11369,.13787));
  n += dot(n,n.yzx + 19.19);
  return fract((n.x+n.y)*n.z);
}
float fog(vec2 p) {
  vec2 i=floor(p), f=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(grain(i),grain(i+vec2(1,0)),f.x),
             mix(grain(i+vec2(0,1)),grain(i+vec2(1,1)),f.x),f.y);
}
vec3 dustColor(vec3 base,vec2 q,vec3 mask,float seed,float lightOn,float kind) {
  vec2 p=q+vec2(17.1,4.5)*seed;
  float noise=fog(p*12.)*.38+fog(p*3.)*.62;
  float speckle=grain(floor(p*258.));
  float center=mask.b;
  float edge=smoothstep(.015,.19,center);
  float rim=edge*(1.-smoothstep(.17,.39,center));
  vec3 haze=mix(vec3(.57,.55,.50),vec3(.91,.88,.79),noise);
  vec3 dirt=mix(base,haze,.18+noise*.36+.075*speckle);
  vec3 stain;
  if(kind<.5){
    float ridge=cos(65.*sqrt(max(0.,1.-center))+noise*2.);
    stain=mix(dirt,vec3(1.,.86,.62),.33+.38*smoothstep(-.4,.5,ridge));
  }else if(kind<1.5){
    float streak=fog(vec2(p.x*4.,(p.y-.32*p.x)*90.));
    stain=mix(dirt,vec3(.72,.51,.21),.3+.49*streak)+.17*rim;
  }else if(kind<2.5){
    stain=mix(dirt,vec3(.12,.52,.69),.23+.22*center);
    stain=mix(stain,vec3(.82,.98,1.),rim*.89)+.16*smoothstep(.81,.97,center);
  }else if(kind<3.5){
    float crust=step(.56,speckle)*.24+noise*.46;
    stain=mix(vec3(.28,.125,.032),vec3(.94,.73,.42),crust)+rim*.13;
  }else{
    stain=mix(vec3(.12,.012,.022),vec3(.49,.035,.032),noise*.72+center*.26);
    stain+=vec3(.22,.095,.08)*smoothstep(.87,.99,center);
  }
  dirt=mix(dirt,stain,edge);
  float stripe=step(.64,fract((q.x+q.y)*19.))*lightOn;
  dirt+=vec3(.17,.14,.06)*stripe;
  return mix(base,dirt,pow(mask.r,.64));
}
`
