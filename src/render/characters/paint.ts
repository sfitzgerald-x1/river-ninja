import * as T from 'three';

// A seeded dry brush: broken parallel bristles over a mottled wash. Generated once for
// the entire cast, including the scarves. Coordinates follow each piece's sweep.
export function brushTexture() {
  let seed = 5021;
  const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const n = 256,
    data = new Uint8Array(n * n);
  for (let x = 0; x < n; x++) {
    const hair = noise() ** 3;
    let broken = noise();
    for (let y = 0; y < n; y++) {
      if (noise() < 0.07) broken = noise();
      data[x + n * y] = Math.min(
        255,
        22 + 90 * noise() + 135 * hair * broken + 50 * broken + 28 * Math.sin(x * 0.27 + y * 0.055),
      );
    }
  }
  const map = new T.DataTexture(data, n, n, T.RedFormat);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipMapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export function washes(map: T.Texture) {
  return {
    ...T.UniformsUtils.clone(T.UniformsLib.fog),
    brush: { value: map },
    flash: { value: 0 },
    fade: { value: 1 },
    charge: { value: 0 },
  };
}
export type Washes = ReturnType<typeof washes>;

// Paint in display values; convert to linear for the shared compositor. Ordered
// coverage keeps hidden characters translucent without exposing the inside hull.
export const common = `
  #include <fog_pars_fragment>
  uniform sampler2D brush;
  uniform float flash,fade,charge;
  varying vec2 st;
  void finishInk(vec3 pigment){
    if (fade<1.0 && fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))))>fade) discard;
    gl_FragColor=sRGBTransferEOTF(vec4(mix(clamp(pigment,0.,1.),vec3(1.,.95,.83),flash),1.));
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// Each vertex belongs rigidly to one group in the joint hierarchy. This batches
// hundreds of separate lacquer plates, stitches and cloth strokes into two draws.
export function paint(u: Washes, joints: T.Matrix4[], hull: boolean) {
  return new T.ShaderMaterial({
    uniforms: { ...u, bones: { value: joints } },
    side: hull ? T.BackSide : T.FrontSide,
    defines: hull ? { HULL: 1 } : {},
    fog: true,
    vertexShader: `
      #include <fog_pars_vertex>
      uniform mat4 bones[${joints.length}];
      uniform float charge;
      attribute vec3 swatch;
      varying vec3 dye,n;
      varying vec2 st;
      void main(){
        mat4 joint=bones[int(swatch.x)];
        vec3 p=(joint*vec4(position,1.)).xyz;
        vec3 norm=normalize(transpose(inverse(mat3(joint)))*normal);
        #ifdef HULL
          float glow=(swatch.y==5. || swatch.y==6.)?charge:0.;
          p+=norm*(swatch.z+glow*.033)*(.95+.2*sin(position.y*137.+position.x*91.)+.14*sin(position.z*201.));
        #endif
        n=mat3(modelMatrix)*norm;
        dye=swatch; st=uv;
        vec4 mvPosition=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:
      common +
      `
      varying vec3 dye,n;
      void main(){
        #ifdef HULL
          if(dye.z<=0.) discard;
          float glow=(abs(dye.y-5.5)<.6)?charge:0.;
          finishInk(mix(vec3(.035,.023,.026),vec3(1.,.55,.08),glow));
        #else
          float k=floor(dye.y+.5);
          vec3 N=normalize(n);
          float grain=texture2D(brush,st+vec2(.055*sin(st.y*6.+st.x*2.),0.)).r-.39;
          grain+=.61*(texture2D(brush,st*vec2(2.3,1.7)).r-.39);
          grain+=.5*(texture2D(brush,vec2(st.y*2.8,st.x*2.1)).r-.39);
          float l=dot(N,normalize(vec3(-.56,.79,.48)))+.38*grain;
          float v=.13+.28*step(-.28,l)+.32*step(.27,l)+.27*step(.78,l);
          float rim=smoothstep(.72,.96, dot(N,normalize(vec3(.45,.66,-.61))));
          vec3 ink=mix(vec3(.016,.012,.021),vec3(.227,.215,.219),v*v)+.39*grain*v+.178*rim;
          vec3 col=ink;
          if(k==1.) col=mix(vec3(.27,.004,.005),vec3(1.,.108,.074),v)+grain*vec3(.47,.14,.095)+rim*.15;
          if(k==2. || k==6.) {
            float glint=pow(abs(dot(N,normalize(vec3(-.38,.54,.79)))),18.)+.5*rim;
            col=mix(vec3(.22,.10,.01),vec3(1.,.69,.085),v)+vec3(.49,.52,.34)*(glint+grain);
            col+=vec3(.12,.13,.12)*step(.76,l);
          }
          if(k==3.) col=vec3(.027,.017,.024)+grain*.03;
          if(k==4.) col=vec3(1.,.99,.916);
          if(k==5.) col=vec3(.18,.19,.22)+v*vec3(.74,.72,.66)+grain*.22;
          if(k==5. || k==6.) col=mix(col,vec3(1.,.94,.61),charge);
          if(k==7.) col=vec3(.23,.0,.0)+vec3(.74,.04,.0)*exp(-abs(st.y-.48)*9.);
          if(k==8.) col=ink*.54;
          finishInk(col);
        #endif
      }`,
  });
}
