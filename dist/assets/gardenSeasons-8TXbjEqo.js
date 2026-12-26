import{t as e}from"./math-BzhFhGz_.js";import{Cr as t,Ln as n,T as r,ft as i,mt as a,nn as o,xt as s,zn as c}from"./three.core-BON8mvXy.js";import{t as l}from"./gardenPlan-DGfTUbZ-.js";import{a as u,n as d,o as f}from"./courtData-SHAdhWRh.js";var{x0:p,x1:m,z0:h,z1:g}=l.bounds,_=l.hallCorner;function v(e,t){return Math.min(e-p,m-e,t-h,g-t,Math.max(e-_.x,t-_.z))}var y=.5,b=p-y,x=h-y,S=3+(m-p)/y,C=3+(g-h)/y,w=s.smoothstep;function T(e){let t=d.cherry.pos;return{x:t.x,y:t.y+f(e),z:t.z}}function E(e){if(!u(e))return;let{seal:{at:[n,a],r:c},border:d,gravel:f,doors:p,berserkerGate:m}=l,[h,g]=p.places.find(e=>e.group===2).at,T=(e,t)=>t>=0&&t<1.25?1-w(Math.abs(e),p.half,p.half+1.25):0,E=new Uint8Array(S*C*4),D=[...d.line,[n+c,a]],O=f.z0-2.5;for(let e=0;e<S;e++){let t=b+e*y,r=t-n,i=w(r,-2.5,2.5),o=a,l=2.5;if(t<_.x){let e=s.lerp(_.z,O,w(t,-43,-35)),n=w(t,-35,-30.5)-w(t,-30.5,_.x);o=s.lerp(e,_.z+2,n),l=2}else if(r<-c)o=s.lerp(O,a,s.inverseLerp(_.x,n-c,t)),l=2+.5*w(t,_.x,_.x+6);else if(r>c){let e=1;for(;e<D.length-1&&t<D[e][0];)e++;let[i,a]=D[e],[u,f]=D[e-1];o=s.lerp(a,f,s.inverseLerp(i,u,Math.min(t,u))),l=s.lerp(l,d.wide/2-y,w(r,c,d.pool.x-n))}for(let n=0;n<C;n++){let r=x+n*y,a=Math.max(w(v(t,r),0,1.25),T(t-h,r-g),T(r-m.z,m.x-t)),s=w(r,o-l,o+l),c=4*(e+n*S),u=Math.round(255*a*(1-s));E[c]=Math.round(u*i),E[c+1]=u-E[c],E[c+2]=Math.round(255*a*(1-s+i*s))-u,E[c+3]=255-u-E[c+2]}}let k=new r(E,S,C,o);return k.name=`Temple garden seasons`,k.minFilter=k.magFilter=i,k.needsUpdate=!0,{texture:k,bounds:new t(b-y/2,x-y/2,1/(S*y),1/(C*y))}}function D(e,t,n=0){return v(e,t)>n}function O(e,t,n,r){if(!e||t<=b||n<=x||t>=m+y||n>=g+y)return+(r===3);let i=(t-b)/y,a=(n-x)/y,o=Math.floor(i),s=Math.floor(a),c=e.texture.image.data,l=(o+s*S)*4+r,u=l+S*4,d=c[l]+(i-o)*(c[l+4]-c[l]),f=c[u]+(i-o)*(c[u+4]-c[u]);return(d+(a-s)*(f-d))/255}function k(){let t=new e(1984),o=new Uint8Array(65536);for(let e=0;e<96;e++){let e=t.range(0,256),n=t.range(0,256),r=t.range(0,Math.PI);for(let i=0;i<5;i++){let i=e+t.range(-16,16),a=n+t.range(-10,10),s=r+t.range(-1,1),c=Math.cos(s),l=Math.sin(s),u=t.range(2.3,4.6),d=t.range(145,255);for(let e=Math.floor(a-5);e<=a+5;e++)for(let t=Math.floor(i-5);t<=i+5;t++){let n=t-i,r=e-a,s=(n*c+r*l)/u,f=(r*c-n*l)/u,p=1-s*s-2*Math.abs(f+.12*s*s);if(p<=0)continue;let m=(e&255)*256+(t&255);o[m]=Math.max(o[m],d*Math.min(1,p*3))}}}let s=new r(o,256,256,n);return s.name=`Fallen leaves and petals`,s.wrapS=s.wrapT=c,s.magFilter=i,s.minFilter=a,s.generateMipmaps=!0,s.needsUpdate=!0,s}function A(e,t){if(t){if(e.defines.GARDEN_SEASONS=1,e.uniforms.newLook&&(e.defines.GARDEN_LIGHT=1),e.defines.TERRAIN){let t=k();if(e.uniforms.newLook){let n=e.uniforms.field.value.image.getContext(`2d`).getImageData(0,0,512,512).data,o=new Uint8Array(n.buffer);for(let e=0;e<512;e++)for(let n=0;n<512;n++)o[4*(e*512+n)+3]=t.image.data[(511-e&255)*256+(n&255)];let s=new r(o,512,512);s.flipY=!0,s.wrapS=s.wrapT=c,s.magFilter=i,s.minFilter=a,s.generateMipmaps=!0,s.needsUpdate=!0,e.uniforms.field={value:s},e.defines.PACKED_PETALS=1}else e.uniforms.gardenStrokes={value:t}}e.uniforms.gardenMap={value:t.texture},e.uniforms.gardenBounds={value:t.bounds}}}var j=`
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
      const vec2 lo=vec2(${p.toFixed(1)},${h.toFixed(1)}),hi=vec2(${m.toFixed(1)},${g.toFixed(1)});
      const vec2 notch=vec2(${_.x.toFixed(1)},${_.z.toFixed(1)});
      if(newLook && all(greaterThanEqual(xz,lo)) && all(lessThanEqual(xz,hi)) && any(greaterThanEqual(xz,notch))) {
        xz=clamp(xz,lo+1.5,hi-1.5);
        if(all(lessThan(xz,notch+1.5))) {
          if(xz.x-notch.x>xz.y-notch.y) xz.x=notch.x+1.5;
          else xz.y=notch.y+1.5;
        }
      }
    #endif
    vec2 uv=(xz-gardenBounds.xy)*gardenBounds.zw;
    if(any(lessThan(uv,vec2(0.))) || any(greaterThan(uv,vec2(1.)))) return vec4(0.,0.,0.,1.);
    return texture2D(gardenMap,uv);
  }
`;export{O as a,E as i,j as n,D as o,T as r,A as t};