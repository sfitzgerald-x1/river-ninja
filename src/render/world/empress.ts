import * as T from 'three';
import { Panels } from './palace';
import { galleryTiles } from './castle';

/** One worn, coiled dragon pursuing the pearl. Draw the cutting pattern once;
 * the floor shader supplies the stone grain, mortar, light and contact wash.
 * No red, emissive strokes, or perfect damage-radius rings on the floor. */
export function dragonSeal() {
  const paper=document.createElement('canvas');
  paper.width=paper.height=1024;
  const c=paper.getContext('2d')!;
  c.translate(512,512);c.scale(2,2);
  const dark='#33404b',silver='#adb3ac',bronze='#b9a278',slate='#616d71';
  c.lineJoin='round';c.lineCap='round';
  const stroke=(d:string,col:string,w:number)=>{c.lineWidth=w;c.strokeStyle=col;c.stroke(new Path2D(d));};
  const fill=(d:string,col=dark)=>{c.fillStyle=col;c.fill(new Path2D(d));};
  const disc=(x:number,y:number,r:number,col:string)=>{c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fillStyle=col;c.fill();};
  // Stepped key border broken by four lotus points.
  disc(0,0,245,dark);disc(0,0,241,bronze);disc(0,0,238,slate);
  disc(0,0,218,dark);disc(0,0,213,silver);disc(0,0,210,'#929c9d');
  c.save();
  for(let i=0;i<48;i++) {
    if(i%12===0) {
      fill('M0 -252 L16 -229 0 -196 -16 -229Z');
      fill('M0 -244 L10 -229 0 -208 -10 -229Z',bronze);
    } else stroke('M-14 -233 H9 V-224 H-5 V-228 H3 M10 -224 H15',bronze,2.8);
    c.rotate(Math.PI/24);
  }
  c.restore();
  // Paired curling clouds sit behind the neck and tail.
  for(const [x,y,s] of [[-93,-100,.85],[91,93,.82],[42,-143,.67],[-33,146,.69]]) {
    c.save();c.translate(x,y);c.scale(s,s);
    stroke('M-77 13 H28 C58 13 50 -20 32 -11 C21 -48 -23 -30 -20 -9 Q-34 -20 -45 -3 H-65 M8 -9 C19 -17 27 4 12 4 H-27',slate,5);
    c.restore();
  }
  // Coil, tapering brush tail, swept fins and overlapping scale strokes.
  fill('M76 -55 C113 -179 -90 -228 -170 -93 C-293 121 103 250 159 66 Q174 33 164 1 Q197 45 161 106 Q184 93 187 70 C162 198 -74 231 -160 113 C-255 -7 -173 -176 -67 -184 Q-29 -199 16 -192 L2 -201 Q74 -202 114 -151 L100 -176 Q157 -144 160 -88 L170 -109 Q193 -50 150 -6 Z');
  const coil='M109 -49 C166 -185 -95 -227 -159 -62 C-210 75 -45 194 79 145 Q161 115 166 45';
  stroke(coil,dark,52); stroke(coil,bronze,40);stroke(coil,dark,34);
  stroke('M126 -51 C167 -169 -55 -190 -124 -77 C-200 53 -27 171 86 121',slate,7);
  for(let i=0;i<24;i++) {
    const a=-.33-i*.198,r=153+7*Math.sin(a*2);
    c.save();c.translate(r*Math.cos(a),r*Math.sin(a));c.rotate(a);
    stroke('M-8 7 Q4 -6 17 4 M-7 -2 Q4 -15 16 -5',bronze,2.5);c.restore();
  }
  fill('M87 152 Q154 144 193 56 L176 71 Q205 36 180 -25 Q184 26 140 58 L149 39 Q128 99 94 104Z');
  stroke('M116 127 Q165 97 172 60',bronze,4);
  // Antlers, streaming mane, angular muzzle, open jaws and whiskers.
  stroke('M56 -49 Q27 -107 -25 -115 L-62 -142 M16 -100 L-46 -99 M93 -57 Q88 -123 52 -143 L42 -161 M78 -109 L77 -146',dark,9);
  fill('M116 -76 Q155 -60 166 -16 L144 -33 Q158 -2 144 36 L130 5 Q130 44 96 65 L104 31 Q88 74 38 79 L55 61 Q20 82 -6 69 Q60 38 40 11 L5 15 L-29 -1 L-49 4 L-72 -20 L-65 -37 L-18 -43 L6 -64 L37 -70 L5 -82 Q67 -99 93 -64 L124 -89 Z');
  fill('M65 -50 Q30 -76 -12 -37 L-43 -29 L-21 -26 L8 -32 Q21 -3 65 -50',bronze);
  fill('M2 -36 Q22 -21 40 -45 Z');disc(19,-37,4,silver);
  fill('M-47 -13 L-33 18 -26 -15 M-14 -7 L-6 10 2 -12 M48 -6 Q98 -31 113 -56 Q111 -16 73 -7 Q106 -6 117 -18 Q97 13 63 19 Q80 21 93 13 Q65 45 44 42Z',silver);
  fill('M-43 45 Q-32 62 25 27 L34 -18 L55 1 L43 41 Q7 86 -40 62 L-69 72 L-51 52 L-74 49Z');
  fill('M-29 57 L-22 30 L-12 48 L2 27 L7 39Z',bronze);
  stroke('M-52 -23 Q-85 -82 -114 -38 C-130 -5 -85 -7 -94 -33 M-37 -21 C-110 -76 -158 53 -92 71 Q-61 83 -75 108',dark,4);
  disc(-58,-26,5,bronze);disc(-75,25,24,dark);disc(-75,25,18,bronze);disc(-81,20,7,silver);
  const t=new T.CanvasTexture(paper);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
  return t;
}

