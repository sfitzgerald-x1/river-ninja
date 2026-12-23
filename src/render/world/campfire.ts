import * as T from 'three';
import type { Decor } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { windAt } from '../vfx/wind';

/** Find the signal fire and its tree together. The second great cherry on
 * the island has no fire, and ordinary camps don't get a blossom drift. */
export function sakuraCamp(decor: readonly Decor[]) {
  for (const tree of decor) {
    if (tree.kind !== 'blossom' || tree.scale < 1.65) continue;
    const fire=decor.find(d=>d.kind==='campfire' && d.tag!=='brazier' &&
      (tree.pos.x-d.pos.x)**2+(tree.pos.z-d.pos.z)**2<16**2);
    if (fire) return { tree, fire };
  }
}

// One indexed strip batch for the whole valley. The brush tip follows a
// rising centreline in world space; only the width faces the viewer.
export function campfires(decor: Decor[], field: T.Texture, camp = sakuraCamp(decor), atToll?: (d:Decor)=>boolean) {
  const sites = decor.filter(d => d.kind === 'campfire');
  if (!sites.length) return;
  // The great sakura marks the clearing. Only its signal fire sends a
  // column above the grove; smaller hearths and braziers stay local.
  const heights=sites.map(site=>site.tag==='brazier' ? 4.2 : site===camp?.fire ? 33 : atToll?.(site) ? 14.5 : 10.7);
  const points: number[] = [], strokes: number[] = [], index: number[] = [];
  // Wash and bristles first, then the outer flame and the hotter core.
  for (let k = -8; k < 15; k++) {
    const steps = k < 0 ? 88 : 16;
    for (let i=0; i<=steps; i++) {
      const j = points.length/3;
      for (const side of [-1,1]) {
        points.push(0,0,0); strokes.push(side,i/steps,k);
      }
      if (i) index.push(j-2,j-1,j, j-1,j+1,j);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(points,3));
  geometry.setAttribute('stroke', new T.Float32BufferAttribute(strokes,3));
  geometry.setIndex(index);
  const air = windAt(0);
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false, side:T.DoubleSide, forceSinglePass:true,
    uniforms:{time:{value:0}, field:{value:field}, wind:{value:new T.Vector2(air.x,air.z)}},
    vertexShader:`
      uniform float time;
      uniform vec2 wind;
      // Smooth, uneven knots travel up the brush, never swinging the whole plume.
      float knot(float n){
        float h=fract(n*.1031);
        h*=h+33.33;
        return 2.*fract(h*(h+h))-1.;
      }
      float roll(float u){
        float n=floor(u);
        return mix(knot(n),knot(n+1.),smoothstep(0.,1.,fract(u)));
      }
      attribute vec3 stroke;
      varying vec3 brush;
      varying float fade;
      void main(){
        vec3 root=instanceMatrix[3].xyz;
        float t=stroke.y, x=stroke.x, k=stroke.z, s=instanceMatrix[0].x;
        float a=instanceMatrix[1].x, clock=time+a;
        float d=distance(root,cameraPosition);
        vec3 p;
        brush=stroke;
        vec3 right=vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x);
        if(k<0.){
          float rise=instanceMatrix[1].y*t, beacon=step(15.,instanceMatrix[1].y);
          float trail=(5.+3.*beacon)*t-.75*clock;
          float curl=roll(trail)+.33*roll(2.3*trail+19.);
          float strand=.79*roll(trail+17.*k)+.34*roll(1.75*trail-8.*k);
          float w=(.21+(1.06+1.49*beacon)*t)*(1.-smoothstep(.68,1.,t));
          // Fire lifts it almost straight at the root. Only the shared wind sets the lean.
          p=vec3(0.,.69+rise,0.);
          p.xz=wind*rise*(.16+.61*t);
          p.xz+=normalize(vec2(-wind.y,wind.x))*(.05*rise*curl);
          float width=k< -7.5?1.36:(k< -5.5?.64:.13+.06*knot(k));
          if(beacon>0.) {
            w*=1.27+.29*curl;
            width*=k< -5.5 ? 1.13 : .74;
          } else if(instanceMatrix[1].y>14.) w*=1.+.67*t;
          p+=right*(w*(x*width+(k< -7.5?0.:strand)));
          // Hold the broad wash and dark key line at the far overlook;
          // ordinary cooking fires and braziers still fade locally.
          fade=(1.-smoothstep(65.+85.*beacon,142.+48.*beacon,d))*smoothstep(.0,.08-.05*beacon,t)
            *(1.-smoothstep(.32+.28*beacon,1.,t))*(1.+beacon*mix(-.44,.73,smoothstep(19.,68.,d)));
          if(instanceMatrix[1].y>14. && beacon==0.) fade*=mix(.59,1.64,smoothstep(16.,41.,d));
        }else{
          float phase=clock*(5.1+1.8*sin(4.*k))+k*2.39;
          float core=step(9.5,k);
          float height=(.9+.28*cos(1.61*k)+.15*sin(phase))*(1.-.43*core);
          float reach=.29-.16*core;
          p=vec3(cos(2.4*k),0.,sin(2.4*k))*reach*(1.-.69*t);
          p.y=.14+height*t;
          p.x+=t*t*.21;
          float width=(.14+.08*sin(k*2.91))*(1.-t*t)*(.66+.31*sin(3.9*t));
          p+=right*(x*width+.235*t*sin(phase-5.*t));
          if(instanceMatrix[2].z<0.) fade=0.;
          else if(instanceMatrix[1].y>15.) {
            // Keep the signal hearth legible under its plume from the
            // overlook. Broaden the same depth-tested strokes at distance;
            // ordinary cooking fires and the nearby light stay local.
            float farWash=smoothstep(68.,148.,d);
            p*=mix(vec3(1.13,1.23,1.13),vec3(2.8,2.25,2.8),farWash);
            // Two outer strokes soften to a translucent ember wash,
            // still behind intervening bamboo, never a screen-space flare.
            if(k<1.5) {
              p+=right*x*farWash*(1.75+.18*sin(clock*6.))*(1.-t*t);
              p.y+=farWash*t*1.5;
            }
            fade=(1.-smoothstep(173.,190.,d))*(1.-(k<1.5?.73:.24)*farWash);
          } else fade=1.-smoothstep(64.,105.,d);
        }
        gl_Position=projectionMatrix*viewMatrix*vec4(root+p*s,1.);
      }`,
    fragmentShader:`
      uniform sampler2D field;
      uniform float time;
      varying vec3 brush;
      varying float fade;
      void main(){
        float x=brush.x,t=brush.y,k=brush.z;
        vec3 tooth=texture2D(field,vec2(.34*x+k*.72,t*(k<0.?2.6:.41)-time*.26)).rgb;
        float edge=1.-smoothstep(.38,1.,abs(x)+.43*(.51-tooth.g));
        if(k<0.){
          float dry=smoothstep(.12,.64,tooth.r*.61+tooth.g*.56-.29*t);
          float wet=k< -7.5?.55:(k< -5.5?.51:.94);
          vec3 tone=k< -7.5||k== -4.?vec3(.76,.72,.67):vec3(.012,.016,.028);
          gl_FragColor=vec4(tone,min(.95,fade*edge*dry*wet));
        }else{
          float heat=clamp(1.-t+.3*step(9.5,k)+.19*tooth.g-.28*abs(x),0.,1.);
          vec3 ink=mix(vec3(.57,.024,.008),vec3(1.,.26,.021),smoothstep(.12,.58,heat));
          ink=mix(ink,vec3(1.,.82,.32),smoothstep(.6,1.,heat));
          gl_FragColor=vec4(ink,fade*edge*(.62+.48*tooth.g));
        }
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.InstancedMesh(geometry,material,Math.min(sites.length,16));
  mesh.frustumCulled=false; mesh.name='hearth-ink'; mesh.renderOrder=3;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const matrix = new T.Matrix4(), eye = new T.Vector3(Infinity,0,0);
  const distance = new Float64Array(mesh.instanceMatrix.count);
  // One unshadowed light for nearby characters. Don't vary the number of
  // lights (and therefore the shader program) as the camera approaches.
  const lamp = new T.PointLight('#ff8b37',0,5);
  lamp.name='hearth-light';
  let nearest = sites.find(d=>d.tag!=='kitchen');
  return { mesh, lamp, update(camera: Vec3,time: number) {
    material.uniforms.time.value=time;
    windAt(time,air);
    material.uniforms.wind.value.set(air.x,air.z);
    if (eye.distanceToSquared(camera)>1) {
      eye.copy(camera);
      let count=0, best=Infinity;
      for(let i=0;i<sites.length;i++) {
        const site=sites[i], d=eye.distanceToSquared(site.pos);
        if (d<best && site.tag!=='kitchen') { best=d; nearest=site; }
        const range=heights[i]>15 ? 193 : 145;
        if (d>range*range) continue;
        let slot=count;
        if (count===distance.length) {
          slot=0;
          for(let j=1;j<count;j++) if(distance[j]>distance[slot]) slot=j;
          if(d>=distance[slot]) continue;
        } else count++;
        distance[slot]=d;
        matrix.makeScale(site.scale,1,1).setPosition(site.pos.x,site.pos.y,site.pos.z);
        // Steam from abandoned kitchens shares the strip, not the fire or light.
        if(site.tag==='kitchen') matrix.elements[10]=-site.scale;
        matrix.elements[4]=(site.seed%373)*.017;
        matrix.elements[5]=heights[i];
        mesh.setMatrixAt(slot,matrix);
      }
      mesh.count=count; mesh.visible=count>0;
      if(count) mesh.instanceMatrix.needsUpdate=true;
      if(!nearest) return;
      lamp.position.copy(nearest.pos); lamp.position.y+=(nearest===camp?.fire ? 1.17 : .73)*nearest.scale;
      lamp.distance=5*nearest.scale;
    }
    if(!nearest) return;
    const pulse=1.4*Math.sin(9*time)+.9*Math.sin(13*time);
    lamp.intensity=(nearest===camp?.fire ? 15+1.3*pulse : 8+pulse)*nearest.scale**2;
  }};
}
