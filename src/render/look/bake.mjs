// node src/render/look/bake.mjs <keeper assets directory>
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { DataUtils, FloatType } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

const src=process.argv[2], out='public/look/';
const write=(name,data)=>writeFileSync(out+name+'.bin',gzipSync(data,{level:9}));
writeFileSync(out+'CREDITS.md',readFileSync(src+'/CREDITS.md','utf8').replace(/^.*castle_brick_07.*\n/m,''));

// Tangent XY, roughness, occlusion. Dielectric substrates, metal by swatch.
const surfaces=['castle_wall_slates','rock_face_03','weathered_brown_planks','grey_roof_tiles_02',
  'snow_02','forrest_ground_01','cobblestone_floor_08','bark_brown_02'];
const maps=Buffer.alloc(surfaces.length*512*512*4);
for(const [layer,name] of surfaces.entries()) {
  const pixels=kind=>sharp(src+'/pbr/'+name+'_'+kind+'_1k.jpg').resize(512).flip().raw().toBuffer();
  const n=await pixels('nor_gl'), arm=await pixels('arm');
  for(let i=0;i<512*512;i++){
    // Separate grayscale tiles prevent chroma subsampling from mixing X and Y.
    const j=(layer*512+(i>>9))*2048+(i&511);
    maps[j]=n[3*i]; maps[j+512]=n[3*i+1]; maps[j+1024]=arm[3*i+1]; maps[j+1536]=arm[3*i];
  }
}
writeFileSync(out+'surfaces.bin',await sharp(maps,{raw:{width:2048,height:4096,channels:1}})
  .webp({quality:81,effort:3}).toBuffer());

// Lat-long PMREM, cosine diffuse and two importance sampled GGX lobes (V=N).
// Normalize exposure and trim solar outliers since the sun has its own light.
const skies=['kloofendal_misty_morning_puresky','overcast_soil_puresky','kloppenheim_06_puresky','snowy_field'];
const env=new Uint16Array(64*32*4*3*4);
const {PI,sin,cos,sqrt}=Math;
for(const [mood,name] of skies.entries()){
  const {data,width,height}=new HDRLoader().setDataType(FloatType).parse(
    new Uint8Array(readFileSync(src+'/hdri/'+name+'_1k.hdr')).buffer);
  let mean=0;
  for(let i=1;i<data.length;i+=4) mean+=data[i]/(width*height);
  for(const [layer,r] of [0,.38,.72].entries()){
    const samples=[];
    for(let i=0;i<512;i++){
      const u=(i+.5)/512, phi=i*2.39996323;
      const z=r?2*(1-u)/(1+(r**4-1)*u)-1:sqrt(1-u);
      if(z>0) samples.push([cos(phi)*sqrt(1-z*z),sin(phi)*sqrt(1-z*z),z,r?z:1]);
    }
    for(let y=0;y<32;y++) for(let x=0;x<64;x++){
      const a=((x+.5)/32-1)*PI,b=(.5-(y+.5)/32)*PI;
      const A=cos(a),B=sin(a),C=cos(b),D=sin(b);
      let w=0;
      const rgb=[0,0,0];
      for(const [s,t,n,k] of samples){
        const h=n*C-t*D;
        const px=Math.floor(width*(.5+Math.atan2(h*B+s*A,h*A-s*B)/(2*PI)))%width;
        const py=Math.min(height-1,Math.floor(height*(.5-Math.asin(n*D+t*C)/PI)));
        for(let c=0;c<3;c++) rgb[c]+=k*Math.min(6,data[4*(px+py*width)+c]/mean);
        w+=k;
      }
      const j=4*(x+64*(y+32*(layer+3*mood)));
      rgb.forEach((v,c)=>env[j+c]=DataUtils.toHalfFloat(v/w));
      env[j+3]=DataUtils.toHalfFloat(1);
    }
  }
}
write('sky',env);

// Square-root linear domain spends more lattice points on dark ink.
// Saturated signals including vermilion get an identity transform.
const lut=Buffer.alloc(4*32**3*4);
for(const [m,tint] of [[1,1,1],[.985,1,1.018],[1.024,1,.976],[.987,1,1.015]].entries()){
  for(let i=0;i<32**3;i++){
    const rgb=[i%32,(i>>5)%32,i>>10].map(x=>x/31);
    const keep=Math.min(1,Math.max(0,(Math.max(...rgb)-Math.min(...rgb)-.12)*5));
    rgb.forEach((x,c)=>{
      const shoulder=x*(1-x)*(.19*(x-.46))-[.009,.016,.031][c]*x**5;
      const graded=x+shoulder+(tint[c]-1)*x*(1-x)*2;
      lut[4*(i+m*32**3)+c]=Math.round(255*(graded*(1-keep)+x*keep));
    });
    lut[4*(i+m*32**3)+3]=255;
  }
}
write('grade',lut);