/** A lantern chamber cut into a kick tower: all filigree replaces the
 * panel behind it, including the cap, so the exact full box stays usable. */
export function lanternTower(w:number,h:number,d:number) {
  const m=new Panels(),paper=new Panels(),iron='#1e2534',red='#ae2922',gold='#dea849',light='#ffcf7e';
  const luminous=new Set([gold,light,'#f9a447','#efa449']);
  for(let f=0;f<4;f++) {
    m.face=paper.face=f;
    const W=f%2?d:w,z=(f%2?w:d)/2;
    const strip=(a:number,b:number,y:number,t:number,c:string)=>{
      const face=luminous.has(c)?paper:m;
      face.quad(c,m.point(a,y,z),m.point(b,y,z),m.point(b,t,z),m.point(a,t,z));
    };
    const band=(a:number,b:number,c:string)=>strip(-W/2,W/2,h+a,h+b,c);
    const blocks=Math.round(W/.84);
    for(let j=0;j<3;j++) for(let i=0;i<blocks;i++) {
      const a=W*(i/blocks-.5),b=a+W/blocks,y=(h-2.97)*j/3,t=(h-2.97)*(j+1)/3;
      strip(a,b,y,y+.033,iron);strip(a,a+.028,y+.033,t,iron);strip(a+.028,b,y+.033,t,(i+j)%2?'#59606a':'#636970');
    }
    band(-2.97,-2.75,iron);band(-2.75,-2.67,gold);band(-2.67,-2.46,red);band(-2.46,-2.33,iron);
    const n=f%2?3:2;
    for(let i=0;i<n;i++) {
      const x=W*((i+.5)/n-.5),a=W/(2*n);
      for(const side of [-1,1]) {
        const post=(u:number,v:number,c:string)=>strip(x+(side<0?-v:u),x+(side<0?-u:v),h-2.33,h-.83,c);
        post(a-.15,a,red);post(a-.225,a-.15,iron);post(a-.26,a-.225,gold);
      }
      const b=a-.26;
      for(let j=0;j<5;j++) {
        const u=x-b+j*(2*b+.038)/5,v=u+(2*b+.038)/5-.038;
        if(j)strip(u-.038,u,h-2.33,h-.83,iron);
        for(const [lo,hi,c] of [[-2.33,-2.11,'#f9a447'],[-2.11,-2.05,iron],[-2.05,-1.09,light],[-1.09,-1.03,iron],[-1.03,-.83,'#efa449']] as const) strip(u,v,h+lo,h+hi,c);
      }
    }
    band(-.83,-.72,iron);band(-.72,-.55,red);band(-.55,-.49,gold);
    const tiles=Math.ceil(W/.19);
    for(let i=0;i<tiles;i++) {
      const pt=(u:number,y:number)=>m.point(W*(u-.5),h+y,z);
      const a=i/tiles,b=(i+1)/tiles,bend=(u:number)=>-.2+.14*(u*2-1)**4;
      m.quad(i%2?'#495668':'#34404d',pt(a,-.49),pt(b,-.49),pt(b,bend(b)),pt(a,bend(a)));
      m.quad(iron,pt(a,bend(a)),pt(b,bend(b)),pt(b,0),pt(a,0));
    }
  }
  m.lid(iron,w,d,0,true);
  const plate=(x:number,z:number,u:number,v:number,c:string)=>m.quad(c,[x,h,v],[u,h,v],[u,h,z],[x,h,z]);
  for(const [a,b,c] of [[0,.12,iron],[.12,.17,gold],[.17,.26,'#454855']] as const) {
    const x=w/2-a,z=d/2-a,u=w/2-b,v=d/2-b;
    plate(-x,-z,x,-v,c);plate(-x,v,x,z,c);plate(-x,-v,-u,v,c);plate(u,-v,x,v,c);
  }
  galleryTiles(m,w-.52,d-.52,h);
  return {stone:m.geometry(),screen:paper.geometry()};
}
