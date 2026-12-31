import{t as e}from"./math-BzhFhGz_.js";import{Ct as t,E as n,Tr as r,Vn as i,gt as a,in as o,mt as s,zn as c}from"./three.core-8ouLGYA7.js";import{t as l}from"./gardenPlan-Cu1Rhvk1.js";import{n as u,t as d}from"./autumnWider-XpTtok3C.js";import{a as f,n as p,o as m}from"./courtData-BltVCmCL.js";var{x0:h,x1:g,z0:_,z1:v}=l.bounds,y=l.hallCorner,b=u.on,x=b?d.z0:_,S=b?{x:d.x1,z:_,side:-1}:{...y,side:1};function C(e,t){return Math.min(e-h,g-e,t-x,v-t,Math.max(S.side*(e-S.x),t-S.z))}var w=.5,T=h-w,E=x-w,D=3+(g-h)/w,O=3+(v-x)/w,k=t.smoothstep;function A(e){let t=p.cherry.pos;return{x:t.x,y:t.y+m(e),z:t.z}}function j(e){if(!f(e))return;let{seal:{at:[i,a],r:c},border:u,gravel:p,doors:m,berserkerGate:g}=l,[_,v]=m.places.find(e=>e.group===2).at,S=(e,t)=>t>=0&&t<1.25?1-k(Math.abs(e),m.half,m.half+1.25):0,A=new Uint8Array(D*O*4),j=[...u.line,[i+c,a]],M=p.z0-2.5;for(let e=0;e<D;e++){let n=T+e*w,r=n-i,o=k(r,-2.5,2.5),s=a,l=2.5;if(n<y.x){let e=t.lerp(y.z,M,k(n,-43,-35)),r=k(n,-35,-30.5)-k(n,-30.5,y.x);s=t.lerp(e,y.z+2,r),l=2}else if(r<-c)s=t.lerp(M,a,t.inverseLerp(y.x,i-c,n)),l=2+.5*k(n,y.x,y.x+6);else if(r>c){let e=1;for(;e<j.length-1&&n<j[e][0];)e++;let[a,o]=j[e],[d,f]=j[e-1];s=t.lerp(o,f,t.inverseLerp(a,d,Math.min(n,d))),l=t.lerp(l,u.wide/2-w,k(r,c,u.pool.x-i))}for(let t=0;t<O;t++){let r=E+t*w,i=b&&n>=h&&n<=d.x1&&r>=x&&r<=d.west.z1?1:Math.max(k(C(n,r),0,1.25),S(n-_,r-v),S(r-g.z,g.x-n)),a=k(r,s-l,s+l),c=4*(e+t*D),u=Math.round(255*i*(1-a));A[c]=Math.round(u*o),A[c+1]=u-A[c],A[c+2]=Math.round(255*i*(1-a+o*a))-u,A[c+3]=255-u-A[c+2]}}let N=new n(A,D,O,o);return N.name=`Temple garden seasons`,N.minFilter=N.magFilter=s,N.needsUpdate=!0,{texture:N,bounds:new r(T-w/2,E-w/2,1/(D*w),1/(O*w))}}function M(e,t,n=0){return C(e,t)>n}function N(e,t,n,r){if(!e||t<=T||n<=E||t>=g+w||n>=v+w)return+(r===3);let i=(t-T)/w,a=(n-E)/w,o=Math.floor(i),s=Math.floor(a),c=e.texture.image.data,l=(o+s*D)*4+r,u=l+D*4,d=c[l]+(i-o)*(c[l+4]-c[l]),f=c[u]+(i-o)*(c[u+4]-c[u]);return(d+(a-s)*(f-d))/255}function P(){let t=new e(1984),r=new Uint8Array(65536);for(let e=0;e<96;e++){let e=t.range(0,256),n=t.range(0,256),i=t.range(0,Math.PI);for(let a=0;a<5;a++){let a=e+t.range(-16,16),o=n+t.range(-10,10),s=i+t.range(-1,1),c=Math.cos(s),l=Math.sin(s),u=t.range(2.3,4.6),d=t.range(145,255);for(let e=Math.floor(o-5);e<=o+5;e++)for(let t=Math.floor(a-5);t<=a+5;t++){let n=t-a,i=e-o,s=(n*c+i*l)/u,f=(i*c-n*l)/u,p=1-s*s-2*Math.abs(f+.12*s*s);if(p<=0)continue;let m=(e&255)*256+(t&255);r[m]=Math.max(r[m],d*Math.min(1,p*3))}}}let o=new n(r,256,256,c);return o.name=`Fallen leaves and petals`,o.wrapS=o.wrapT=i,o.magFilter=s,o.minFilter=a,o.generateMipmaps=!0,o.needsUpdate=!0,o}function F(e,t){if(t){if(e.defines.GARDEN_SEASONS=1,e.uniforms.newLook&&(e.defines.GARDEN_LIGHT=1),e.defines.TERRAIN){let t=P();if(e.uniforms.newLook){let r=e.uniforms.field.value.image.getContext(`2d`).getImageData(0,0,512,512).data,o=new Uint8Array(r.buffer);for(let e=0;e<512;e++)for(let n=0;n<512;n++)o[4*(e*512+n)+3]=t.image.data[(511-e&255)*256+(n&255)];let c=new n(o,512,512);c.flipY=!0,c.wrapS=c.wrapT=i,c.magFilter=s,c.minFilter=a,c.generateMipmaps=!0,c.needsUpdate=!0,e.uniforms.field={value:c},e.defines.PACKED_PETALS=1}else e.uniforms.gardenStrokes={value:t}}e.uniforms.gardenMap={value:t.texture},e.uniforms.gardenBounds={value:t.bounds}}}var I=`
  #if defined(TERRAIN) && !defined(PACKED_PETALS)
    uniform sampler2D gardenStrokes;
  #endif
  uniform sampler2D gardenMap;
  uniform vec4 gardenBounds;
  vec4 gardenAt(vec2 xz) {
    #if defined(GARDEN_LIGHT) && defined(TERRAIN)
      // The shared field fades to winter across the last 1.25 m. Fresh
      // powder turns that filter guard into a white stripe. On the inside
      // face only, carry the adjoining turf all the way to the masonry.
      const vec2 lo=vec2(${h.toFixed(1)},${x.toFixed(1)}),hi=vec2(${g.toFixed(1)},${v.toFixed(1)});
      const vec2 notch=vec2(${S.x.toFixed(1)},${S.z.toFixed(1)});
      const float side=${S.side.toFixed(1)};
      vec2 inset=(xz-notch)*vec2(side,1.);
      if(newLook && all(greaterThanEqual(xz,lo)) && all(lessThanEqual(xz,hi)) && max(inset.x,inset.y)>=0.) {
        xz=clamp(xz,lo+1.5,hi-1.5);
        if(max(inset.x,inset.y)<1.5) {
          if(inset.x>inset.y) xz.x=notch.x+side*1.5;
          else xz.y=notch.y+1.5;
        }
      }
    #endif
    vec2 uv=(xz-gardenBounds.xy)*gardenBounds.zw;
    if(any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)))) return vec4(0.,0.,0.,1.);
    return texture2D(gardenMap,uv);
  }
`;export{N as a,j as i,I as n,M as o,A as r,F as t};