import * as T from 'three';
import { Heightfield } from '/src/core/terrain';
export const ink='#211d23', black='#16181e', iron='#424651', ochre='#bd7a35', gold='#f2bb65', straw='#d5a265', russet='#a33024', red='#74221b', jade='#2d554f', spruce='#182d30', umber='#53312a', paper='#f9dfac', wood='#774334', soot='#2c2525';
export const pi=Math.PI, tau=2*pi;
let seed=4; export const r=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
export function circle(c,x,y,rad,fill){c.fillStyle=fill;c.beginPath();c.arc(x,y,rad,0,tau);c.fill()}
export function jag(c,col,pts){c.fillStyle=col;c.beginPath();pts.forEach(p=>c.lineTo(p[0],p[1]));c.closePath();c.fill()}
export function line(c,color,w,pts){c.beginPath();c.lineWidth=w;c.strokeStyle=color;pts.forEach(p=>c.lineTo(...p));c.stroke()}
export function crest(c,x,y,s,col=gold){c.save();c.translate(x,y);c.scale(s,s);c.fillStyle=col;for(let j=0;j<16;j++){c.rotate(tau/16);c.beginPath();c.ellipse(0,.56,.174,.44,0,0,tau);c.fill()}circle(c,0,0,.22,col);c.restore()}
export function tooth(c,w,h,n=38000){for(let j=0;j<n;j++) {c.fillStyle=r()>.45?'#ffffdd14':'#100d1a1c';c.fillRect(r()*w,r()*h,1+r()*4,1+r()*3)}}
export function standard(c,w,h,torn=false,dark=false){
 const g=c.createLinearGradient(0,0,w,0);for(const [t,color] of [[0,'#541616'],[.22,'#a62c1b'],[.36,'#822019'],[.64,'#bd3924'],[.93,'#76221e'],[1,'#541616']])g.addColorStop(t,color);
 c.fillStyle=dark?'#213239':g;c.fillRect(0,0,w,h);
 c.fillStyle='#dda453';for(const u of [.07,.1,.9,.93])c.fillRect(w*u,0,2,h*.93);
 c.fillRect(0,h*.9,w,5);c.fillRect(0,h*.89,w,2);crest(c,w/2,h*.235,w*.32);
 for(let j=-1;j<=1;j++)jag(c,'#e7b765',[[w*.5+j*23,h*.47],[w*.5+j*23-4,h*.57],[w*.5+j*23,h*(j===0?.84:.75)],[w*.5+j*23+4,h*.57]]);
 for(let j=0;j<90;j++){const x=r()*w;c.fillStyle='#1d151a27';c.fillRect(x,r()*h,1+r()*4,h*r()*.72)}
 if(torn){for(let j=0;j<53;j++){const x=r()*w;c.clearRect(x,h*(.5+r()*.48),2+r()*10,h)}}else for(let x=0;x<w;x+=3)c.clearRect(x,h*(.978-r()*.047),3,h);
 tooth(c,w,h,8500);
}
export class Wash {
 pos=[];cols=[];tex=[]; refs=[]; canvas=document.createElement('canvas'); field;
 constructor(level){this.field=new Heightfield(level.terrain);this.canvas.width=this.canvas.height=2048;const c=this.canvas.getContext('2d');c.fillStyle='white';c.fillRect(2000,2000,48,48)}
 swatch(x,y,w,h,fn){const c=this.canvas.getContext('2d');c.save();c.translate(x,y);c.beginPath();c.rect(0,0,w,h);c.clip();fn(c,w,h);c.restore();return [x+1,y+1,w-2,h-2]}
 point(p,c,u=2024,v=2024){this.pos.push(...p);this.cols.push(c.r,c.g,c.b);this.tex.push(u/2048,1-v/2048)}
 add(g,c,x,y,z,w,h,d,rx=0,ry=0,rz=0){const a=g.attributes.position,idx=g.index,base=this.pos.length/3;
 const m=new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz,'YXZ')).scale(new T.Vector3(w,h,d)).setPosition(x,y,z);
 const p=new T.Vector3(),n=new T.Vector3(),co=new T.Color(c);
 for(let i=0;i<a.count;i++){p.fromBufferAttribute(a,i).applyMatrix4(m);n.fromBufferAttribute(g.attributes.normal,i).transformDirection(m);let t=.82+.29*n.y-.12*n.x+.11*n.z;this.point(p.toArray(),co.clone().multiplyScalar(t))}
 for(let i=0;i<(idx?.count??a.count);i++)this.refs.push(base+(idx?idx.getX(i):i));}
 box(...args){this.add(box,...args)}
 cyl(c,x,y,z,r,h,rx=0,ry=0,rz=0){this.add(cyl,c,x,y,z,r,h,r,rx,ry,rz)}
 rod(c,x1,y1,z1,x2,y2,z2,w){let dx=x2-x1,dy=y2-y1,dz=z2-z1;this.cyl(c,(x1+x2)/2,(y1+y2)/2,(z1+z2)/2,w,Math.hypot(dx,dy,dz),Math.atan2(Math.hypot(dx,dz),dy),Math.atan2(dx,dz))}
 quad(uv,tl,tr,br,bl,color='#fff'){const n=this.pos.length/3,c=new T.Color(color);const [x,y,w,h]=uv;this.point(tl,c,x,y);this.point(tr,c,x+w,y);this.point(br,c,x+w,y+h);this.point(bl,c,x,y+h);this.refs.push(n,n+1,n+2,n,n+2,n+3)}
 panel(uv,x,y,z,w,h,angle=0,col='#fff'){const dx=w/2*Math.cos(angle),dz=w/2*Math.sin(angle);this.quad(uv,[x-dx,y+h,z-dz],[x+dx,y+h,z+dz],[x+dx,y,z+dz],[x-dx,y,z-dz],col)}
 floor(uv,x,z,w,d,height=null,step=1){const nx=Math.ceil(w/step),nz=Math.ceil(d/step),n=this.pos.length/3,col=new T.Color('white');
 for(let a=0;a<=nz;a++)for(let b=0;b<=nx;b++){let u=b/nx,v=a/nz,X=x+w*u,Z=z+d*v;this.point([X,height??(this.field.height(X,Z)+.016),Z],col,uv[0]+uv[2]*u,uv[1]+uv[3]*v);if(a*b){const i=n+a*(nx+1)+b;this.refs.push(i,i-1,i-nx-1,i-1,i-nx-2,i-nx-1)}}}
 finish(){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(this.pos,3));g.setAttribute('color',new T.Float32BufferAttribute(this.cols,3));g.setAttribute('uv',new T.Float32BufferAttribute(this.tex,2));g.setIndex(this.refs);
 const map=new T.CanvasTexture(this.canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
 const m=new T.MeshBasicMaterial({map,vertexColors:true,alphaTest:.42,side:T.DoubleSide});const mesh=new T.Mesh(g,m);mesh.name='Study • one opaque batch';return mesh}
}
const box=new T.BoxGeometry(),cyl=new T.CylinderGeometry(1,1,1,14);
