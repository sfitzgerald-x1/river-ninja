import{E as e,L as t,P as n,d as r,f as i,i as a,t as o,y as s}from"./math-BzhFhGz_.js";import{i as c}from"./contract-nFMWhh2P.js";import{Ar as l,Bn as u,Bt as d,C as f,Cr as p,Ct as m,D as h,Dr as g,Dt as _,Er as v,Et as y,F as b,Fn as x,Fr as S,G as C,Gn as w,H as T,Ht as E,Ir as D,Jn as O,Kn as k,Lr as A,Lt as j,M as ee,Mr as M,Mt as N,Nn as P,Nr as te,Nt as ne,O as re,Or as ie,Ot as ae,P as F,Pn as oe,Pr as se,Pt as ce,Q as le,R as I,Rn as ue,Rr as de,Rt as fe,S as pe,Sr as L,St as R,T as me,Tr as he,Tt as ge,V as _e,Vt as et,X as tt,Xn as nt,Y as rt,Zt as it,_ as at,_r as ot,_t as st,ar as ct,at as lt,b as ut,br as dt,c as ft,dr as pt,er as mt,f as ht,fr as gt,ft as _t,g as z,gt as en,h as B,hr as tn,ht as nn,i as rn,ir as an,jr as on,jt as V,k as sn,kr as cn,l as H,lr as U,mt as ln,nn as un,ot as dn,p as fn,pr as pn,q as mn,rn as hn,s as gn,sr as _n,tn as er,tr,u as W,ur as nr,vr as rr,w as ir,wt as ar,x as or,xr as sr,xt as G,y as cr,yr as lr,z as ur,zn as dr,zr as fr}from"./three.core-BON8mvXy.js";import{t as pr}from"./terrain-CvPNfuHI.js";import{a as mr,l as hr,r as gr,u as _r}from"./trunks-CQ5DjOYA.js";function ei(){let e=null,t=!1,n=null,r=null;function i(t,a){r=e.requestAnimationFrame(i),n(t,a)}return{start:function(){t!==!0&&n!==null&&e!==null&&(r=e.requestAnimationFrame(i),t=!0)},stop:function(){e!==null&&e.cancelAnimationFrame(r),t=!1},setAnimationLoop:function(e){n=e},setContext:function(t){e=t}}}function ti(e){let t=new WeakMap;function n(t,n){let r=t.array,i=t.usage,a=r.byteLength,o=e.createBuffer(),s;if(e.bindBuffer(n,o),e.bufferData(n,r,i),t.onUploadCallback(),r instanceof Float32Array)s=e.FLOAT;else if(typeof Float16Array<`u`&&r instanceof Float16Array)s=e.HALF_FLOAT;else if(r instanceof Uint16Array)s=t.isFloat16BufferAttribute?e.HALF_FLOAT:e.UNSIGNED_SHORT;else if(r instanceof Int16Array)s=e.SHORT;else if(r instanceof Uint32Array)s=e.UNSIGNED_INT;else if(r instanceof Int32Array)s=e.INT;else if(r instanceof Int8Array)s=e.BYTE;else if(r instanceof Uint8Array)s=e.UNSIGNED_BYTE;else if(r instanceof Uint8ClampedArray)s=e.UNSIGNED_BYTE;else throw Error(`THREE.WebGLAttributes: Unsupported buffer data format: `+r);return{buffer:o,type:s,bytesPerElement:r.BYTES_PER_ELEMENT,version:t.version,size:a}}function r(t,n,r){let i=n.array,a=n.updateRanges;if(e.bindBuffer(r,t),a.length===0)e.bufferSubData(r,0,i);else{a.sort((e,t)=>e.start-t.start);let t=0;for(let e=1;e<a.length;e++){let n=a[t],r=a[e];r.start<=n.start+n.count+1?n.count=Math.max(n.count,r.start+r.count-n.start):(++t,a[t]=r)}a.length=t+1;for(let t=0,n=a.length;t<n;t++){let n=a[t];e.bufferSubData(r,n.start*i.BYTES_PER_ELEMENT,i,n.start,n.count)}n.clearUpdateRanges()}n.onUploadCallback()}return{get:function(e){return e.isInterleavedBufferAttribute&&(e=e.data),t.get(e)},remove:function(n){n.isInterleavedBufferAttribute&&(n=n.data);let r=t.get(n);r&&(e.deleteBuffer(r.buffer),t.delete(n))},update:function(e,i){if(e.isInterleavedBufferAttribute&&(e=e.data),e.isGLBufferAttribute){let n=t.get(e);(!n||n.version<e.version)&&t.set(e,{buffer:e.buffer,type:e.type,bytesPerElement:e.elementSize,version:e.version});return}let a=t.get(e);if(a===void 0)t.set(e,n(e,i));else if(a.version<e.version){if(a.size!==e.array.byteLength)throw Error(`THREE.WebGLAttributes: The size of the buffer attribute's array buffer does not match the original size. Resizing buffer attributes is not supported.`);r(a.buffer,e,i),a.version=e.version}}}}var K={alphahash_fragment:`#ifdef USE_ALPHAHASH
	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;
#endif`,alphahash_pars_fragment:`#ifdef USE_ALPHAHASH
	const float ALPHA_HASH_SCALE = 0.05;
	float hash2D( vec2 value ) {
		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );
	}
	float hash3D( vec3 value ) {
		return hash2D( vec2( hash2D( value.xy ), value.z ) );
	}
	float getAlphaHashThreshold( vec3 position ) {
		float maxDeriv = max(
			length( dFdx( position.xyz ) ),
			length( dFdy( position.xyz ) )
		);
		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );
		vec2 pixScales = vec2(
			exp2( floor( log2( pixScale ) ) ),
			exp2( ceil( log2( pixScale ) ) )
		);
		vec2 alpha = vec2(
			hash3D( floor( pixScales.x * position.xyz ) ),
			hash3D( floor( pixScales.y * position.xyz ) )
		);
		float lerpFactor = fract( log2( pixScale ) );
		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;
		float a = min( lerpFactor, 1.0 - lerpFactor );
		vec3 cases = vec3(
			x * x / ( 2.0 * a * ( 1.0 - a ) ),
			( x - 0.5 * a ) / ( 1.0 - a ),
			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )
		);
		float threshold = ( x < ( 1.0 - a ) )
			? ( ( x < a ) ? cases.x : cases.y )
			: cases.z;
		return clamp( threshold , 1.0e-6, 1.0 );
	}
#endif`,alphamap_fragment:`#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;
#endif`,alphamap_pars_fragment:`#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,alphatest_fragment:`#ifdef USE_ALPHATEST
	#ifdef ALPHA_TO_COVERAGE
	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );
	if ( diffuseColor.a == 0.0 ) discard;
	#else
	if ( diffuseColor.a < alphaTest ) discard;
	#endif
#endif`,alphatest_pars_fragment:`#ifdef USE_ALPHATEST
	uniform float alphaTest;
#endif`,aomap_fragment:`#ifdef USE_AOMAP
	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
	reflectedLight.indirectDiffuse *= ambientOcclusion;
	#if defined( USE_CLEARCOAT ) 
		clearcoatSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_SHEEN ) 
		sheenSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
	#endif
#endif`,aomap_pars_fragment:`#ifdef USE_AOMAP
	uniform sampler2D aoMap;
	uniform float aoMapIntensity;
#endif`,batching_pars_vertex:`#ifdef USE_BATCHING
	#if ! defined( GL_ANGLE_multi_draw )
	#define gl_DrawID _gl_DrawID
	uniform int _gl_DrawID;
	#endif
	uniform highp sampler2D batchingTexture;
	uniform highp usampler2D batchingIdTexture;
	mat4 getBatchingMatrix( const in float i ) {
		int size = textureSize( batchingTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( batchingTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( batchingTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( batchingTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( batchingTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
	float getIndirectIndex( const in int i ) {
		int size = textureSize( batchingIdTexture, 0 ).x;
		int x = i % size;
		int y = i / size;
		return float( texelFetch( batchingIdTexture, ivec2( x, y ), 0 ).r );
	}
#endif
#ifdef USE_BATCHING_COLOR
	uniform sampler2D batchingColorTexture;
	vec4 getBatchingColor( const in float i ) {
		int size = textureSize( batchingColorTexture, 0 ).x;
		int j = int( i );
		int x = j % size;
		int y = j / size;
		return texelFetch( batchingColorTexture, ivec2( x, y ), 0 );
	}
#endif`,batching_vertex:`#ifdef USE_BATCHING
	mat4 batchingMatrix = getBatchingMatrix( getIndirectIndex( gl_DrawID ) );
#endif`,begin_vertex:`vec3 transformed = vec3( position );
#ifdef USE_ALPHAHASH
	vPosition = vec3( position );
#endif`,beginnormal_vertex:`vec3 objectNormal = vec3( normal );
#ifdef USE_TANGENT
	vec3 objectTangent = vec3( tangent.xyz );
#endif`,bsdfs:`float G_BlinnPhong_Implicit( ) {
	return 0.25;
}
float D_BlinnPhong( const in float shininess, const in float dotNH ) {
	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );
}
vec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( specularColor, 1.0, dotVH );
	float G = G_BlinnPhong_Implicit( );
	float D = D_BlinnPhong( shininess, dotNH );
	return F * ( G * D );
} // validated`,iridescence_fragment:`#ifdef USE_IRIDESCENCE
	const mat3 XYZ_TO_REC709 = mat3(
		 3.2404542, -0.9692660,  0.0556434,
		-1.5371385,  1.8760108, -0.2040259,
		-0.4985314,  0.0415560,  1.0572252
	);
	vec3 Fresnel0ToIor( vec3 fresnel0 ) {
		vec3 sqrtF0 = sqrt( fresnel0 );
		return ( vec3( 1.0 ) + sqrtF0 ) / ( vec3( 1.0 ) - sqrtF0 );
	}
	vec3 IorToFresnel0( vec3 transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - vec3( incidentIor ) ) / ( transmittedIor + vec3( incidentIor ) ) );
	}
	float IorToFresnel0( float transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - incidentIor ) / ( transmittedIor + incidentIor ));
	}
	vec3 evalSensitivity( float OPD, vec3 shift ) {
		float phase = 2.0 * PI * OPD * 1.0e-9;
		vec3 val = vec3( 5.4856e-13, 4.4201e-13, 5.2481e-13 );
		vec3 pos = vec3( 1.6810e+06, 1.7953e+06, 2.2084e+06 );
		vec3 var = vec3( 4.3278e+09, 9.3046e+09, 6.6121e+09 );
		vec3 xyz = val * sqrt( 2.0 * PI * var ) * cos( pos * phase + shift ) * exp( - pow2( phase ) * var );
		xyz.x += 9.7470e-14 * sqrt( 2.0 * PI * 4.5282e+09 ) * cos( 2.2399e+06 * phase + shift[ 0 ] ) * exp( - 4.5282e+09 * pow2( phase ) );
		xyz /= 1.0685e-7;
		vec3 rgb = XYZ_TO_REC709 * xyz;
		return rgb;
	}
	vec3 evalIridescence( float outsideIOR, float eta2, float cosTheta1, float thinFilmThickness, vec3 baseF0 ) {
		vec3 I;
		float iridescenceIOR = mix( outsideIOR, eta2, smoothstep( 0.0, 0.03, thinFilmThickness ) );
		float sinTheta2Sq = pow2( outsideIOR / iridescenceIOR ) * ( 1.0 - pow2( cosTheta1 ) );
		float cosTheta2Sq = 1.0 - sinTheta2Sq;
		if ( cosTheta2Sq < 0.0 ) {
			return vec3( 1.0 );
		}
		float cosTheta2 = sqrt( cosTheta2Sq );
		float R0 = IorToFresnel0( iridescenceIOR, outsideIOR );
		float R12 = F_Schlick( R0, 1.0, cosTheta1 );
		float T121 = 1.0 - R12;
		float phi12 = 0.0;
		if ( iridescenceIOR < outsideIOR ) phi12 = PI;
		float phi21 = PI - phi12;
		vec3 baseIOR = Fresnel0ToIor( clamp( baseF0, 0.0, 0.9999 ) );		vec3 R1 = IorToFresnel0( baseIOR, iridescenceIOR );
		vec3 R23 = F_Schlick( R1, 1.0, cosTheta2 );
		vec3 phi23 = vec3( 0.0 );
		if ( baseIOR[ 0 ] < iridescenceIOR ) phi23[ 0 ] = PI;
		if ( baseIOR[ 1 ] < iridescenceIOR ) phi23[ 1 ] = PI;
		if ( baseIOR[ 2 ] < iridescenceIOR ) phi23[ 2 ] = PI;
		float OPD = 2.0 * iridescenceIOR * thinFilmThickness * cosTheta2;
		vec3 phi = vec3( phi21 ) + phi23;
		vec3 R123 = clamp( R12 * R23, 1e-5, 0.9999 );
		vec3 r123 = sqrt( R123 );
		vec3 Rs = pow2( T121 ) * R23 / ( vec3( 1.0 ) - R123 );
		vec3 C0 = R12 + Rs;
		I = C0;
		vec3 Cm = Rs - T121;
		for ( int m = 1; m <= 2; ++ m ) {
			Cm *= r123;
			vec3 Sm = 2.0 * evalSensitivity( float( m ) * OPD, float( m ) * phi );
			I += Cm * Sm;
		}
		return max( I, vec3( 0.0 ) );
	}
#endif`,bumpmap_pars_fragment:`#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;
	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;
		return vec2( dBx, dBy );
	}
	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`,clipping_planes_fragment:`#if NUM_CLIPPING_PLANES > 0
	vec4 plane;
	#ifdef ALPHA_TO_COVERAGE
		float distanceToPlane, distanceGradient;
		float clipOpacity = 1.0;
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
			distanceGradient = fwidth( distanceToPlane ) / 2.0;
			clipOpacity *= smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			if ( clipOpacity == 0.0 ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			float unionClipOpacity = 1.0;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
				distanceGradient = fwidth( distanceToPlane ) / 2.0;
				unionClipOpacity *= 1.0 - smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			}
			#pragma unroll_loop_end
			clipOpacity *= 1.0 - unionClipOpacity;
		#endif
		diffuseColor.a *= clipOpacity;
		if ( diffuseColor.a == 0.0 ) discard;
	#else
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			if ( dot( vClipPosition, plane.xyz ) > plane.w ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			bool clipped = true;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				clipped = ( dot( vClipPosition, plane.xyz ) > plane.w ) && clipped;
			}
			#pragma unroll_loop_end
			if ( clipped ) discard;
		#endif
	#endif
#endif`,clipping_planes_pars_fragment:`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
	uniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];
#endif`,clipping_planes_pars_vertex:`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
#endif`,clipping_planes_vertex:`#if NUM_CLIPPING_PLANES > 0
	vClipPosition = - mvPosition.xyz;
#endif`,color_fragment:`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	diffuseColor *= vColor;
#endif`,color_pars_fragment:`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#endif`,color_pars_vertex:`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	varying vec4 vColor;
#endif`,color_vertex:`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	vColor = vec4( 1.0 );
#endif
#ifdef USE_COLOR_ALPHA
	vColor *= color;
#elif defined( USE_COLOR )
	vColor.rgb *= color;
#endif
#ifdef USE_INSTANCING_COLOR
	vColor.rgb *= instanceColor.rgb;
#endif
#ifdef USE_BATCHING_COLOR
	vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );
#endif`,common:`#define PI 3.141592653589793
#define PI2 6.283185307179586
#define PI_HALF 1.5707963267948966
#define RECIPROCAL_PI 0.3183098861837907
#define RECIPROCAL_PI2 0.15915494309189535
#define EPSILON 1e-6
#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
#define whiteComplement( a ) ( 1.0 - saturate( a ) )
float pow2( const in float x ) { return x*x; }
vec3 pow2( const in vec3 x ) { return x*x; }
float pow3( const in float x ) { return x*x*x; }
float pow4( const in float x ) { float x2 = x*x; return x2*x2; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }
highp float rand( const in vec2 uv ) {
	const highp float a = 12.9898, b = 78.233, c = 43758.5453;
	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );
	return fract( sin( sn ) * c );
}
#ifdef HIGH_PRECISION
	float precisionSafeLength( vec3 v ) { return length( v ); }
#else
	float precisionSafeLength( vec3 v ) {
		float maxComponent = max3( abs( v ) );
		return length( v / maxComponent ) * maxComponent;
	}
#endif
struct IncidentLight {
	vec3 color;
	vec3 direction;
	bool visible;
};
struct ReflectedLight {
	vec3 directDiffuse;
	vec3 directSpecular;
	vec3 indirectDiffuse;
	vec3 indirectSpecular;
};
#ifdef USE_ALPHAHASH
	varying vec3 vPosition;
#endif
vec3 transformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );
}
#define inverseTransformDirection transformDirectionByInverseViewMatrix
vec3 transformNormalByInverseViewMatrix( in vec3 normal, in mat4 viewMatrix ) {
	return normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
}
vec3 transformDirectionByInverseViewMatrix( in vec3 dir, in mat4 viewMatrix ) {
	return normalize( ( vec4( dir, 0.0 ) * viewMatrix ).xyz );
}
bool isPerspectiveMatrix( mat4 m ) {
	return m[ 2 ][ 3 ] == - 1.0;
}
vec2 equirectUv( in vec3 dir ) {
	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;
	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;
	return vec2( u, v );
}
vec3 BRDF_Lambert( const in vec3 diffuseColor ) {
	return RECIPROCAL_PI * diffuseColor;
}
vec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
}
float F_Schlick( const in float f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
} // validated`,defaultnormal_vertex:`vec3 transformedNormal = objectNormal;
#ifdef USE_TANGENT
	vec3 transformedTangent = objectTangent;
#endif
#ifdef USE_BATCHING
	mat3 bm = mat3( batchingMatrix );
	transformedNormal /= vec3( dot( bm[ 0 ], bm[ 0 ] ), dot( bm[ 1 ], bm[ 1 ] ), dot( bm[ 2 ], bm[ 2 ] ) );
	transformedNormal = bm * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = bm * transformedTangent;
	#endif
#endif
#ifdef USE_INSTANCING
	mat3 im = mat3( instanceMatrix );
	transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );
	transformedNormal = im * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = im * transformedTangent;
	#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
	transformedNormal = - transformedNormal;
#endif
#ifdef USE_TANGENT
	transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;
#endif`,displacementmap_pars_vertex:`#ifdef USE_DISPLACEMENTMAP
	uniform sampler2D displacementMap;
	uniform float displacementScale;
	uniform float displacementBias;
#endif`,displacementmap_vertex:`#ifdef USE_DISPLACEMENTMAP
	transformed += normalize( objectNormal ) * ( texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias );
#endif`,emissivemap_fragment:`#ifdef USE_EMISSIVEMAP
	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
	#ifdef DECODE_VIDEO_TEXTURE_EMISSIVE
		emissiveColor = sRGBTransferEOTF( emissiveColor );
	#endif
	totalEmissiveRadiance *= emissiveColor.rgb;
#endif`,emissivemap_pars_fragment:`#ifdef USE_EMISSIVEMAP
	uniform sampler2D emissiveMap;
#endif`,colorspace_fragment:`gl_FragColor = linearToOutputTexel( gl_FragColor );`,colorspace_pars_fragment:`vec4 LinearTransferOETF( in vec4 value ) {
	return value;
}
vec4 sRGBTransferEOTF( in vec4 value ) {
	return vec4( mix( pow( value.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), value.rgb * 0.0773993808, vec3( lessThanEqual( value.rgb, vec3( 0.04045 ) ) ) ), value.a );
}
vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}`,envmap_fragment:`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vec3 cameraToFrag;
		if ( isOrthographic ) {
			cameraToFrag = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToFrag = normalize( vWorldPosition - cameraPosition );
		}
		vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vec3 reflectVec = reflect( cameraToFrag, worldNormal );
		#else
			vec3 reflectVec = refract( cameraToFrag, worldNormal, refractionRatio );
		#endif
	#else
		vec3 reflectVec = vReflect;
	#endif
	#ifdef ENVMAP_TYPE_CUBE
		vec4 envColor = textureCube( envMap, envMapRotation * reflectVec );
		#ifdef ENVMAP_BLENDING_MULTIPLY
			outgoingLight = mix( outgoingLight, outgoingLight * envColor.xyz, specularStrength * reflectivity );
		#elif defined( ENVMAP_BLENDING_MIX )
			outgoingLight = mix( outgoingLight, envColor.xyz, specularStrength * reflectivity );
		#elif defined( ENVMAP_BLENDING_ADD )
			outgoingLight += envColor.xyz * specularStrength * reflectivity;
		#endif
	#endif
#endif`,envmap_common_pars_fragment:`#ifdef USE_ENVMAP
	uniform float envMapIntensity;
	uniform mat3 envMapRotation;
	uniform samplerCube envMap;
	#ifdef ENVMAP_TYPE_PMREM
		float roughnessToMip( const in float roughness ) {
			float r = clamp( roughness, 0.0, 1.0 );
			return ENVMAP_MAX_LOD * r * ( 2.0 - r );
		}
	#endif
#endif`,envmap_pars_fragment:`#ifdef USE_ENVMAP
	uniform float reflectivity;
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		varying vec3 vWorldPosition;
		uniform float refractionRatio;
	#else
		varying vec3 vReflect;
	#endif
#endif`,envmap_pars_vertex:`#ifdef USE_ENVMAP
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		
		varying vec3 vWorldPosition;
	#else
		varying vec3 vReflect;
		uniform float refractionRatio;
	#endif
#endif`,envmap_physical_pars_fragment:`#ifdef USE_ENVMAP
	vec3 getIBLIrradiance( const in vec3 normal ) {
		#ifdef ENVMAP_TYPE_PMREM
			vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
			vec4 envMapColor = textureLod( envMap, envMapRotation * worldNormal, ENVMAP_MAX_LOD );
			return PI * envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
		#ifdef ENVMAP_TYPE_PMREM
			vec3 reflectVec = reflect( - viewDir, normal );
			reflectVec = normalize( mix( reflectVec, normal, pow4( roughness ) ) );
			reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
			vec4 envMapColor = textureLod( envMap, envMapRotation * reflectVec, roughnessToMip( roughness ) );
			return envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	#ifdef USE_RETROREFLECTION
		vec3 getIBLRetroRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
			#ifdef ENVMAP_TYPE_PMREM
				vec3 retroVec = normalize( mix( viewDir, normal, pow4( roughness ) ) );
				retroVec = transformDirectionByInverseViewMatrix( retroVec, viewMatrix );
				vec4 envMapColor = textureLod( envMap, envMapRotation * retroVec, roughnessToMip( roughness ) );
				return envMapColor.rgb * envMapIntensity;
			#else
				return vec3( 0.0 );
			#endif
		}
	#endif
	#ifdef USE_ANISOTROPY
		vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
			#ifdef ENVMAP_TYPE_PMREM
				vec3 bentNormal = cross( bitangent, viewDir );
				bentNormal = normalize( cross( bentNormal, bitangent ) );
				bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
				return getIBLRadiance( viewDir, bentNormal, roughness );
			#else
				return vec3( 0.0 );
			#endif
		}
		#ifdef USE_RETROREFLECTION
			vec3 getIBLAnisotropyRetroRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
				#ifdef ENVMAP_TYPE_PMREM
					vec3 bentNormal = cross( bitangent, viewDir );
					bentNormal = normalize( cross( bentNormal, bitangent ) );
					bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
					return getIBLRetroRadiance( viewDir, bentNormal, roughness );
				#else
					return vec3( 0.0 );
				#endif
			}
		#endif
	#endif
#endif`,envmap_vertex:`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vWorldPosition = worldPosition.xyz;
	#else
		vec3 cameraToVertex;
		if ( isOrthographic ) {
			cameraToVertex = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToVertex = normalize( worldPosition.xyz - cameraPosition );
		}
		vec3 worldNormal = transformNormalByInverseViewMatrix( transformedNormal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vReflect = reflect( cameraToVertex, worldNormal );
		#else
			vReflect = refract( cameraToVertex, worldNormal, refractionRatio );
		#endif
	#endif
#endif`,fog_vertex:`#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
#endif`,fog_pars_vertex:`#ifdef USE_FOG
	varying float vFogDepth;
#endif`,fog_fragment:`#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`,fog_pars_fragment:`#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`,gradientmap_pars_fragment:`#ifdef USE_GRADIENTMAP
	uniform sampler2D gradientMap;
#endif
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
	float dotNL = dot( normal, lightDirection );
	vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
	#ifdef USE_GRADIENTMAP
		return vec3( texture2D( gradientMap, coord ).r );
	#else
		vec2 fw = fwidth( coord ) * 0.5;
		return mix( vec3( 0.7 ), vec3( 1.0 ), smoothstep( 0.7 - fw.x, 0.7 + fw.x, coord.x ) );
	#endif
}`,lightmap_pars_fragment:`#ifdef USE_LIGHTMAP
	uniform sampler2D lightMap;
	uniform float lightMapIntensity;
#endif`,lights_lambert_fragment:`LambertMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularStrength = specularStrength;`,lights_lambert_pars_fragment:`varying vec3 vViewPosition;
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert`,lights_pars_begin:`uniform bool receiveShadow;
uniform vec3 ambientLightColor;
#if defined( USE_LIGHT_PROBES )
	uniform vec3 lightProbe[ 9 ];
#endif
vec3 shGetIrradianceAt( in vec3 normal, in vec3 shCoefficients[ 9 ] ) {
	float x = normal.x, y = normal.y, z = normal.z;
	vec3 result = shCoefficients[ 0 ] * 0.886227;
	result += shCoefficients[ 1 ] * 2.0 * 0.511664 * y;
	result += shCoefficients[ 2 ] * 2.0 * 0.511664 * z;
	result += shCoefficients[ 3 ] * 2.0 * 0.511664 * x;
	result += shCoefficients[ 4 ] * 2.0 * 0.429043 * x * y;
	result += shCoefficients[ 5 ] * 2.0 * 0.429043 * y * z;
	result += shCoefficients[ 6 ] * ( 0.743125 * z * z - 0.247708 );
	result += shCoefficients[ 7 ] * 2.0 * 0.429043 * x * z;
	result += shCoefficients[ 8 ] * 0.429043 * ( x * x - y * y );
	return result;
}
vec3 getLightProbeIrradiance( const in vec3 lightProbe[ 9 ], const in vec3 normal ) {
	vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
	vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );
	return irradiance;
}
vec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {
	vec3 irradiance = ambientLightColor;
	return irradiance;
}
float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );
	if ( cutoffDistance > 0.0 ) {
		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );
	}
	return distanceFalloff;
}
float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {
	return smoothstep( coneCosine, penumbraCosine, angleCosine );
}
#if NUM_SUN_LIGHTS > 0
	struct SunLight {
		vec3 direction;
		vec3 color;
	};
	uniform SunLight sunLights[ NUM_SUN_LIGHTS ];
	void getSunLightInfo( const in SunLight sunLight, out IncidentLight light ) {
		light.color = sunLight.color;
		light.direction = sunLight.direction;
		light.visible = true;
	}
#endif
#if NUM_DIR_LIGHTS > 0
	struct DirectionalLight {
		vec3 direction;
		vec3 color;
	};
	uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {
		light.color = directionalLight.color;
		light.direction = directionalLight.direction;
		light.visible = true;
	}
#endif
#if NUM_POINT_LIGHTS > 0
	struct PointLight {
		vec3 position;
		vec3 color;
		float distance;
		float decay;
	};
	uniform PointLight pointLights[ NUM_POINT_LIGHTS ];
	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = pointLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float lightDistance = length( lVector );
		light.color = pointLight.color;
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );
		light.visible = ( light.color != vec3( 0.0 ) );
	}
#endif
#if NUM_SPOT_LIGHTS > 0
	struct SpotLight {
		vec3 position;
		vec3 direction;
		vec3 color;
		float distance;
		float decay;
		float coneCos;
		float penumbraCos;
	};
	uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];
	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = spotLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float angleCos = dot( light.direction, spotLight.direction );
		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );
		if ( spotAttenuation > 0.0 ) {
			float lightDistance = length( lVector );
			light.color = spotLight.color * spotAttenuation;
			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
			light.visible = ( light.color != vec3( 0.0 ) );
		} else {
			light.color = vec3( 0.0 );
			light.visible = false;
		}
	}
#endif
#if NUM_RECT_AREA_LIGHTS > 0
	struct RectAreaLight {
		vec3 color;
		vec3 position;
		vec3 halfWidth;
		vec3 halfHeight;
	};
	uniform sampler2D ltc_1;	uniform sampler2D ltc_2;
	uniform RectAreaLight rectAreaLights[ NUM_RECT_AREA_LIGHTS ];
#endif
#if NUM_HEMI_LIGHTS > 0
	struct HemisphereLight {
		vec3 direction;
		vec3 skyColor;
		vec3 groundColor;
	};
	uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];
	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {
		float dotNL = dot( normal, hemiLight.direction );
		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;
		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );
		return irradiance;
	}
#endif
#include <lightprobes_pars_fragment>`,lights_toon_fragment:`ToonMaterial material;
material.diffuseColor = diffuseColor.rgb;`,lights_toon_pars_fragment:`varying vec3 vViewPosition;
struct ToonMaterial {
	vec3 diffuseColor;
};
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Toon
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Toon`,lights_phong_fragment:`BlinnPhongMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularColor = specular;
material.specularShininess = shininess;
material.specularStrength = specularStrength;`,lights_phong_pars_fragment:`varying vec3 vViewPosition;
struct BlinnPhongMaterial {
	vec3 diffuseColor;
	vec3 specularColor;
	float specularShininess;
	float specularStrength;
};
void RE_Direct_BlinnPhong( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	reflectedLight.directSpecular += irradiance * BRDF_BlinnPhong( directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.specularShininess ) * material.specularStrength;
}
void RE_IndirectDiffuse_BlinnPhong( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_BlinnPhong
#define RE_IndirectDiffuse		RE_IndirectDiffuse_BlinnPhong`,lights_physical_fragment:`PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.diffuseContribution = diffuseColor.rgb * ( 1.0 - metalnessFactor );
material.metalness = metalnessFactor;
vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );
float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );
material.roughness = max( roughnessFactor, 0.045 );
material.roughness += geometryRoughness;
material.roughness = min( material.roughness, 1.0 );
#ifdef USE_DIFFUSE_ROUGHNESS
	float diffuseRoughnessFactor = diffuseRoughness;
	#ifdef USE_DIFFUSE_ROUGHNESSMAP
		diffuseRoughnessFactor *= texture2D( diffuseRoughnessMap, vDiffuseRoughnessMapUv ).r;
	#endif
	material.diffuseRoughness = saturate( diffuseRoughnessFactor );
#endif
#ifdef IOR
	material.ior = ior;
	#ifdef USE_SPECULAR
		float specularIntensityFactor = specularIntensity;
		vec3 specularColorFactor = specularColor;
		#ifdef USE_SPECULAR_COLORMAP
			specularColorFactor *= texture2D( specularColorMap, vSpecularColorMapUv ).rgb;
		#endif
		#ifdef USE_SPECULAR_INTENSITYMAP
			specularIntensityFactor *= texture2D( specularIntensityMap, vSpecularIntensityMapUv ).a;
		#endif
		material.specularF90 = mix( specularIntensityFactor, 1.0, metalnessFactor );
	#else
		float specularIntensityFactor = 1.0;
		vec3 specularColorFactor = vec3( 1.0 );
		material.specularF90 = 1.0;
	#endif
	material.specularColor = min( pow2( ( material.ior - 1.0 ) / ( material.ior + 1.0 ) ) * specularColorFactor, vec3( 1.0 ) ) * specularIntensityFactor;
	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
#else
	material.specularColor = vec3( 0.04 );
	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
	material.specularF90 = 1.0;
#endif
#ifdef USE_CLEARCOAT
	material.clearcoat = clearcoat;
	material.clearcoatRoughness = clearcoatRoughness;
	material.clearcoatF0 = vec3( 0.04 );
	material.clearcoatF90 = 1.0;
	#ifdef USE_CLEARCOATMAP
		material.clearcoat *= texture2D( clearcoatMap, vClearcoatMapUv ).x;
	#endif
	#ifdef USE_CLEARCOAT_ROUGHNESSMAP
		material.clearcoatRoughness *= texture2D( clearcoatRoughnessMap, vClearcoatRoughnessMapUv ).y;
	#endif
	material.clearcoat = saturate( material.clearcoat );	material.clearcoatRoughness = max( material.clearcoatRoughness, 0.045 );
	material.clearcoatRoughness += geometryRoughness;
	material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );
#endif
#ifdef USE_DISPERSION
	material.dispersion = dispersion;
#endif
#ifdef USE_RETROREFLECTION
	material.retroreflectivity = retroreflectivity;
#endif
#ifdef USE_IRIDESCENCE
	material.iridescence = iridescence;
	material.iridescenceIOR = iridescenceIOR;
	#ifdef USE_IRIDESCENCEMAP
		material.iridescence *= texture2D( iridescenceMap, vIridescenceMapUv ).r;
	#endif
	#ifdef USE_IRIDESCENCE_THICKNESSMAP
		material.iridescenceThickness = (iridescenceThicknessMaximum - iridescenceThicknessMinimum) * texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g + iridescenceThicknessMinimum;
	#else
		material.iridescenceThickness = iridescenceThicknessMaximum;
	#endif
#endif
#ifdef USE_SHEEN
	material.sheenColor = sheenColor;
	#ifdef USE_SHEEN_COLORMAP
		material.sheenColor *= texture2D( sheenColorMap, vSheenColorMapUv ).rgb;
	#endif
	material.sheenRoughness = clamp( sheenRoughness, 0.0001, 1.0 );
	#ifdef USE_SHEEN_ROUGHNESSMAP
		material.sheenRoughness *= texture2D( sheenRoughnessMap, vSheenRoughnessMapUv ).a;
	#endif
#endif
#ifdef USE_ANISOTROPY
	#ifdef USE_ANISOTROPYMAP
		mat2 anisotropyMat = mat2( anisotropyVector.x, anisotropyVector.y, - anisotropyVector.y, anisotropyVector.x );
		vec3 anisotropyPolar = texture2D( anisotropyMap, vAnisotropyMapUv ).rgb;
		vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;
	#else
		vec2 anisotropyV = anisotropyVector;
	#endif
	material.anisotropy = length( anisotropyV );
	if( material.anisotropy == 0.0 ) {
		anisotropyV = vec2( 1.0, 0.0 );
	} else {
		anisotropyV /= material.anisotropy;
		material.anisotropy = saturate( material.anisotropy );
	}
	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );
	material.anisotropyT = tbn[ 0 ] * anisotropyV.x + tbn[ 1 ] * anisotropyV.y;
	material.anisotropyB = tbn[ 1 ] * anisotropyV.x - tbn[ 0 ] * anisotropyV.y;
#endif`,lights_physical_pars_fragment:`uniform sampler2D dfgLUT;
struct PhysicalMaterial {
	vec3 diffuseColor;
	vec3 diffuseContribution;
	vec3 specularColor;
	vec3 specularColorBlended;
	float roughness;
	float metalness;
	float specularF90;
	float dispersion;
	vec2 dfg;
	vec3 multiScatteringCompensation;
	#ifdef USE_DIFFUSE_ROUGHNESS
		float diffuseRoughness;
	#endif
	#ifdef USE_RETROREFLECTION
		float retroreflectivity;
	#endif
	#ifdef USE_CLEARCOAT
		float clearcoat;
		float clearcoatRoughness;
		vec3 clearcoatF0;
		float clearcoatF90;
	#endif
	#ifdef USE_IRIDESCENCE
		float iridescence;
		float iridescenceIOR;
		float iridescenceThickness;
		vec3 iridescenceFresnel;
		vec3 iridescenceF0Dielectric;
		vec3 iridescenceF0Metallic;
	#endif
	#ifdef USE_SHEEN
		vec3 sheenColor;
		float sheenRoughness;
	#endif
	#ifdef IOR
		float ior;
	#endif
	#ifdef USE_TRANSMISSION
		float transmission;
		float transmissionAlpha;
		float thickness;
		float attenuationDistance;
		vec3 attenuationColor;
	#endif
	#ifdef USE_ANISOTROPY
		float anisotropy;
		float alphaT;
		vec3 anisotropyT;
		vec3 anisotropyB;
	#endif
};
vec3 clearcoatSpecularDirect = vec3( 0.0 );
vec3 clearcoatSpecularIndirect = vec3( 0.0 );
vec3 sheenSpecularDirect = vec3( 0.0 );
vec3 sheenSpecularIndirect = vec3(0.0 );
vec3 Schlick_to_F0( const in vec3 f, const in float f90, const in float dotVH ) {
    float x = clamp( 1.0 - dotVH, 0.0, 1.0 );
    float x2 = x * x;
    float x5 = clamp( x * x2 * x2, 0.0, 0.9999 );
    return ( f - vec3( f90 ) * x5 ) / ( 1.0 - x5 );
}
#ifdef USE_DIFFUSE_ROUGHNESS
	const float EON_EPSILON = 1e-7;
	float FON_DirectionalAlbedo( const in float mu, const in float roughness, const in float A ) {
		float muComp = 1.0 - mu;
		float gOverPi = muComp * ( 0.0571085289 + muComp * ( 0.491881867 + muComp * ( - 0.332181442 + muComp * 0.0714429953 ) ) );
		return A * ( 1.0 + roughness * gOverPi );
	}
	vec3 BRDF_EON( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 diffuseColor, const in float roughness ) {
		vec3 rho = saturate( diffuseColor );
		if ( roughness <= EON_EPSILON ) return BRDF_Lambert( rho );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float s = dot( lightDir, viewDir ) - dotNL * dotNV;
		float sOverT = ( s > 0.0 ) ? s / max( max( dotNL, dotNV ), EON_EPSILON ) : s;
		float A = 1.0 / ( 1.0 + ( 0.5 - 2.0 / ( 3.0 * PI ) ) * roughness );
		vec3 singleScatter = rho * RECIPROCAL_PI * A * ( 1.0 + roughness * sOverT );
		float averageAlbedo = A * ( 1.0 + ( 2.0 / 3.0 - 28.0 / ( 15.0 * PI ) ) * roughness );
		float albedoV = FON_DirectionalAlbedo( dotNV, roughness, A );
		float albedoL = FON_DirectionalAlbedo( dotNL, roughness, A );
		vec3 rhoMultiScatter = rho * rho * averageAlbedo / max( vec3( EON_EPSILON ), vec3( 1.0 ) - rho * ( 1.0 - averageAlbedo ) );
		vec3 multiScatter = rhoMultiScatter * RECIPROCAL_PI
			* max( EON_EPSILON, 1.0 - albedoV )
			* max( EON_EPSILON, 1.0 - albedoL )
			/ max( EON_EPSILON, 1.0 - averageAlbedo );
		return singleScatter + multiScatter;
	}
	vec3 EON_DirectionalAlbedo( const in vec3 diffuseColor, const in float roughness, const in float dotNV ) {
		vec3 rho = saturate( diffuseColor );
		if ( roughness <= EON_EPSILON ) return rho;
		float A = 1.0 / ( 1.0 + ( 0.5 - 2.0 / ( 3.0 * PI ) ) * roughness );
		float directionalAlbedo = FON_DirectionalAlbedo( dotNV, roughness, A );
		float averageAlbedo = A * ( 1.0 + ( 2.0 / 3.0 - 28.0 / ( 15.0 * PI ) ) * roughness );
		vec3 rhoMultiScatter = rho * rho * averageAlbedo / max( vec3( EON_EPSILON ), vec3( 1.0 ) - rho * ( 1.0 - averageAlbedo ) );
		return rho * directionalAlbedo + rhoMultiScatter * ( 1.0 - directionalAlbedo );
	}
#endif
float V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {
	float a2 = pow2( alpha );
	float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );
	float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );
	return 0.5 / max( gv + gl, EPSILON );
}
float D_GGX( const in float alpha, const in float dotNH ) {
	float a2 = pow2( alpha );
	float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;
	return RECIPROCAL_PI * a2 / pow2( denom );
}
#ifdef USE_ANISOTROPY
	float V_GGX_SmithCorrelated_Anisotropic( const in float alphaT, const in float alphaB, const in float dotTV, const in float dotBV, const in float dotTL, const in float dotBL, const in float dotNV, const in float dotNL ) {
		float gv = dotNL * length( vec3( alphaT * dotTV, alphaB * dotBV, dotNV ) );
		float gl = dotNV * length( vec3( alphaT * dotTL, alphaB * dotBL, dotNL ) );
		return 0.5 / max( gv + gl, EPSILON );
	}
	float D_GGX_Anisotropic( const in float alphaT, const in float alphaB, const in float dotNH, const in float dotTH, const in float dotBH ) {
		float a2 = alphaT * alphaB;
		highp vec3 v = vec3( alphaB * dotTH, alphaT * dotBH, a2 * dotNH );
		highp float v2 = dot( v, v );
		float w2 = a2 / v2;
		return RECIPROCAL_PI * a2 * pow2 ( w2 );
	}
#endif
#ifdef USE_CLEARCOAT
	vec3 BRDF_GGX_Clearcoat( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material) {
		vec3 f0 = material.clearcoatF0;
		float f90 = material.clearcoatF90;
		float roughness = max( material.clearcoatRoughness, 0.045 );
		float alpha = pow2( roughness );
		vec3 halfDir = normalize( lightDir + viewDir );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float dotNH = saturate( dot( normal, halfDir ) );
		float dotVH = saturate( dot( viewDir, halfDir ) );
		vec3 F = F_Schlick( f0, f90, dotVH );
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
		return F * ( V * D );
	}
#endif
vec3 BRDF_GGX( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {
	vec3 f0 = material.specularColorBlended;
	float f90 = material.specularF90;
	float roughness = max( material.roughness, 0.045 );
	float alpha = pow2( roughness );
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( f0, f90, dotVH );
	#ifdef USE_IRIDESCENCE
		F = mix( F, material.iridescenceFresnel, material.iridescence );
	#endif
	#ifdef USE_ANISOTROPY
		float dotTL = dot( material.anisotropyT, lightDir );
		float dotTV = dot( material.anisotropyT, viewDir );
		float dotTH = dot( material.anisotropyT, halfDir );
		float dotBL = dot( material.anisotropyB, lightDir );
		float dotBV = dot( material.anisotropyB, viewDir );
		float dotBH = dot( material.anisotropyB, halfDir );
		float alphaT = max( material.alphaT, alpha );
		float V = V_GGX_SmithCorrelated_Anisotropic( alphaT, alpha, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL );
		float D = D_GGX_Anisotropic( alphaT, alpha, dotNH, dotTH, dotBH );
	#else
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
	#endif
	return F * ( V * D );
}
vec2 LTC_Uv( const in vec3 N, const in vec3 V, const in float roughness ) {
	const float LUT_SIZE = 64.0;
	const float LUT_SCALE = ( LUT_SIZE - 1.0 ) / LUT_SIZE;
	const float LUT_BIAS = 0.5 / LUT_SIZE;
	float dotNV = saturate( dot( N, V ) );
	vec2 uv = vec2( roughness, sqrt( 1.0 - dotNV ) );
	uv = uv * LUT_SCALE + LUT_BIAS;
	return uv;
}
float LTC_ClippedSphereFormFactor( const in vec3 f ) {
	float l = length( f );
	return max( ( l * l + f.z ) / ( l + 1.0 ), 0.0 );
}
vec3 LTC_EdgeVectorFormFactor( const in vec3 v1, const in vec3 v2 ) {
	float x = dot( v1, v2 );
	float y = abs( x );
	float a = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;
	float b = 3.4175940 + ( 4.1616724 + y ) * y;
	float v = a / b;
	float theta_sintheta = ( x > 0.0 ) ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;
	return cross( v1, v2 ) * theta_sintheta;
}
vec3 LTC_Evaluate( const in vec3 N, const in vec3 V, const in vec3 P, const in mat3 mInv, const in vec3 rectCoords[ 4 ] ) {
	vec3 v1 = rectCoords[ 1 ] - rectCoords[ 0 ];
	vec3 v2 = rectCoords[ 3 ] - rectCoords[ 0 ];
	vec3 lightNormal = cross( v1, v2 );
	if( dot( lightNormal, P - rectCoords[ 0 ] ) < 0.0 ) return vec3( 0.0 );
	vec3 T1, T2;
	T1 = normalize( V - N * dot( V, N ) );
	T2 = - cross( N, T1 );
	mat3 mat = mInv * transpose( mat3( T1, T2, N ) );
	vec3 coords[ 4 ];
	coords[ 0 ] = mat * ( rectCoords[ 0 ] - P );
	coords[ 1 ] = mat * ( rectCoords[ 1 ] - P );
	coords[ 2 ] = mat * ( rectCoords[ 2 ] - P );
	coords[ 3 ] = mat * ( rectCoords[ 3 ] - P );
	coords[ 0 ] = normalize( coords[ 0 ] );
	coords[ 1 ] = normalize( coords[ 1 ] );
	coords[ 2 ] = normalize( coords[ 2 ] );
	coords[ 3 ] = normalize( coords[ 3 ] );
	vec3 vectorFormFactor = vec3( 0.0 );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 0 ], coords[ 1 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 1 ], coords[ 2 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 2 ], coords[ 3 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 3 ], coords[ 0 ] );
	float result = LTC_ClippedSphereFormFactor( vectorFormFactor );
	return vec3( result );
}
#if defined( USE_SHEEN )
float D_Charlie( float roughness, float dotNH ) {
	float alpha = pow2( roughness );
	float invAlpha = 1.0 / alpha;
	float cos2h = dotNH * dotNH;
	float sin2h = max( 1.0 - cos2h, 0.0078125 );
	return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );
}
float V_Neubelt( float dotNV, float dotNL ) {
	return saturate( 1.0 / ( 4.0 * ( dotNL + dotNV - dotNL * dotNV ) ) );
}
vec3 BRDF_Sheen( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, vec3 sheenColor, const in float sheenRoughness ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float D = D_Charlie( sheenRoughness, dotNH );
	float V = V_Neubelt( dotNV, dotNL );
	return sheenColor * ( D * V );
}
#endif
float IBLSheenBRDF( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	float r2 = roughness * roughness;
	float rInv = 1.0 / ( roughness + 0.1 );
	float a = -1.9362 + 1.0678 * roughness + 0.4573 * r2 - 0.8469 * rInv;
	float b = -0.6014 + 0.5538 * roughness - 0.4670 * r2 - 0.1255 * rInv;
	float DG = exp( a * dotNV + b );
	return saturate( DG );
}
vec3 EnvironmentBRDF( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	vec2 fab = texture2D( dfgLUT, vec2( roughness, dotNV ) ).rg;
	return specularColor * fab.x + specularF90 * fab.y;
}
#ifdef USE_IRIDESCENCE
void computeMultiscatteringIridescence( const in vec2 fab, const in vec3 specularColor, const in float specularF90, const in float iridescence, const in vec3 iridescenceF0, inout vec3 singleScatter, inout vec3 multiScatter ) {
#else
void computeMultiscattering( const in vec2 fab, const in vec3 specularColor, const in float specularF90, inout vec3 singleScatter, inout vec3 multiScatter ) {
#endif
	#ifdef USE_IRIDESCENCE
		vec3 Fr = mix( specularColor, iridescenceF0, iridescence );
	#else
		vec3 Fr = specularColor;
	#endif
	vec3 FssEss = Fr * fab.x + specularF90 * fab.y;
	float Ess = fab.x + fab.y;
	float Ems = 1.0 - Ess;
	vec3 Favg = Fr + ( 1.0 - Fr ) * 0.047619;	vec3 Fms = FssEss * Favg / ( 1.0 - Ems * Favg );
	singleScatter += FssEss;
	multiScatter += Fms * Ems;
}
#if NUM_RECT_AREA_LIGHTS > 0
	void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
		vec3 normal = geometryNormal;
		vec3 viewDir = geometryViewDir;
		vec3 position = geometryPosition;
		vec3 lightPos = rectAreaLight.position;
		vec3 halfWidth = rectAreaLight.halfWidth;
		vec3 halfHeight = rectAreaLight.halfHeight;
		vec3 lightColor = rectAreaLight.color;
		float roughness = material.roughness;
		vec3 rectCoords[ 4 ];
		rectCoords[ 0 ] = lightPos + halfWidth - halfHeight;		rectCoords[ 1 ] = lightPos - halfWidth - halfHeight;
		rectCoords[ 2 ] = lightPos - halfWidth + halfHeight;
		rectCoords[ 3 ] = lightPos + halfWidth + halfHeight;
		vec2 uv = LTC_Uv( normal, viewDir, roughness );
		vec4 t1 = texture2D( ltc_1, uv );
		vec4 t2 = texture2D( ltc_2, uv );
		mat3 mInv = mat3(
			vec3( t1.x, 0, t1.y ),
			vec3(    0, 1,    0 ),
			vec3( t1.z, 0, t1.w )
		);
		vec3 fresnel = ( material.specularColorBlended * t2.x + ( material.specularF90 - material.specularColorBlended ) * t2.y );
		reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );
		reflectedLight.directDiffuse += lightColor * material.diffuseContribution * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );
		#ifdef USE_CLEARCOAT
			vec3 Ncc = geometryClearcoatNormal;
			vec2 uvClearcoat = LTC_Uv( Ncc, viewDir, material.clearcoatRoughness );
			vec4 t1Clearcoat = texture2D( ltc_1, uvClearcoat );
			vec4 t2Clearcoat = texture2D( ltc_2, uvClearcoat );
			mat3 mInvClearcoat = mat3(
				vec3( t1Clearcoat.x, 0, t1Clearcoat.y ),
				vec3(             0, 1,             0 ),
				vec3( t1Clearcoat.z, 0, t1Clearcoat.w )
			);
			vec3 fresnelClearcoat = material.clearcoatF0 * t2Clearcoat.x + ( material.clearcoatF90 - material.clearcoatF0 ) * t2Clearcoat.y;
			clearcoatSpecularDirect += lightColor * fresnelClearcoat * LTC_Evaluate( Ncc, viewDir, position, mInvClearcoat, rectCoords );
		#endif
	}
#endif
void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	#ifdef USE_CLEARCOAT
		float dotNLcc = saturate( dot( geometryClearcoatNormal, directLight.direction ) );
		vec3 ccIrradiance = dotNLcc * directLight.color;
		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );
	#endif
	#ifdef USE_SHEEN
 
 		sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );
 
 		float sheenAlbedoV = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
 		float sheenAlbedoL = IBLSheenBRDF( geometryNormal, directLight.direction, material.sheenRoughness );
 
 		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * max( sheenAlbedoV, sheenAlbedoL );
 
 		irradiance *= sheenEnergyComp;
 
 	#endif
	vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
	#ifdef USE_RETROREFLECTION
		vec3 retroViewDir = reflect( - geometryViewDir, geometryNormal );
		vec3 retroSpecularBRDF = BRDF_GGX( directLight.direction, retroViewDir, geometryNormal, material );
		specularBRDF = mix( specularBRDF, retroSpecularBRDF, saturate( material.retroreflectivity ) );
	#endif
	reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;
	vec3 halfDir = normalize( directLight.direction + geometryViewDir );
	float dotVH = saturate( dot( geometryViewDir, halfDir ) );
	vec3 F = F_Schlick( material.specularColor, material.specularF90, dotVH );
	#ifdef USE_RETROREFLECTION
		vec3 retroHalfDir = normalize( directLight.direction + retroViewDir );
		float dotRetroVH = saturate( dot( retroViewDir, retroHalfDir ) );
		vec3 retroF = F_Schlick( material.specularColor, material.specularF90, dotRetroVH );
		F = mix( F, retroF, saturate( material.retroreflectivity ) );
	#endif
	#ifdef USE_DIFFUSE_ROUGHNESS
		vec3 diffuseBRDF = BRDF_EON( directLight.direction, geometryViewDir, geometryNormal, material.diffuseColor, material.diffuseRoughness ) * ( 1.0 - material.metalness );
	#else
		vec3 diffuseBRDF = BRDF_Lambert( material.diffuseContribution );
	#endif
	reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );
}
void RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 singleScattering = vec3( 0.0 );
	vec3 multiScattering = vec3( 0.0 );
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( material.dfg, material.specularColor, material.specularF90, material.iridescence, material.iridescenceF0Dielectric, singleScattering, multiScattering );
	#else
		computeMultiscattering( material.dfg, material.specularColor, material.specularF90, singleScattering, multiScattering );
	#endif
	#ifdef USE_DIFFUSE_ROUGHNESS
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		vec3 diffuseAlbedo = EON_DirectionalAlbedo( material.diffuseColor, material.diffuseRoughness, dotNV ) * ( 1.0 - material.metalness );
		vec3 diffuse = irradiance * RECIPROCAL_PI * diffuseAlbedo * ( 1.0 - singleScattering - multiScattering );
	#else
		vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );
	#endif
	#ifdef USE_SHEEN
		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
		sheenSpecularIndirect += irradiance * material.sheenColor * sheenAlbedo * RECIPROCAL_PI;
		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;
		diffuse *= sheenEnergyComp;
	#endif
	reflectedLight.indirectDiffuse += diffuse;
}
void RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
	#ifdef USE_CLEARCOAT
		clearcoatSpecularIndirect += clearcoatRadiance * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularIndirect += irradiance * material.sheenColor * IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness ) * RECIPROCAL_PI;
 	#endif
	vec3 singleScatteringDielectric = vec3( 0.0 );
	vec3 multiScatteringDielectric = vec3( 0.0 );
	vec3 singleScatteringMetallic = vec3( 0.0 );
	vec3 multiScatteringMetallic = vec3( 0.0 );
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( material.dfg, material.specularColor, material.specularF90, material.iridescence, material.iridescenceF0Dielectric, singleScatteringDielectric, multiScatteringDielectric );
		computeMultiscatteringIridescence( material.dfg, material.diffuseColor, material.specularF90, material.iridescence, material.iridescenceF0Metallic, singleScatteringMetallic, multiScatteringMetallic );
	#else
		computeMultiscattering( material.dfg, material.specularColor, material.specularF90, singleScatteringDielectric, multiScatteringDielectric );
		computeMultiscattering( material.dfg, material.diffuseColor, material.specularF90, singleScatteringMetallic, multiScatteringMetallic );
	#endif
	vec3 singleScattering = mix( singleScatteringDielectric, singleScatteringMetallic, material.metalness );
	vec3 multiScattering = mix( multiScatteringDielectric, multiScatteringMetallic, material.metalness );
	vec3 totalScatteringDielectric = singleScatteringDielectric + multiScatteringDielectric;
	#ifdef USE_DIFFUSE_ROUGHNESS
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		vec3 diffuse = EON_DirectionalAlbedo( material.diffuseColor, material.diffuseRoughness, dotNV ) * ( 1.0 - material.metalness ) * ( 1.0 - totalScatteringDielectric );
	#else
		vec3 diffuse = material.diffuseContribution * ( 1.0 - totalScatteringDielectric );
	#endif
	vec3 cosineWeightedIrradiance = irradiance * RECIPROCAL_PI;
	vec3 indirectSpecular = radiance * singleScattering;
	indirectSpecular += multiScattering * cosineWeightedIrradiance;
	vec3 indirectDiffuse = diffuse * cosineWeightedIrradiance;
	#ifdef USE_SHEEN
		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;
		indirectSpecular *= sheenEnergyComp;
		indirectDiffuse *= sheenEnergyComp;
	#endif
	reflectedLight.indirectSpecular += indirectSpecular;
	reflectedLight.indirectDiffuse += indirectDiffuse;
}
#define RE_Direct				RE_Direct_Physical
#define RE_Direct_RectArea		RE_Direct_RectArea_Physical
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Physical
#define RE_IndirectSpecular		RE_IndirectSpecular_Physical
float computeSpecularOcclusion( const in float dotNV, const in float ambientOcclusion, const in float roughness ) {
	return saturate( pow( dotNV + ambientOcclusion, exp2( - 16.0 * roughness - 1.0 ) ) - 1.0 + ambientOcclusion );
}`,lights_fragment_begin:`
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
vec3 geometryClearcoatNormal = vec3( 0.0 );
#ifdef USE_CLEARCOAT
	geometryClearcoatNormal = clearcoatNormal;
#endif
#ifdef USE_IRIDESCENCE
	float dotNVi = saturate( dot( normal, geometryViewDir ) );
	if ( material.iridescenceThickness == 0.0 ) {
		material.iridescence = 0.0;
	} else {
		material.iridescence = saturate( material.iridescence );
	}
	if ( material.iridescence > 0.0 ) {
		vec3 iridescenceFresnelDielectric = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );
		vec3 iridescenceFresnelMetallic = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.diffuseColor );
		material.iridescenceFresnel = mix( iridescenceFresnelDielectric, iridescenceFresnelMetallic, material.metalness );
		material.iridescenceF0Dielectric = Schlick_to_F0( iridescenceFresnelDielectric, 1.0, dotNVi );
		material.iridescenceF0Metallic = Schlick_to_F0( iridescenceFresnelMetallic, 1.0, dotNVi );
	}
#endif
#ifdef STANDARD
	float dotNVms = saturate( dot( geometryNormal, geometryViewDir ) );
	material.dfg = texture2D( dfgLUT, vec2( material.roughness, dotNVms ) ).rg;
	#if ( NUM_SUN_LIGHTS > 0 || NUM_DIR_LIGHTS > 0 || NUM_POINT_LIGHTS > 0 || NUM_SPOT_LIGHTS > 0 )
		float EssMs = material.dfg.x + material.dfg.y;
		material.multiScatteringCompensation = 1.0 + material.specularColorBlended * ( 1.0 / EssMs - 1.0 );
	#endif
#endif
IncidentLight directLight;
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		pointLight = pointLights[ i ];
		getPointLightInfo( pointLight, geometryPosition, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS ) && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )
		pointLightShadow = pointLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowIntensity, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif
		#undef SPOT_LIGHT_MAP_INDEX
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )
	SunLight sunLight;
	#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
	SunLightShadow sunLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SUN_LIGHTS; i ++ ) {
		sunLight = sunLights[ i ];
		getSunLightInfo( sunLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SUN_LIGHT_SHADOWS )
		sunLightShadow = sunLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	RectAreaLight rectAreaLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if defined( RE_IndirectDiffuse )
	vec3 iblIrradiance = vec3( 0.0 );
	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if defined( USE_LIGHT_PROBES )
		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );
	#endif
	#if ( NUM_HEMI_LIGHTS > 0 )
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_LIGHT_PROBE_GRIDS > 0
		vec3 probeWorldPos = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
		vec3 probeWorldNormal = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
		int probeGrid = - 1;
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_LIGHT_PROBE_GRIDS; i ++ ) {
			if ( isInsideLightProbeGrid( probeWorldPos, probeWorldNormal, probesMin[ i ], probesMax[ i ], probesResolution[ i ] ) ) probeGrid = UNROLLED_LOOP_INDEX;
		}
		#pragma unroll_loop_end
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_LIGHT_PROBE_GRIDS; i ++ ) {
			if ( probeGrid == UNROLLED_LOOP_INDEX ) irradiance += getLightProbeGridIrradiance( probesSH[ i ], probesMin[ i ], probesMax[ i ], probesResolution[ i ], probeWorldPos, probeWorldNormal );
		}
		#pragma unroll_loop_end
	#endif
#endif
#if defined( RE_IndirectSpecular )
	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );
#endif`,lights_fragment_maps:`#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
		irradiance += lightMapIrradiance;
	#endif
	#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
		#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG )
			iblIrradiance += getIBLIrradiance( geometryNormal );
		#endif
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		vec3 iblRadiance = getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
	#ifdef USE_RETROREFLECTION
		#ifdef USE_ANISOTROPY
			vec3 retroIBLRadiance = getIBLAnisotropyRetroRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
		#else
			vec3 retroIBLRadiance = getIBLRetroRadiance( geometryViewDir, geometryNormal, material.roughness );
		#endif
		iblRadiance = mix( iblRadiance, retroIBLRadiance, saturate( material.retroreflectivity ) );
	#endif
	radiance += iblRadiance;
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif`,lights_fragment_end:`#if defined( RE_IndirectDiffuse )
	#if defined( LAMBERT ) || defined( PHONG )
		irradiance += iblIrradiance;
	#endif
	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
#if defined( RE_IndirectSpecular )
	RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif`,lightprobes_pars_fragment:`#if NUM_LIGHT_PROBE_GRIDS > 0
uniform highp sampler3D probesSH[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMin[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMax[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesResolution[ NUM_LIGHT_PROBE_GRIDS ];
bool isInsideLightProbeGrid( vec3 worldPos, vec3 worldNormal, vec3 probesMin, vec3 probesMax, vec3 probesResolution ) {
	vec3 spacing = ( probesMax - probesMin ) / probesResolution;
	vec3 samplePos = worldPos + worldNormal * spacing * 0.5;
	vec3 margin = spacing * 0.01;
	return all( greaterThanEqual( samplePos, probesMin - margin ) ) && all( lessThanEqual( samplePos, probesMax + margin ) );
}
vec3 getLightProbeGridIrradiance( highp sampler3D probesSH, vec3 probesMin, vec3 probesMax, vec3 probesResolution, vec3 worldPos, vec3 worldNormal ) {
	vec3 res = probesResolution;
	vec3 gridRange = probesMax - probesMin;
	vec3 probeSpacing = gridRange / res;
	vec3 samplePos = worldPos + worldNormal * probeSpacing * 0.5;
	vec3 uvw = clamp( ( samplePos - probesMin ) / gridRange, 0.5 / res, 1.0 - 0.5 / res );
	float nz          = res.z;
	float paddedSlices = nz + 2.0;
	float atlasDepth  = 7.0 * paddedSlices;
	float uvZBase     = uvw.z * nz + 1.0;
	vec4 s0 = texture( probesSH, vec3( uvw.xy, ( uvZBase                       ) / atlasDepth ) );
	vec4 s1 = texture( probesSH, vec3( uvw.xy, ( uvZBase +       paddedSlices   ) / atlasDepth ) );
	vec4 s2 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 2.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s3 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 3.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s4 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 4.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s5 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 5.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s6 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 6.0 * paddedSlices   ) / atlasDepth ) );
	vec3 c0 = s0.xyz;
	vec3 c1 = vec3( s0.w, s1.xy );
	vec3 c2 = vec3( s1.zw, s2.x );
	vec3 c3 = s2.yzw;
	vec3 c4 = s3.xyz;
	vec3 c5 = vec3( s3.w, s4.xy );
	vec3 c6 = vec3( s4.zw, s5.x );
	vec3 c7 = s5.yzw;
	vec3 c8 = s6.xyz;
	float x = worldNormal.x, y = worldNormal.y, z = worldNormal.z;
	vec3 result = c0 * 0.886227;
	result += c1 * 2.0 * 0.511664 * y;
	result += c2 * 2.0 * 0.511664 * z;
	result += c3 * 2.0 * 0.511664 * x;
	result += c4 * 2.0 * 0.429043 * x * y;
	result += c5 * 2.0 * 0.429043 * y * z;
	result += c6 * ( 0.743125 * z * z - 0.247708 );
	result += c7 * 2.0 * 0.429043 * x * z;
	result += c8 * 0.429043 * ( x * x - y * y );
	return max( result, vec3( 0.0 ) );
}
#endif`,logdepthbuf_fragment:`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;
#endif`,logdepthbuf_pars_fragment:`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	uniform float logDepthBufFC;
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,logdepthbuf_pars_vertex:`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,logdepthbuf_vertex:`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	vFragDepth = 1.0 + gl_Position.w;
	vIsPerspective = float( isPerspectiveMatrix( projectionMatrix ) );
#endif`,map_fragment:`#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`,map_pars_fragment:`#ifdef USE_MAP
	uniform sampler2D map;
#endif`,map_particle_fragment:`#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
	#if defined( USE_POINTS_UV )
		vec2 uv = vUv;
	#else
		vec2 uv = ( uvTransform * vec3( gl_PointCoord.x, 1.0 - gl_PointCoord.y, 1 ) ).xy;
	#endif
#endif
#ifdef USE_MAP
	diffuseColor *= texture2D( map, uv );
#endif
#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, uv ).g;
#endif`,map_particle_pars_fragment:`#if defined( USE_POINTS_UV )
	varying vec2 vUv;
#else
	#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
		uniform mat3 uvTransform;
	#endif
#endif
#ifdef USE_MAP
	uniform sampler2D map;
#endif
#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,metalnessmap_fragment:`float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
	metalnessFactor *= texelMetalness.b;
#endif`,metalnessmap_pars_fragment:`#ifdef USE_METALNESSMAP
	uniform sampler2D metalnessMap;
#endif`,morphinstance_vertex:`#ifdef USE_INSTANCING_MORPH
	float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	float morphTargetBaseInfluence = texelFetch( morphTexture, ivec2( 0, gl_InstanceID ), 0 ).r;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		morphTargetInfluences[i] =  texelFetch( morphTexture, ivec2( i + 1, gl_InstanceID ), 0 ).r;
	}
#endif`,morphcolor_vertex:`#if defined( USE_MORPHCOLORS )
	#if defined( USE_COLOR_ALPHA )
		vColor *= morphTargetBaseInfluence;
	#elif defined( USE_COLOR )
		vColor.rgb *= morphTargetBaseInfluence;
	#endif
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		#if defined( USE_COLOR_ALPHA )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ) * morphTargetInfluences[ i ];
		#elif defined( USE_COLOR )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor.rgb += getMorph( gl_VertexID, i, 2 ).rgb * morphTargetInfluences[ i ];
		#endif
	}
#endif`,morphnormal_vertex:`#ifdef USE_MORPHNORMALS
	objectNormal *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) objectNormal += getMorph( gl_VertexID, i, 1 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,morphtarget_pars_vertex:`#ifdef USE_MORPHTARGETS
	#ifndef USE_INSTANCING_MORPH
		uniform float morphTargetBaseInfluence;
		uniform float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	#endif
	uniform sampler2DArray morphTargetsTexture;
	uniform ivec2 morphTargetsTextureSize;
	vec4 getMorph( const in int vertexIndex, const in int morphTargetIndex, const in int offset ) {
		int texelIndex = vertexIndex * MORPHTARGETS_TEXTURE_STRIDE + offset;
		int y = texelIndex / morphTargetsTextureSize.x;
		int x = texelIndex - y * morphTargetsTextureSize.x;
		ivec3 morphUV = ivec3( x, y, morphTargetIndex );
		return texelFetch( morphTargetsTexture, morphUV, 0 );
	}
#endif`,morphtarget_vertex:`#ifdef USE_MORPHTARGETS
	transformed *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) transformed += getMorph( gl_VertexID, i, 0 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,normal_fragment_begin:`float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#ifdef FLAT_SHADED
	vec3 fdx = dFdx( vViewPosition );
	vec3 fdy = dFdy( vViewPosition );
	vec3 normal = normalize( cross( fdx, fdy ) );
#else
	vec3 normal = normalize( vNormal );
	#ifdef DOUBLE_SIDED
		normal *= faceDirection;
	#endif
#endif
#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )
	#ifdef USE_TANGENT
		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn = getTangentFrame( - vViewPosition, normal,
		#if defined( USE_NORMALMAP )
			vNormalMapUv
		#elif defined( USE_CLEARCOAT_NORMALMAP )
			vClearcoatNormalMapUv
		#else
			vUv
		#endif
		);
	#endif
	#ifdef DOUBLE_SIDED
		tbn[0] *= faceDirection;
		tbn[1] *= faceDirection;
	#endif
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	#ifdef USE_TANGENT
		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );
	#endif
	#ifdef DOUBLE_SIDED
		tbn2[0] *= faceDirection;
		tbn2[1] *= faceDirection;
	#endif
#endif
vec3 nonPerturbedNormal = normal;`,normal_fragment_maps:`#ifdef USE_NORMALMAP_OBJECTSPACE
	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#ifdef FLIP_SIDED
		normal = - normal;
	#endif
	#ifdef DOUBLE_SIDED
		normal = normal * faceDirection;
	#endif
	normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#if defined( USE_PACKED_NORMALMAP )
		mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
	#endif
	mapN.xy *= normalScale;
	normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,normal_pars_fragment:`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,normal_pars_vertex:`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,normal_vertex:`#ifndef FLAT_SHADED
	vNormal = normalize( transformedNormal );
	#ifdef USE_TANGENT
		vTangent = normalize( transformedTangent );
		vBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );
		#ifdef FLIP_SIDED
			vBitangent = - vBitangent;
		#endif
	#endif
#endif`,normalmap_pars_fragment:`#ifdef USE_NORMALMAP
	uniform sampler2D normalMap;
	uniform vec2 normalScale;
#endif
#ifdef USE_NORMALMAP_OBJECTSPACE
	uniform mat3 normalMatrix;
#endif
#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )
	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {
		vec3 q0 = dFdx( eye_pos.xyz );
		vec3 q1 = dFdy( eye_pos.xyz );
		vec2 st0 = dFdx( uv.st );
		vec2 st1 = dFdy( uv.st );
		vec3 N = surf_norm;
		vec3 q1perp = cross( q1, N );
		vec3 q0perp = cross( N, q0 );
		vec3 T = q1perp * st0.x + q0perp * st1.x;
		vec3 B = q1perp * st0.y + q0perp * st1.y;
		float det = max( dot( T, T ), dot( B, B ) );
		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );
		return mat3( T * scale, B * scale, N );
	}
#endif`,clearcoat_normal_fragment_begin:`#ifdef USE_CLEARCOAT
	vec3 clearcoatNormal = nonPerturbedNormal;
#endif`,clearcoat_normal_fragment_maps:`#ifdef USE_CLEARCOAT_NORMALMAP
	vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;
	clearcoatMapN.xy *= clearcoatNormalScale;
	clearcoatNormal = normalize( tbn2 * clearcoatMapN );
#endif`,clearcoat_pars_fragment:`#ifdef USE_CLEARCOATMAP
	uniform sampler2D clearcoatMap;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform sampler2D clearcoatNormalMap;
	uniform vec2 clearcoatNormalScale;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform sampler2D clearcoatRoughnessMap;
#endif`,iridescence_pars_fragment:`#ifdef USE_IRIDESCENCEMAP
	uniform sampler2D iridescenceMap;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform sampler2D iridescenceThicknessMap;
#endif`,opaque_fragment:`#ifdef OPAQUE
diffuseColor.a = 1.0;
#endif
#ifdef USE_TRANSMISSION
diffuseColor.a *= material.transmissionAlpha;
#endif
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`,packing:`vec3 packNormalToRGB( const in vec3 normal ) {
	return normalize( normal ) * 0.5 + 0.5;
}
vec3 unpackRGBToNormal( const in vec3 rgb ) {
	return 2.0 * rgb.xyz - 1.0;
}
const float PackUpscale = 256. / 255.;const float UnpackDownscale = 255. / 256.;const float ShiftRight8 = 1. / 256.;
const float Inv255 = 1. / 255.;
const vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );
const vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );
const vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );
const vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );
vec4 packDepthToRGBA( const in float v ) {
	if( v <= 0.0 )
		return vec4( 0., 0., 0., 0. );
	if( v >= 1.0 )
		return vec4( 1., 1., 1., 1. );
	float vuf;
	float af = modf( v * PackFactors.a, vuf );
	float bf = modf( vuf * ShiftRight8, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );
}
vec3 packDepthToRGB( const in float v ) {
	if( v <= 0.0 )
		return vec3( 0., 0., 0. );
	if( v >= 1.0 )
		return vec3( 1., 1., 1. );
	float vuf;
	float bf = modf( v * PackFactors.b, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec3( vuf * Inv255, gf * PackUpscale, bf );
}
vec2 packDepthToRG( const in float v ) {
	if( v <= 0.0 )
		return vec2( 0., 0. );
	if( v >= 1.0 )
		return vec2( 1., 1. );
	float vuf;
	float gf = modf( v * 256., vuf );
	return vec2( vuf * Inv255, gf );
}
float unpackRGBAToDepth( const in vec4 v ) {
	return dot( v, UnpackFactors4 );
}
float unpackRGBToDepth( const in vec3 v ) {
	return dot( v, UnpackFactors3 );
}
float unpackRGToDepth( const in vec2 v ) {
	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;
}
vec4 pack2HalfToRGBA( const in vec2 v ) {
	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );
	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );
}
vec2 unpackRGBATo2Half( const in vec4 v ) {
	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );
}
float viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {
	return ( viewZ + near ) / ( near - far );
}
float orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {
	#ifdef USE_REVERSED_DEPTH_BUFFER
	
		return depth * ( far - near ) - far;
	#else
		return depth * ( near - far ) - near;
	#endif
}
float viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {
	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );
}
float perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {
	
	#ifdef USE_REVERSED_DEPTH_BUFFER
		return ( near * far ) / ( ( near - far ) * depth - near );
	#else
		return ( near * far ) / ( ( far - near ) * depth - far );
	#endif
}`,premultiplied_alpha_fragment:`#ifdef PREMULTIPLIED_ALPHA
	gl_FragColor.rgb *= gl_FragColor.a;
#endif`,project_vertex:`vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,dithering_fragment:`#ifdef DITHERING
	gl_FragColor.rgb = dithering( gl_FragColor.rgb );
#endif`,dithering_pars_fragment:`#ifdef DITHERING
	vec3 dithering( vec3 color ) {
		float grid_position = rand( gl_FragCoord.xy );
		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );
		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );
		return color + dither_shift_RGB;
	}
#endif`,roughnessmap_fragment:`float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
	roughnessFactor *= texelRoughness.g;
#endif`,roughnessmap_pars_fragment:`#ifdef USE_ROUGHNESSMAP
	uniform sampler2D roughnessMap;
#endif`,shadowmap_pars_fragment:`#if NUM_SPOT_LIGHT_COORDS > 0
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#if NUM_SPOT_LIGHT_MAPS > 0
	uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
		#define SUN_LIGHT_CASCADES 2
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow sunShadowMap[ NUM_SUN_LIGHT_SHADOWS ];
		#else
			uniform sampler2D sunShadowMap[ NUM_SUN_LIGHT_SHADOWS ];
		#endif
		uniform mat4 sunShadowMatrix[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
		uniform vec4 sunShadowCascade[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
		varying vec4 vSunShadowWorldPosition;
		varying vec3 vSunShadowWorldNormal;
		struct SunLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SunLightShadow sunLightShadows[ NUM_SUN_LIGHT_SHADOWS ];
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		#else
			uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		#endif
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		#else
			uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		#endif
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform samplerCubeShadow pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		#elif defined( SHADOWMAP_TYPE_BASIC )
			uniform samplerCube pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		#endif
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
	#if defined( SHADOWMAP_TYPE_PCF )
		float interleavedGradientNoise( vec2 position ) {
			return fract( 52.9829189 * fract( dot( position, vec2( 0.06711056, 0.00583715 ) ) ) );
		}
		vec2 vogelDiskSample( int sampleIndex, int samplesCount, float phi ) {
			const float goldenAngle = 2.399963229728653;
			float r = sqrt( ( float( sampleIndex ) + 0.5 ) / float( samplesCount ) );
			float theta = float( sampleIndex ) * goldenAngle + phi;
			return vec2( cos( theta ), sin( theta ) ) * r;
		}
	#endif
	#if defined( SHADOWMAP_TYPE_PCF )
		float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
				vec2 radius = shadowRadius * texelSize;
				float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				shadow = (
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 1, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 2, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 3, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 4, 5, phi ) * radius, shadowCoord.z ) )
				) * 0.2;
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#elif defined( SHADOWMAP_TYPE_VSM )
		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				vec2 distribution = texture2D( shadowMap, shadowCoord.xy ).rg;
				float mean = distribution.x;
				float variance = distribution.y * distribution.y;
				#ifdef USE_REVERSED_DEPTH_BUFFER
					float hard_shadow = step( mean, shadowCoord.z );
				#else
					float hard_shadow = step( shadowCoord.z, mean );
				#endif
				
				if ( hard_shadow == 1.0 ) {
					shadow = 1.0;
				} else {
					variance = max( variance, 0.0000001 );
					float d = shadowCoord.z - mean;
					float p_max = variance / ( variance + d * d );
					p_max = clamp( ( p_max - 0.3 ) / 0.65, 0.0, 1.0 );
					shadow = max( hard_shadow, p_max );
				}
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#else
		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				float depth = texture2D( shadowMap, shadowCoord.xy ).r;
				#ifdef USE_REVERSED_DEPTH_BUFFER
					shadow = step( depth, shadowCoord.z );
				#else
					shadow = step( shadowCoord.z, depth );
				#endif
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#endif
	#if NUM_SUN_LIGHT_SHADOWS > 0
		float getSunShadow(
			#if defined( SHADOWMAP_TYPE_PCF )
				sampler2DShadow shadowMap,
			#else
				sampler2D shadowMap,
			#endif
			SunLightShadow sunLightShadow,
			int shadowIndex
		) {
			vec4 shadowWorldPosition = vec4( vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * sunLightShadow.shadowNormalBias, 1.0 );
			float viewDepth = vSunShadowWorldPosition.w;
			int cascadeOffset = shadowIndex * SUN_LIGHT_CASCADES;
			float shadow = 1.0;
			for ( int i = SUN_LIGHT_CASCADES - 1; i >= 0; i -- ) {
				vec4 cascade = sunShadowCascade[ cascadeOffset + i ];
				if ( viewDepth >= cascade.x && viewDepth < cascade.y ) {
					float cascadeShadow = getShadow(
						shadowMap,
						sunLightShadow.shadowMapSize,
						sunLightShadow.shadowIntensity,
						sunLightShadow.shadowBias,
						sunLightShadow.shadowRadius,
						sunShadowMatrix[ cascadeOffset + i ] * shadowWorldPosition
					);
					shadow = mix( cascadeShadow, shadow, smoothstep( cascade.z, cascade.y, viewDepth ) );
				}
			}
			return shadow;
		}
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
	#if defined( SHADOWMAP_TYPE_PCF )
	float getPointShadow( samplerCubeShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		vec3 bd3D = normalize( lightToPosition );
		vec3 absVec = abs( lightToPosition );
		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );
		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {
			float lightDistance = length( lightToPosition );
			float depthRange = shadowCameraFar - shadowCameraNear;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				float depthA = - shadowCameraNear / depthRange - shadowBias;
				float depthB = shadowCameraNear * shadowCameraFar / ( depthRange * lightDistance );
			#else
				float depthA = shadowCameraFar / depthRange + shadowBias;
				float depthB = - shadowCameraNear * shadowCameraFar / ( depthRange * lightDistance );
			#endif
			float texelSize = shadowRadius / shadowMapSize.x;
			vec3 absDir = abs( bd3D );
			vec3 tangent = absDir.x > absDir.z ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
			tangent = normalize( cross( bd3D, tangent ) );
			vec3 bitangent = cross( bd3D, tangent );
			float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
			shadow = 0.0;
			for ( int i = 0; i < 5; i ++ ) {
				vec2 offset = vogelDiskSample( i, 5, phi );
				vec3 direction = bd3D + ( tangent * offset.x + bitangent * offset.y ) * texelSize;
				vec3 absDirection = abs( direction );
				float dp = depthA + depthB / max( max( absDirection.x, absDirection.y ), absDirection.z );
				shadow += texture( shadowMap, vec4( direction, dp ) );
			}
			shadow *= 0.2;
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	#elif defined( SHADOWMAP_TYPE_BASIC )
	float getPointShadow( samplerCube shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		vec3 absVec = abs( lightToPosition );
		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );
		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {
			float dp = ( shadowCameraFar * ( viewSpaceZ - shadowCameraNear ) ) / ( viewSpaceZ * ( shadowCameraFar - shadowCameraNear ) );
			dp += shadowBias;
			vec3 bd3D = normalize( lightToPosition );
			float depth = textureCube( shadowMap, bd3D ).r;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				depth = 1.0 - depth;
			#endif
			shadow = step( dp, depth );
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	#endif
	#endif
#endif`,shadowmap_pars_vertex:`#if NUM_SPOT_LIGHT_COORDS > 0
	uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
		varying vec4 vSunShadowWorldPosition;
		varying vec3 vSunShadowWorldNormal;
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform mat4 pointShadowMatrix[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
#endif`,shadowmap_vertex:`#if ( defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 || NUM_SUN_LIGHT_SHADOWS > 0 || NUM_POINT_LIGHT_SHADOWS > 0 ) ) || ( NUM_SPOT_LIGHT_COORDS > 0 )
	#ifdef HAS_NORMAL
		vec3 shadowWorldNormal = transformNormalByInverseViewMatrix( transformedNormal, viewMatrix );
	#else
		vec3 shadowWorldNormal = vec3( 0.0 );
	#endif
	vec4 shadowWorldPosition;
#endif
#if defined( USE_SHADOWMAP )
	#if NUM_SUN_LIGHT_SHADOWS > 0
		vSunShadowWorldPosition = vec4( worldPosition.xyz, - mvPosition.z );
		vSunShadowWorldNormal = shadowWorldNormal;
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );
			vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * pointLightShadows[ i ].shadowNormalBias, 0 );
			vPointShadowCoord[ i ] = pointShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
		shadowWorldPosition = worldPosition;
		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;
		#endif
		vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;
	}
	#pragma unroll_loop_end
#endif`,shadowmask_pars_fragment:`float getShadowMask() {
	float shadow = 1.0;
	#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
	SunLightShadow sunLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SUN_LIGHT_SHADOWS; i ++ ) {
		sunLight = sunLightShadows[ i ];
		shadow *= receiveShadow ? getSunShadow( sunShadowMap[ i ], sunLight, UNROLLED_LOOP_INDEX ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		directionalLight = directionalLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLight.shadowMapSize, directionalLight.shadowIntensity, directionalLight.shadowBias, directionalLight.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
		spotLight = spotLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLight.shadowMapSize, spotLight.shadowIntensity, spotLight.shadowBias, spotLight.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0 && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )
	PointLightShadow pointLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
		pointLight = pointLightShadows[ i ];
		shadow *= receiveShadow ? getPointShadow( pointShadowMap[ i ], pointLight.shadowMapSize, pointLight.shadowIntensity, pointLight.shadowBias, pointLight.shadowRadius, vPointShadowCoord[ i ], pointLight.shadowCameraNear, pointLight.shadowCameraFar ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#endif
	return shadow;
}`,skinbase_vertex:`#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
	mat4 boneMatY = getBoneMatrix( skinIndex.y );
	mat4 boneMatZ = getBoneMatrix( skinIndex.z );
	mat4 boneMatW = getBoneMatrix( skinIndex.w );
#endif`,skinning_pars_vertex:`#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	mat4 getBoneMatrix( const in float i ) {
		int size = textureSize( boneTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
#endif`,skinning_vertex:`#ifdef USE_SKINNING
	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
	vec4 skinned = vec4( 0.0 );
	skinned += boneMatX * skinVertex * skinWeight.x;
	skinned += boneMatY * skinVertex * skinWeight.y;
	skinned += boneMatZ * skinVertex * skinWeight.z;
	skinned += boneMatW * skinVertex * skinWeight.w;
	transformed = ( bindMatrixInverse * skinned ).xyz;
#endif`,skinnormal_vertex:`#ifdef USE_SKINNING
	mat4 skinMatrix = mat4( 0.0 );
	skinMatrix += skinWeight.x * boneMatX;
	skinMatrix += skinWeight.y * boneMatY;
	skinMatrix += skinWeight.z * boneMatZ;
	skinMatrix += skinWeight.w * boneMatW;
	skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;
	objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
	#ifdef USE_TANGENT
		objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
	#endif
#endif`,specularmap_fragment:`float specularStrength;
#ifdef USE_SPECULARMAP
	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );
	specularStrength = texelSpecular.r;
#else
	specularStrength = 1.0;
#endif`,specularmap_pars_fragment:`#ifdef USE_SPECULARMAP
	uniform sampler2D specularMap;
#endif`,tonemapping_fragment:`#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif`,tonemapping_pars_fragment:`#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
uniform float toneMappingExposure;
vec3 LinearToneMapping( vec3 color ) {
	return saturate( toneMappingExposure * color );
}
vec3 ReinhardToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	return saturate( color / ( vec3( 1.0 ) + color ) );
}
vec3 CineonToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	color = max( vec3( 0.0 ), color - 0.004 );
	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );
}
vec3 RRTAndODTFit( vec3 v ) {
	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
	return a / b;
}
vec3 ACESFilmicToneMapping( vec3 color ) {
	const mat3 ACESInputMat = mat3(
		vec3( 0.59719, 0.07600, 0.02840 ),		vec3( 0.35458, 0.90834, 0.13383 ),
		vec3( 0.04823, 0.01566, 0.83777 )
	);
	const mat3 ACESOutputMat = mat3(
		vec3(  1.60475, -0.10208, -0.00327 ),		vec3( -0.53108,  1.10813, -0.07276 ),
		vec3( -0.07367, -0.00605,  1.07602 )
	);
	color *= toneMappingExposure / 0.6;
	color = ACESInputMat * color;
	color = RRTAndODTFit( color );
	color = ACESOutputMat * color;
	return saturate( color );
}
const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
	vec3( 1.6605, - 0.1246, - 0.0182 ),
	vec3( - 0.5876, 1.1329, - 0.1006 ),
	vec3( - 0.0728, - 0.0083, 1.1187 )
);
const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
	vec3( 0.6274, 0.0691, 0.0164 ),
	vec3( 0.3293, 0.9195, 0.0880 ),
	vec3( 0.0433, 0.0113, 0.8956 )
);
vec3 agxDefaultContrastApprox( vec3 x ) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return + 15.5 * x4 * x2
		- 40.14 * x4 * x
		+ 31.96 * x4
		- 6.868 * x2 * x
		+ 0.4298 * x2
		+ 0.1191 * x
		- 0.00232;
}
vec3 AgXToneMapping( vec3 color ) {
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),
		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),
		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )
	);
	const float AgxMinEv = - 12.47393;	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
	color = AgXInsetMatrix * color;
	color = max( color, 1e-10 );	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
	color = clamp( color, 0.0, 1.0 );
	color = agxDefaultContrastApprox( color );
	color = AgXOutsetMatrix * color;
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
	color = clamp( color, 0.0, 1.0 );
	return color;
}
vec3 NeutralToneMapping( vec3 color ) {
	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;
	color *= toneMappingExposure;
	float x = min( color.r, min( color.g, color.b ) );
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max( color.r, max( color.g, color.b ) );
	if ( peak < StartCompression ) return color;
	float d = 1. - StartCompression;
	float newPeak = 1. - d * d / ( peak + d - StartCompression );
	color *= newPeak / peak;
	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
	return mix( color, vec3( newPeak ), g );
}
vec3 CustomToneMapping( vec3 color ) { return color; }`,transmission_fragment:`#ifdef USE_TRANSMISSION
	material.transmission = transmission;
	material.transmissionAlpha = 1.0;
	material.thickness = thickness;
	material.attenuationDistance = attenuationDistance;
	material.attenuationColor = attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;
	#endif
	#ifdef USE_THICKNESSMAP
		material.thickness *= texture2D( thicknessMap, vThicknessMapUv ).g;
	#endif
	vec3 pos = vWorldPosition;
	vec3 v = normalize( cameraPosition - pos );
	vec3 n = transformNormalByInverseViewMatrix( normal, viewMatrix );
	vec4 transmitted = getIBLVolumeRefraction(
		n, v, material.roughness, material.diffuseContribution, material.specularColorBlended, material.specularF90,
		pos, modelMatrix, viewMatrix, projectionMatrix, material.dispersion, material.ior, material.thickness,
		material.attenuationColor, material.attenuationDistance );
	material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );
	totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );
#endif`,transmission_pars_fragment:`#ifdef USE_TRANSMISSION
	uniform float transmission;
	uniform float thickness;
	uniform float attenuationDistance;
	uniform vec3 attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		uniform sampler2D transmissionMap;
	#endif
	#ifdef USE_THICKNESSMAP
		uniform sampler2D thicknessMap;
	#endif
	uniform vec2 transmissionSamplerSize;
	uniform sampler2D transmissionSamplerMap;
	uniform mat4 modelMatrix;
	uniform mat4 projectionMatrix;
	varying vec3 vWorldPosition;
	float w0( float a ) {
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - a + 3.0 ) - 3.0 ) + 1.0 );
	}
	float w1( float a ) {
		return ( 1.0 / 6.0 ) * ( a *  a * ( 3.0 * a - 6.0 ) + 4.0 );
	}
	float w2( float a ){
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - 3.0 * a + 3.0 ) + 3.0 ) + 1.0 );
	}
	float w3( float a ) {
		return ( 1.0 / 6.0 ) * ( a * a * a );
	}
	float g0( float a ) {
		return w0( a ) + w1( a );
	}
	float g1( float a ) {
		return w2( a ) + w3( a );
	}
	float h0( float a ) {
		return - 1.0 + w1( a ) / ( w0( a ) + w1( a ) );
	}
	float h1( float a ) {
		return 1.0 + w3( a ) / ( w2( a ) + w3( a ) );
	}
	vec4 bicubic( sampler2D tex, vec2 uv, vec4 texelSize, float lod ) {
		uv = uv * texelSize.zw + 0.5;
		vec2 iuv = floor( uv );
		vec2 fuv = fract( uv );
		float g0x = g0( fuv.x );
		float g1x = g1( fuv.x );
		float h0x = h0( fuv.x );
		float h1x = h1( fuv.x );
		float h0y = h0( fuv.y );
		float h1y = h1( fuv.y );
		vec2 p0 = ( vec2( iuv.x + h0x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p1 = ( vec2( iuv.x + h1x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p2 = ( vec2( iuv.x + h0x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		vec2 p3 = ( vec2( iuv.x + h1x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		return g0( fuv.y ) * ( g0x * textureLod( tex, p0, lod ) + g1x * textureLod( tex, p1, lod ) ) +
			g1( fuv.y ) * ( g0x * textureLod( tex, p2, lod ) + g1x * textureLod( tex, p3, lod ) );
	}
	vec4 textureBicubic( sampler2D sampler, vec2 uv, float lod ) {
		vec2 fLodSize = vec2( textureSize( sampler, int( lod ) ) );
		vec2 cLodSize = vec2( textureSize( sampler, int( lod + 1.0 ) ) );
		vec2 fLodSizeInv = 1.0 / fLodSize;
		vec2 cLodSizeInv = 1.0 / cLodSize;
		vec4 fSample = bicubic( sampler, uv, vec4( fLodSizeInv, fLodSize ), floor( lod ) );
		vec4 cSample = bicubic( sampler, uv, vec4( cLodSizeInv, cLodSize ), ceil( lod ) );
		return mix( fSample, cSample, fract( lod ) );
	}
	vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in mat4 modelMatrix ) {
		vec3 refractionVector = refract( - v, normalize( n ), 1.0 / ior );
		vec3 modelScale;
		modelScale.x = length( vec3( modelMatrix[ 0 ].xyz ) );
		modelScale.y = length( vec3( modelMatrix[ 1 ].xyz ) );
		modelScale.z = length( vec3( modelMatrix[ 2 ].xyz ) );
		return normalize( refractionVector ) * thickness * modelScale;
	}
	float applyIorToRoughness( const in float roughness, const in float ior ) {
		return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
	}
	vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
		float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
		return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );
	}
	vec3 volumeAttenuation( const in float transmissionDistance, const in vec3 attenuationColor, const in float attenuationDistance ) {
		if ( isinf( attenuationDistance ) ) {
			return vec3( 1.0 );
		} else {
			vec3 attenuationCoefficient = -log( attenuationColor ) / attenuationDistance;
			vec3 transmittance = exp( - attenuationCoefficient * transmissionDistance );			return transmittance;
		}
	}
	vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,
		const in vec3 specularColor, const in float specularF90, const in vec3 position, const in mat4 modelMatrix,
		const in mat4 viewMatrix, const in mat4 projMatrix, const in float dispersion, const in float ior, const in float thickness,
		const in vec3 attenuationColor, const in float attenuationDistance ) {
		vec4 transmittedLight;
		vec3 transmittance;
		#ifdef USE_DISPERSION
			float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;
			vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );
			for ( int i = 0; i < 3; i ++ ) {
				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, iors[ i ], modelMatrix );
				vec3 refractedRayExit = position + transmissionRay;
				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
				vec2 refractionCoords = ndcPos.xy / ndcPos.w;
				refractionCoords += 1.0;
				refractionCoords /= 2.0;
				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, iors[ i ] );
				transmittedLight[ i ] = transmissionSample[ i ];
				transmittedLight.a += transmissionSample.a;
				transmittance[ i ] = diffuseColor[ i ] * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance )[ i ];
			}
			transmittedLight.a /= 3.0;
		#else
			vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelMatrix );
			vec3 refractedRayExit = position + transmissionRay;
			vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
			vec2 refractionCoords = ndcPos.xy / ndcPos.w;
			refractionCoords += 1.0;
			refractionCoords /= 2.0;
			transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );
			transmittance = diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );
		#endif
		vec3 attenuatedColor = transmittance * transmittedLight.rgb;
		vec3 F = EnvironmentBRDF( n, v, specularColor, specularF90, roughness );
		float transmittanceFactor = ( transmittance.r + transmittance.g + transmittance.b ) / 3.0;
		return vec4( ( 1.0 - F ) * attenuatedColor, 1.0 - ( 1.0 - transmittedLight.a ) * transmittanceFactor );
	}
#endif`,uv_pars_fragment:`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_DIFFUSE_ROUGHNESSMAP
	varying vec2 vDiffuseRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_SPECULARMAP
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,uv_pars_vertex:`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	uniform mat3 mapTransform;
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	uniform mat3 alphaMapTransform;
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	uniform mat3 lightMapTransform;
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	uniform mat3 aoMapTransform;
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	uniform mat3 bumpMapTransform;
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	uniform mat3 normalMapTransform;
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_DISPLACEMENTMAP
	uniform mat3 displacementMapTransform;
	varying vec2 vDisplacementMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	uniform mat3 emissiveMapTransform;
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	uniform mat3 metalnessMapTransform;
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	uniform mat3 roughnessMapTransform;
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_DIFFUSE_ROUGHNESSMAP
	uniform mat3 diffuseRoughnessMapTransform;
	varying vec2 vDiffuseRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	uniform mat3 anisotropyMapTransform;
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	uniform mat3 clearcoatMapTransform;
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform mat3 clearcoatNormalMapTransform;
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform mat3 clearcoatRoughnessMapTransform;
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	uniform mat3 sheenColorMapTransform;
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	uniform mat3 sheenRoughnessMapTransform;
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	uniform mat3 iridescenceMapTransform;
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform mat3 iridescenceThicknessMapTransform;
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SPECULARMAP
	uniform mat3 specularMapTransform;
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	uniform mat3 specularColorMapTransform;
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	uniform mat3 specularIntensityMapTransform;
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,uv_vertex:`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	vUv = vec3( uv, 1 ).xy;
#endif
#ifdef USE_MAP
	vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ALPHAMAP
	vAlphaMapUv = ( alphaMapTransform * vec3( ALPHAMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_LIGHTMAP
	vLightMapUv = ( lightMapTransform * vec3( LIGHTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_AOMAP
	vAoMapUv = ( aoMapTransform * vec3( AOMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_BUMPMAP
	vBumpMapUv = ( bumpMapTransform * vec3( BUMPMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_NORMALMAP
	vNormalMapUv = ( normalMapTransform * vec3( NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DISPLACEMENTMAP
	vDisplacementMapUv = ( displacementMapTransform * vec3( DISPLACEMENTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_EMISSIVEMAP
	vEmissiveMapUv = ( emissiveMapTransform * vec3( EMISSIVEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_METALNESSMAP
	vMetalnessMapUv = ( metalnessMapTransform * vec3( METALNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ROUGHNESSMAP
	vRoughnessMapUv = ( roughnessMapTransform * vec3( ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DIFFUSE_ROUGHNESSMAP
	vDiffuseRoughnessMapUv = ( diffuseRoughnessMapTransform * vec3( DIFFUSE_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ANISOTROPYMAP
	vAnisotropyMapUv = ( anisotropyMapTransform * vec3( ANISOTROPYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOATMAP
	vClearcoatMapUv = ( clearcoatMapTransform * vec3( CLEARCOATMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	vClearcoatNormalMapUv = ( clearcoatNormalMapTransform * vec3( CLEARCOAT_NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	vClearcoatRoughnessMapUv = ( clearcoatRoughnessMapTransform * vec3( CLEARCOAT_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCEMAP
	vIridescenceMapUv = ( iridescenceMapTransform * vec3( IRIDESCENCEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	vIridescenceThicknessMapUv = ( iridescenceThicknessMapTransform * vec3( IRIDESCENCE_THICKNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_COLORMAP
	vSheenColorMapUv = ( sheenColorMapTransform * vec3( SHEEN_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	vSheenRoughnessMapUv = ( sheenRoughnessMapTransform * vec3( SHEEN_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULARMAP
	vSpecularMapUv = ( specularMapTransform * vec3( SPECULARMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_COLORMAP
	vSpecularColorMapUv = ( specularColorMapTransform * vec3( SPECULAR_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	vSpecularIntensityMapUv = ( specularIntensityMapTransform * vec3( SPECULAR_INTENSITYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_TRANSMISSIONMAP
	vTransmissionMapUv = ( transmissionMapTransform * vec3( TRANSMISSIONMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_THICKNESSMAP
	vThicknessMapUv = ( thicknessMapTransform * vec3( THICKNESSMAP_UV, 1 ) ).xy;
#endif`,worldpos_vertex:`#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
	vec4 worldPosition = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		worldPosition = batchingMatrix * worldPosition;
	#endif
	#ifdef USE_INSTANCING
		worldPosition = instanceMatrix * worldPosition;
	#endif
	worldPosition = modelMatrix * worldPosition;
#endif`,background_vert:`varying vec2 vUv;
uniform mat3 uvTransform;
void main() {
	vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}`,background_frag:`uniform sampler2D t2D;
uniform float backgroundIntensity;
varying vec2 vUv;
void main() {
	vec4 texColor = texture2D( t2D, vUv );
	#ifdef DECODE_VIDEO_TEXTURE
		texColor = vec4( mix( pow( texColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), texColor.rgb * 0.0773993808, vec3( lessThanEqual( texColor.rgb, vec3( 0.04045 ) ) ) ), texColor.w );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,backgroundCube_vert:`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,backgroundCube_frag:`uniform float backgroundBlurriness;
uniform float backgroundIntensity;
uniform mat3 backgroundRotation;
varying vec3 vWorldDirection;
#include <envmap_common_pars_fragment>
void main() {
	#ifdef ENVMAP_TYPE_PMREM
		vec4 texColor = textureLod( envMap, backgroundRotation * vWorldDirection, roughnessToMip( backgroundBlurriness ) );
	#else
		vec4 texColor = textureCube( envMap, backgroundRotation * vWorldDirection );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,cube_vert:`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,cube_frag:`uniform samplerCube tCube;
uniform float tFlip;
uniform float opacity;
varying vec3 vWorldDirection;
void main() {
	vec4 texColor = textureCube( tCube, vec3( tFlip * vWorldDirection.x, vWorldDirection.yz ) );
	gl_FragColor = texColor;
	gl_FragColor.a *= opacity;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,depth_vert:`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec2 vHighPrecisionZW;
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vHighPrecisionZW = gl_Position.zw;
}`,depth_frag:`#if DEPTH_PACKING == 3200
	uniform float opacity;
#endif
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
varying vec2 vHighPrecisionZW;
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#if DEPTH_PACKING == 3200
		diffuseColor.a = opacity;
	#endif
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <logdepthbuf_fragment>
	#ifdef USE_REVERSED_DEPTH_BUFFER
		float fragCoordZ = vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ];
	#else
		float fragCoordZ = 0.5 * vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ] + 0.5;
	#endif
	#if DEPTH_PACKING == 3200
		gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );
	#elif DEPTH_PACKING == 3201
		gl_FragColor = packDepthToRGBA( fragCoordZ );
	#elif DEPTH_PACKING == 3202
		gl_FragColor = vec4( packDepthToRGB( fragCoordZ ), 1.0 );
	#elif DEPTH_PACKING == 3203
		gl_FragColor = vec4( packDepthToRG( fragCoordZ ), 0.0, 1.0 );
	#endif
}`,distance_vert:`#define DISTANCE
varying vec3 vWorldPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <worldpos_vertex>
	#include <clipping_planes_vertex>
	vWorldPosition = worldPosition.xyz;
}`,distance_frag:`#define DISTANCE
uniform vec3 referencePosition;
uniform float nearDistance;
uniform float farDistance;
varying vec3 vWorldPosition;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	float dist = length( vWorldPosition - referencePosition );
	dist = ( dist - nearDistance ) / ( farDistance - nearDistance );
	dist = saturate( dist );
	gl_FragColor = vec4( dist, 0.0, 0.0, 1.0 );
}`,equirect_vert:`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
}`,equirect_frag:`uniform sampler2D tEquirect;
varying vec3 vWorldDirection;
#include <common>
void main() {
	vec3 direction = normalize( vWorldDirection );
	vec2 sampleUV = equirectUv( direction );
	gl_FragColor = texture2D( tEquirect, sampleUV );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,linedashed_vert:`uniform float scale;
attribute float lineDistance;
varying float vLineDistance;
#include <common>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	vLineDistance = scale * lineDistance;
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,linedashed_frag:`uniform vec3 diffuse;
uniform float opacity;
uniform float dashSize;
uniform float totalSize;
varying float vLineDistance;
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	if ( mod( vLineDistance, totalSize ) > dashSize ) {
		discard;
	}
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,meshbasic_vert:`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinbase_vertex>
		#include <skinnormal_vertex>
		#include <defaultnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <fog_vertex>
}`,meshbasic_frag:`uniform vec3 diffuse;
uniform float opacity;
#ifndef FLAT_SHADED
	varying vec3 vNormal;
#endif
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;
	#else
		reflectedLight.indirectDiffuse += vec3( 1.0 );
	#endif
	#include <aomap_fragment>
	reflectedLight.indirectDiffuse *= diffuseColor.rgb;
	vec3 outgoingLight = reflectedLight.indirectDiffuse;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshlambert_vert:`#define LAMBERT
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,meshlambert_frag:`#define LAMBERT
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_lambert_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_lambert_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshmatcap_vert:`#define MATCAP
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <displacementmap_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
	vViewPosition = - mvPosition.xyz;
}`,meshmatcap_frag:`#define MATCAP
uniform vec3 diffuse;
uniform float opacity;
uniform sampler2D matcap;
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	vec3 viewDir = normalize( vViewPosition );
	vec3 x = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) );
	vec3 y = cross( viewDir, x );
	vec2 uv = vec2( dot( x, normal ), dot( y, normal ) ) * 0.495 + 0.5;
	#ifdef USE_MATCAP
		vec4 matcapColor = texture2D( matcap, uv );
	#else
		vec4 matcapColor = vec4( vec3( mix( 0.2, 0.8, uv.y ) ), 1.0 );
	#endif
	vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshnormal_vert:`#define NORMAL
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	vViewPosition = - mvPosition.xyz;
#endif
}`,meshnormal_frag:`#define NORMAL
uniform float opacity;
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <uv_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 0.0, 0.0, 0.0, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	gl_FragColor = vec4( normalize( normal ) * 0.5 + 0.5, diffuseColor.a );
	#ifdef OPAQUE
		gl_FragColor.a = 1.0;
	#endif
}`,meshphong_vert:`#define PHONG
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,meshphong_frag:`#define PHONG
uniform vec3 diffuse;
uniform vec3 emissive;
uniform vec3 specular;
uniform float shininess;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_phong_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_phong_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshphysical_vert:`#define STANDARD
varying vec3 vViewPosition;
#ifdef USE_TRANSMISSION
	varying vec3 vWorldPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
#ifdef USE_TRANSMISSION
	vWorldPosition = worldPosition.xyz;
#endif
}`,meshphysical_frag:`#define STANDARD
#ifdef PHYSICAL
	#define IOR
	#define USE_SPECULAR
#endif
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float roughness;
uniform float metalness;
uniform float opacity;
#ifdef IOR
	uniform float ior;
#endif
#ifdef USE_SPECULAR
	uniform float specularIntensity;
	uniform vec3 specularColor;
	#ifdef USE_SPECULAR_COLORMAP
		uniform sampler2D specularColorMap;
	#endif
	#ifdef USE_SPECULAR_INTENSITYMAP
		uniform sampler2D specularIntensityMap;
	#endif
#endif
#ifdef USE_CLEARCOAT
	uniform float clearcoat;
	uniform float clearcoatRoughness;
#endif
#ifdef USE_DIFFUSE_ROUGHNESS
	uniform float diffuseRoughness;
	#ifdef USE_DIFFUSE_ROUGHNESSMAP
		uniform sampler2D diffuseRoughnessMap;
	#endif
#endif
#ifdef USE_DISPERSION
	uniform float dispersion;
#endif
#ifdef USE_RETROREFLECTION
	uniform float retroreflectivity;
#endif
#ifdef USE_IRIDESCENCE
	uniform float iridescence;
	uniform float iridescenceIOR;
	uniform float iridescenceThicknessMinimum;
	uniform float iridescenceThicknessMaximum;
#endif
#ifdef USE_SHEEN
	uniform vec3 sheenColor;
	uniform float sheenRoughness;
	#ifdef USE_SHEEN_COLORMAP
		uniform sampler2D sheenColorMap;
	#endif
	#ifdef USE_SHEEN_ROUGHNESSMAP
		uniform sampler2D sheenRoughnessMap;
	#endif
#endif
#ifdef USE_ANISOTROPY
	uniform vec2 anisotropyVector;
	#ifdef USE_ANISOTROPYMAP
		uniform sampler2D anisotropyMap;
	#endif
#endif
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <iridescence_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_physical_pars_fragment>
#include <transmission_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <clearcoat_pars_fragment>
#include <iridescence_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <roughnessmap_fragment>
	#include <metalnessmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <clearcoat_normal_fragment_begin>
	#include <clearcoat_normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_physical_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
	vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
	#include <transmission_fragment>
	vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
	#ifdef USE_SHEEN
 
		outgoingLight = outgoingLight + sheenSpecularDirect + sheenSpecularIndirect;
 
 	#endif
	#ifdef USE_CLEARCOAT
		float dotNVcc = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );
		vec3 Fcc = F_Schlick( material.clearcoatF0, material.clearcoatF90, dotNVcc );
		outgoingLight = outgoingLight * ( 1.0 - material.clearcoat * Fcc ) + ( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat;
	#endif
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,meshtoon_vert:`#define TOON
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,meshtoon_frag:`#define TOON
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <gradientmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_toon_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_toon_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,points_vert:`uniform float size;
uniform float scale;
#include <common>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
#ifdef USE_POINTS_UV
	varying vec2 vUv;
	uniform mat3 uvTransform;
#endif
void main() {
	#ifdef USE_POINTS_UV
		vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	#endif
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	gl_PointSize = size;
	#ifdef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );
	#endif
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <fog_vertex>
}`,points_frag:`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <color_pars_fragment>
#include <map_particle_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_particle_fragment>
	#include <color_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,shadow_vert:`#include <common>
#include <batching_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,shadow_frag:`uniform vec3 color;
uniform float opacity;
#include <common>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
	#include <logdepthbuf_fragment>
	gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,sprite_vert:`uniform float rotation;
uniform vec2 center;
#include <common>
#include <uv_pars_vertex>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	vec4 mvPosition = modelViewMatrix[ 3 ];
	vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );
	#ifndef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) scale *= - mvPosition.z;
	#endif
	vec2 alignedPosition = ( position.xy - ( center - vec2( 0.5 ) ) ) * scale;
	vec2 rotatedPosition;
	rotatedPosition.x = cos( rotation ) * alignedPosition.x - sin( rotation ) * alignedPosition.y;
	rotatedPosition.y = sin( rotation ) * alignedPosition.x + cos( rotation ) * alignedPosition.y;
	mvPosition.xy += rotatedPosition;
	gl_Position = projectionMatrix * mvPosition;
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,sprite_frag:`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`},q={common:{diffuse:{value:new z(0xffffff)},opacity:{value:1},map:{value:null},mapTransform:{value:new R},alphaMap:{value:null},alphaMapTransform:{value:new R},alphaTest:{value:0}},specularmap:{specularMap:{value:null},specularMapTransform:{value:new R}},envmap:{envMap:{value:null},envMapRotation:{value:new R},reflectivity:{value:1},ior:{value:1.5},refractionRatio:{value:.98},dfgLUT:{value:null}},aomap:{aoMap:{value:null},aoMapIntensity:{value:1},aoMapTransform:{value:new R}},lightmap:{lightMap:{value:null},lightMapIntensity:{value:1},lightMapTransform:{value:new R}},bumpmap:{bumpMap:{value:null},bumpMapTransform:{value:new R},bumpScale:{value:1}},normalmap:{normalMap:{value:null},normalMapTransform:{value:new R},normalScale:{value:new sr(1,1)}},displacementmap:{displacementMap:{value:null},displacementMapTransform:{value:new R},displacementScale:{value:1},displacementBias:{value:0}},emissivemap:{emissiveMap:{value:null},emissiveMapTransform:{value:new R}},metalnessmap:{metalnessMap:{value:null},metalnessMapTransform:{value:new R}},roughnessmap:{roughnessMap:{value:null},roughnessMapTransform:{value:new R}},gradientmap:{gradientMap:{value:null}},fog:{fogDensity:{value:25e-5},fogNear:{value:1},fogFar:{value:2e3},fogColor:{value:new z(0xffffff)}},lights:{ambientLightColor:{value:[]},lightProbe:{value:[]},sunLights:{value:[],properties:{direction:{},color:{}}},sunLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},sunShadowMatrix:{value:[]},sunShadowCascade:{value:[]},directionalLights:{value:[],properties:{direction:{},color:{}}},directionalLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},directionalShadowMatrix:{value:[]},spotLights:{value:[],properties:{color:{},position:{},direction:{},distance:{},coneCos:{},penumbraCos:{},decay:{}}},spotLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},spotLightMap:{value:[]},spotLightMatrix:{value:[]},pointLights:{value:[],properties:{color:{},position:{},decay:{},distance:{}}},pointLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{},shadowCameraNear:{},shadowCameraFar:{}}},pointShadowMatrix:{value:[]},hemisphereLights:{value:[],properties:{direction:{},skyColor:{},groundColor:{}}},rectAreaLights:{value:[],properties:{color:{},position:{},width:{},height:{}}},ltc_1:{value:null},ltc_2:{value:null},probesSH:{value:[]},probesMin:{value:[]},probesMax:{value:[]},probesResolution:{value:[]}},points:{diffuse:{value:new z(0xffffff)},opacity:{value:1},size:{value:1},scale:{value:1},map:{value:null},alphaMap:{value:null},alphaMapTransform:{value:new R},alphaTest:{value:0},uvTransform:{value:new R}},sprite:{diffuse:{value:new z(0xffffff)},opacity:{value:1},center:{value:new sr(.5,.5)},rotation:{value:0},map:{value:null},mapTransform:{value:new R},alphaMap:{value:null},alphaMapTransform:{value:new R},alphaTest:{value:0}}},ni={basic:{uniforms:D([q.common,q.specularmap,q.envmap,q.aomap,q.lightmap,q.fog]),vertexShader:K.meshbasic_vert,fragmentShader:K.meshbasic_frag},lambert:{uniforms:D([q.common,q.specularmap,q.envmap,q.aomap,q.lightmap,q.emissivemap,q.bumpmap,q.normalmap,q.displacementmap,q.fog,q.lights,{emissive:{value:new z(0)},envMapIntensity:{value:1}}]),vertexShader:K.meshlambert_vert,fragmentShader:K.meshlambert_frag},phong:{uniforms:D([q.common,q.specularmap,q.envmap,q.aomap,q.lightmap,q.emissivemap,q.bumpmap,q.normalmap,q.displacementmap,q.fog,q.lights,{emissive:{value:new z(0)},specular:{value:new z(1118481)},shininess:{value:30},envMapIntensity:{value:1}}]),vertexShader:K.meshphong_vert,fragmentShader:K.meshphong_frag},standard:{uniforms:D([q.common,q.envmap,q.aomap,q.lightmap,q.emissivemap,q.bumpmap,q.normalmap,q.displacementmap,q.roughnessmap,q.metalnessmap,q.fog,q.lights,{emissive:{value:new z(0)},roughness:{value:1},metalness:{value:0},envMapIntensity:{value:1}}]),vertexShader:K.meshphysical_vert,fragmentShader:K.meshphysical_frag},toon:{uniforms:D([q.common,q.aomap,q.lightmap,q.emissivemap,q.bumpmap,q.normalmap,q.displacementmap,q.gradientmap,q.fog,q.lights,{emissive:{value:new z(0)}}]),vertexShader:K.meshtoon_vert,fragmentShader:K.meshtoon_frag},matcap:{uniforms:D([q.common,q.bumpmap,q.normalmap,q.displacementmap,q.fog,{matcap:{value:null}}]),vertexShader:K.meshmatcap_vert,fragmentShader:K.meshmatcap_frag},points:{uniforms:D([q.points,q.fog]),vertexShader:K.points_vert,fragmentShader:K.points_frag},dashed:{uniforms:D([q.common,q.fog,{scale:{value:1},dashSize:{value:1},totalSize:{value:2}}]),vertexShader:K.linedashed_vert,fragmentShader:K.linedashed_frag},depth:{uniforms:D([q.common,q.displacementmap]),vertexShader:K.depth_vert,fragmentShader:K.depth_frag},normal:{uniforms:D([q.common,q.bumpmap,q.normalmap,q.displacementmap,{opacity:{value:1}}]),vertexShader:K.meshnormal_vert,fragmentShader:K.meshnormal_frag},sprite:{uniforms:D([q.sprite,q.fog]),vertexShader:K.sprite_vert,fragmentShader:K.sprite_frag},background:{uniforms:{uvTransform:{value:new R},t2D:{value:null},backgroundIntensity:{value:1}},vertexShader:K.background_vert,fragmentShader:K.background_frag},backgroundCube:{uniforms:{envMap:{value:null},backgroundBlurriness:{value:0},backgroundIntensity:{value:1},backgroundRotation:{value:new R}},vertexShader:K.backgroundCube_vert,fragmentShader:K.backgroundCube_frag},cube:{uniforms:{tCube:{value:null},tFlip:{value:-1},opacity:{value:1}},vertexShader:K.cube_vert,fragmentShader:K.cube_frag},equirect:{uniforms:{tEquirect:{value:null}},vertexShader:K.equirect_vert,fragmentShader:K.equirect_frag},distance:{uniforms:D([q.common,q.displacementmap,{referencePosition:{value:new L},nearDistance:{value:1},farDistance:{value:1e3}}]),vertexShader:K.distance_vert,fragmentShader:K.distance_frag},shadow:{uniforms:D([q.lights,q.fog,{color:{value:new z(0)},opacity:{value:1}}]),vertexShader:K.shadow_vert,fragmentShader:K.shadow_frag}};ni.physical={uniforms:D([ni.standard.uniforms,{clearcoat:{value:0},clearcoatMap:{value:null},clearcoatMapTransform:{value:new R},clearcoatNormalMap:{value:null},clearcoatNormalMapTransform:{value:new R},clearcoatNormalScale:{value:new sr(1,1)},clearcoatRoughness:{value:0},clearcoatRoughnessMap:{value:null},clearcoatRoughnessMapTransform:{value:new R},diffuseRoughness:{value:0},diffuseRoughnessMap:{value:null},diffuseRoughnessMapTransform:{value:new R},dispersion:{value:0},retroreflectivity:{value:0},iridescence:{value:0},iridescenceMap:{value:null},iridescenceMapTransform:{value:new R},iridescenceIOR:{value:1.3},iridescenceThicknessMinimum:{value:100},iridescenceThicknessMaximum:{value:400},iridescenceThicknessMap:{value:null},iridescenceThicknessMapTransform:{value:new R},sheen:{value:0},sheenColor:{value:new z(0)},sheenColorMap:{value:null},sheenColorMapTransform:{value:new R},sheenRoughness:{value:1},sheenRoughnessMap:{value:null},sheenRoughnessMapTransform:{value:new R},transmission:{value:0},transmissionMap:{value:null},transmissionMapTransform:{value:new R},transmissionSamplerSize:{value:new sr},transmissionSamplerMap:{value:null},thickness:{value:0},thicknessMap:{value:null},thicknessMapTransform:{value:new R},attenuationDistance:{value:0},attenuationColor:{value:new z(0)},specularColor:{value:new z(1,1,1)},specularColorMap:{value:null},specularColorMapTransform:{value:new R},specularIntensity:{value:1},specularIntensityMap:{value:null},specularIntensityMapTransform:{value:new R},anisotropyVector:{value:new sr},anisotropyMap:{value:null},anisotropyMapTransform:{value:new R}}]),vertexShader:K.meshphysical_vert,fragmentShader:K.meshphysical_frag};var ri={r:0,b:0,g:0},ii=new m,ai=new R;ai.set(-1,0,0,0,1,0,0,0,1);function oi(e,t,n,r,i,a){let o=new z(0),s=i===!0?0:1,c,l,u=null,d=0,f=null;function p(e){let n=e.isScene===!0?e.background:null;if(n&&n.isTexture){let r=e.backgroundBlurriness>0;n=t.get(n,r)}return n}function m(t,r){t.getRGB(ri,se(e)),n.buffers.color.setClear(ri.r,ri.g,ri.b,r,a)}return{getClearColor:function(){return o},setClearColor:function(e,t=1){o.set(e),s=t,m(o,s)},getClearAlpha:function(){return s},setClearAlpha:function(e){s=e,m(o,s)},render:function(t){let r=!1,i=p(t);i===null?m(o,s):i&&i.isColor&&(m(i,1),r=!0);let c=e.xr.getEnvironmentBlendMode();c===`additive`?n.buffers.color.setClear(0,0,0,1,a):c===`alpha-blend`&&n.buffers.color.setClear(0,0,0,0,a),(e.autoClear||r)&&(n.buffers.depth.setTest(!0),n.buffers.depth.setMask(!0),n.buffers.color.setMask(!0),e.clear(e.autoClearColor,e.autoClearDepth,e.autoClearStencil))},addToRenderList:function(t,n){let i=p(n);i&&i.isCubeTexture?(l===void 0&&(l=new ar(new ft(1,1,1),new O({name:`BackgroundCubeMaterial`,uniforms:ie(ni.backgroundCube.uniforms),vertexShader:ni.backgroundCube.vertexShader,fragmentShader:ni.backgroundCube.fragmentShader,side:1,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),l.geometry.deleteAttribute(`normal`),l.geometry.deleteAttribute(`uv`),l.onBeforeRender=function(e,t,n){this.matrixWorld.copyPosition(n.matrixWorld)},Object.defineProperty(l.material,"envMap",{get:function(){return this.uniforms.envMap.value}}),r.update(l)),l.material.uniforms.envMap.value=i,l.material.uniforms.backgroundBlurriness.value=n.backgroundBlurriness,l.material.uniforms.backgroundIntensity.value=n.backgroundIntensity,l.material.uniforms.backgroundRotation.value.setFromMatrix4(ii.makeRotationFromEuler(n.backgroundRotation)).transpose(),i.isRenderTargetTexture===!1&&l.material.uniforms.backgroundRotation.value.premultiply(ai),l.material.toneMapped=at.getTransfer(i.colorSpace)!==k,(u!==i||d!==i.version||f!==e.toneMapping)&&(l.material.needsUpdate=!0,u=i,d=i.version,f=e.toneMapping),l.layers.enableAll(),t.unshift(l,l.geometry,l.material,0,0,null)):i&&i.isTexture&&(c===void 0&&(c=new ar(new E(2,2),new O({name:`BackgroundMaterial`,uniforms:ie(ni.background.uniforms),vertexShader:ni.background.vertexShader,fragmentShader:ni.background.fragmentShader,side:0,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),c.geometry.deleteAttribute(`normal`),Object.defineProperty(c.material,"map",{get:function(){return this.uniforms.t2D.value}}),r.update(c)),c.material.uniforms.t2D.value=i,c.material.uniforms.backgroundIntensity.value=n.backgroundIntensity,c.material.toneMapped=at.getTransfer(i.colorSpace)!==k,i.matrixAutoUpdate===!0&&i.updateMatrix(),c.material.uniforms.uvTransform.value.copy(i.matrix),(u!==i||d!==i.version||f!==e.toneMapping)&&(c.material.needsUpdate=!0,u=i,d=i.version,f=e.toneMapping),c.layers.enableAll(),t.unshift(c,c.geometry,c.material,0,0,null))},dispose:function(){l!==void 0&&(l.geometry.dispose(),l.material.dispose(),l=void 0),c!==void 0&&(c.geometry.dispose(),c.material.dispose(),c=void 0)}}}function si(e,t){let n=e.getParameter(e.MAX_VERTEX_ATTRIBS),r={},i=u(null),a=i,o=!1;function s(t){return e.bindVertexArray(t)}function c(t){return e.deleteVertexArray(t)}function l(t,n,i,a){let o=a.wireframe===!0,s=r[n.id];s===void 0&&(s={},r[n.id]=s);let c=t.isInstancedMesh===!0?t.id:0,l=s[c];l===void 0&&(l={},s[c]=l);let d=l[i.id];d===void 0&&(d={},l[i.id]=d);let f=d[o];return f===void 0&&(f=u(e.createVertexArray()),d[o]=f),f}function u(e){let t=[],r=[],i=[];for(let e=0;e<n;e++)t[e]=0,r[e]=0,i[e]=0;return{geometry:null,program:null,wireframe:!1,newAttributes:t,enabledAttributes:r,attributeDivisors:i,object:e,attributes:{},index:null}}function d(e,t,n,r){let i=a.attributes,o=t.attributes,s=0,c=n.getAttributes();for(let t in c)if(c[t].location>=0){let n=i[t],r=o[t];if(r===void 0&&(t===`instanceMatrix`&&e.instanceMatrix&&(r=e.instanceMatrix),t===`instanceColor`&&e.instanceColor&&(r=e.instanceColor)),n===void 0||n.attribute!==r||r&&n.data!==r.data)return!0;s++}return a.attributesNum!==s||a.index!==r}function f(e,t,n,r){let i={},o=t.attributes,s=0,c=n.getAttributes();for(let t in c)if(c[t].location>=0){let n=o[t];n===void 0&&(t===`instanceMatrix`&&e.instanceMatrix&&(n=e.instanceMatrix),t===`instanceColor`&&e.instanceColor&&(n=e.instanceColor));let r={};r.attribute=n,n&&n.data&&(r.data=n.data),i[t]=r,s++}a.attributes=i,a.attributesNum=s,a.index=r}function p(){let e=a.newAttributes;for(let t=0,n=e.length;t<n;t++)e[t]=0}function m(e){h(e,0)}function h(t,n){let r=a.newAttributes,i=a.enabledAttributes,o=a.attributeDivisors;r[t]=1,i[t]===0&&(e.enableVertexAttribArray(t),i[t]=1),o[t]!==n&&(e.vertexAttribDivisor(t,n),o[t]=n)}function g(){let t=a.newAttributes,n=a.enabledAttributes;for(let r=0,i=n.length;r<i;r++)n[r]!==t[r]&&(e.disableVertexAttribArray(r),n[r]=0)}function _(t,n,r,i,a,o,s){s===!0?e.vertexAttribIPointer(t,n,r,a,o):e.vertexAttribPointer(t,n,r,i,a,o)}function v(n,r,i,a){p();let o=a.attributes,s=i.getAttributes(),c=r.defaultAttributeValues;for(let r in s){let i=s[r];if(i.location>=0){let s=o[r];if(s===void 0&&(r===`instanceMatrix`&&n.instanceMatrix&&(s=n.instanceMatrix),r===`instanceColor`&&n.instanceColor&&(s=n.instanceColor)),s!==void 0){let r=s.normalized,o=s.itemSize,c=t.get(s);if(c===void 0)continue;let l=c.buffer,u=c.type,d=c.bytesPerElement,f=u===e.INT||u===e.UNSIGNED_INT||s.gpuType===1013;if(s.isInterleavedBufferAttribute){let t=s.data,c=t.isInterleavedBuffer===!0?t.stride:t.itemSize,p=s.offset;if(t.isInstancedInterleavedBuffer||t.isInstancedBufferAttribute){for(let e=0;e<i.locationSize;e++)h(i.location+e,t.meshPerAttribute);n.isInstancedMesh!==!0&&a._maxInstanceCount===void 0&&(a._maxInstanceCount=t.meshPerAttribute*t.count)}else for(let e=0;e<i.locationSize;e++)m(i.location+e);e.bindBuffer(e.ARRAY_BUFFER,l);for(let e=0;e<i.locationSize;e++)_(i.location+e,o/i.locationSize,u,r,c*d,(p+o/i.locationSize*e)*d,f)}else{if(s.isInstancedBufferAttribute){for(let e=0;e<i.locationSize;e++)h(i.location+e,s.meshPerAttribute);n.isInstancedMesh!==!0&&a._maxInstanceCount===void 0&&(a._maxInstanceCount=s.meshPerAttribute*s.count)}else for(let e=0;e<i.locationSize;e++)m(i.location+e);e.bindBuffer(e.ARRAY_BUFFER,l);for(let e=0;e<i.locationSize;e++)_(i.location+e,o/i.locationSize,u,r,o*d,o/i.locationSize*e*d,f)}}else if(c!==void 0){let t=c[r];if(t!==void 0)switch(t.length){case 2:e.vertexAttrib2fv(i.location,t);break;case 3:e.vertexAttrib3fv(i.location,t);break;case 4:e.vertexAttrib4fv(i.location,t);break;default:e.vertexAttrib1fv(i.location,t)}}}}g()}function y(){b(),o=!0,a!==i&&(a=i,s(a.object))}function b(){i.geometry=null,i.program=null,i.wireframe=!1}return{setup:function(n,r,i,c,u){let p=!1,m=l(n,c,i,r);a!==m&&(a=m,s(a.object)),(p=d(n,c,i,u))&&f(n,c,i,u),u!==null&&t.update(u,e.ELEMENT_ARRAY_BUFFER),(p||o)&&(o=!1,v(n,r,i,c),u!==null&&e.bindBuffer(e.ELEMENT_ARRAY_BUFFER,t.get(u).buffer))},reset:y,resetDefaultState:b,dispose:function(){y();for(let e in r){let t=r[e];for(let e in t){let n=t[e];for(let e in n){let t=n[e];for(let e in t)c(t[e].object),delete t[e];delete n[e]}}delete r[e]}},releaseStatesOfGeometry:function(e){if(r[e.id]===void 0)return;let t=r[e.id];for(let e in t){let n=t[e];for(let e in n){let t=n[e];for(let e in t)c(t[e].object),delete t[e];delete n[e]}}delete r[e.id]},releaseStatesOfObject:function(e){for(let t in r){let n=r[t],i=e.isInstancedMesh===!0?e.id:0,a=n[i];if(a!==void 0){for(let e in a){let t=a[e];for(let e in t)c(t[e].object),delete t[e];delete a[e]}delete n[i],Object.keys(n).length===0&&delete r[t]}}},releaseStatesOfProgram:function(e){for(let t in r){let n=r[t];for(let t in n){let r=n[t];if(r[e.id]===void 0)continue;let i=r[e.id];for(let e in i)c(i[e].object),delete i[e];delete r[e.id]}}},initAttributes:p,enableAttribute:m,disableUnusedAttributes:g}}function ci(e,t,n){let r;this.setMode=function(e){r=e},this.render=function(t,i){e.drawArrays(r,t,i),n.update(i,r,1)},this.renderInstances=function(t,i,a){a!==0&&(e.drawArraysInstanced(r,t,i,a),n.update(i,r,a))},this.renderMultiDraw=function(e,i,a){if(a===0)return;t.get(`WEBGL_multi_draw`).multiDrawArraysWEBGL(r,e,0,i,0,a);let o=0;for(let e=0;e<a;e++)o+=i[e];n.update(o,r,1)}}function li(e,t,n,r){let i;function a(t){if(t===`highp`){if(e.getShaderPrecisionFormat(e.VERTEX_SHADER,e.HIGH_FLOAT).precision>0&&e.getShaderPrecisionFormat(e.FRAGMENT_SHADER,e.HIGH_FLOAT).precision>0)return`highp`;t=`mediump`}return t===`mediump`&&e.getShaderPrecisionFormat(e.VERTEX_SHADER,e.MEDIUM_FLOAT).precision>0&&e.getShaderPrecisionFormat(e.FRAGMENT_SHADER,e.MEDIUM_FLOAT).precision>0?`mediump`:`lowp`}let o=n.precision===void 0?`highp`:n.precision,s=a(o);s!==o&&(de(`WebGLRenderer:`,o,`not supported, using`,s,`instead.`),o=s);let c=n.reversedDepthBuffer===!0&&t.has(`EXT_clip_control`),l=n.logarithmicDepthBuffer===!0&&c===!1;n.reversedDepthBuffer===!0&&c===!1&&de(`WebGLRenderer: Unable to use reversed depth buffer due to missing EXT_clip_control extension. Fallback to default depth buffer.`),n.logarithmicDepthBuffer===!0&&c===!0&&de(`WebGLRenderer: Logarithmic depth buffer is ignored when reversed depth buffer is enabled.`);let u=e.getParameter(e.MAX_TEXTURE_IMAGE_UNITS),d=e.getParameter(e.MAX_VERTEX_TEXTURE_IMAGE_UNITS),f=e.getParameter(e.MAX_TEXTURE_SIZE),p=e.getParameter(e.MAX_CUBE_MAP_TEXTURE_SIZE),m=e.getParameter(e.MAX_VERTEX_ATTRIBS),h=e.getParameter(e.MAX_VERTEX_UNIFORM_VECTORS),g=e.getParameter(e.MAX_VARYING_VECTORS),_=e.getParameter(e.MAX_FRAGMENT_UNIFORM_VECTORS),v=e.getParameter(e.MAX_SAMPLES),y=e.getParameter(e.SAMPLES);return{isWebGL2:!0,getMaxAnisotropy:function(){if(i!==void 0)return i;if(t.has(`EXT_texture_filter_anisotropic`)===!0){let n=t.get(`EXT_texture_filter_anisotropic`);i=e.getParameter(n.MAX_TEXTURE_MAX_ANISOTROPY_EXT)}else i=0;return i},getMaxPrecision:a,textureFormatReadable:function(t){return t===1023||r.convert(t)===e.getParameter(e.IMPLEMENTATION_COLOR_READ_FORMAT)},textureTypeReadable:function(n){let i=n===1016&&(t.has(`EXT_color_buffer_half_float`)||t.has(`EXT_color_buffer_float`));return!(n!==1009&&n!==1015&&!i&&r.convert(n)!==e.getParameter(e.IMPLEMENTATION_COLOR_READ_TYPE))},precision:o,logarithmicDepthBuffer:l,reversedDepthBuffer:c,maxTextures:u,maxVertexTextures:d,maxTextureSize:f,maxCubemapSize:p,maxAttributes:m,maxVertexUniforms:h,maxVaryings:g,maxFragmentUniforms:_,maxSamples:v,samples:y}}function ui(e){let t=this,n=null,r=0,i=!1,a=!1,o=new et,s=new R,c={value:null,needsUpdate:!1};this.uniform=c,this.numPlanes=0,this.numIntersection=0,this.init=function(e,t){let n=e.length!==0||t||r!==0||i;return i=t,r=e.length,n},this.beginShadows=function(){a=!0,l(null)},this.endShadows=function(){a=!1},this.setGlobalState=function(e,t){n=l(e,t,0)},this.setState=function(o,s,u){let d=o.clippingPlanes,f=o.clipIntersection,p=o.clipShadows,m=e.get(o);if(!i||d===null||d.length===0||a&&!p)a?l(null):(c.value!==n&&(c.value=n,c.needsUpdate=r>0),t.numPlanes=r,t.numIntersection=0);else{let e=a?0:r,t=e*4,i=m.clippingState||null;c.value=i,i=l(d,s,t,u);for(let e=0;e!==t;++e)i[e]=n[e];m.clippingState=i,this.numIntersection=f?this.numPlanes:0,this.numPlanes+=e}};function l(e,n,r,i){let a=e===null?0:e.length,l=null;if(a!==0){if(l=c.value,i!==!0||l===null){let t=r+a*4,i=n.matrixWorldInverse;s.getNormalMatrix(i),(l===null||l.length<t)&&(l=new Float32Array(t));for(let t=0,n=r;t!==a;++t,n+=4)o.copy(e[t]).applyMatrix4(i,s),o.normal.toArray(l,n),l[n+3]=o.constant}c.value=l,c.needsUpdate=!0}return t.numPlanes=a,t.numIntersection=0,l}}var di=class extends v{constructor(e=1,t={}){super(e,e,t),this.isWebGLCubeRenderTarget=!0;let n={width:e,height:e,depth:1},r=[n,n,n,n,n,n];this.texture=new or(r),this._setTextureOptions(t),this.texture.isRenderTargetTexture=!0}fromEquirectangularTexture(e,t){this.texture.type=t.type,this.texture.colorSpace=t.colorSpace,this.texture.generateMipmaps=t.generateMipmaps,this.texture.minFilter=t.minFilter,this.texture.magFilter=t.magFilter;let n={uniforms:{tEquirect:{value:null}},vertexShader:`

				varying vec3 vWorldDirection;

				vec3 transformDirection( in vec3 dir, in mat4 matrix ) {

					return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );

				}

				void main() {

					vWorldDirection = transformDirection( position, modelMatrix );

					#include <begin_vertex>
					#include <project_vertex>

				}
			`,fragmentShader:`

				uniform sampler2D tEquirect;

				varying vec3 vWorldDirection;

				#include <common>

				void main() {

					vec3 direction = normalize( vWorldDirection );

					vec2 sampleUV = equirectUv( direction );

					gl_FragColor = texture2D( tEquirect, sampleUV );

				}
			`},r=new ft(5,5,5),i=new O({name:`CubemapFromEquirect`,uniforms:ie(n.uniforms),vertexShader:n.vertexShader,fragmentShader:n.fragmentShader,side:1,blending:0});i.uniforms.tEquirect.value=t;let a=new ar(r,i),o=t.minFilter;return t.minFilter===1008&&(t.minFilter=_t),new cr(1,10,this).update(e,a),t.minFilter=o,a.geometry.dispose(),a.material.dispose(),this}clear(e,t=!0,n=!0,r=!0){let i=e.getRenderTarget();for(let i=0;i<6;i++)e.setRenderTarget(this,i),e.clear(t,n,r);e.setRenderTarget(i)}},fi=256,pi=3,mi=20,hi=256,gi=16,_i=3,ea=new L,ta=new z,na=class e{constructor(e){this._renderer=e,this._cubeSize=0,this._sourceTarget=null,this._cubeCamera=new cr(1,10,null),this._boxMesh=new ar(new ft(5,5,5),null),this._cubemapMaterial=null,this._equirectMaterial=null,this._blurMaterial=null,this._ggxMaterial=null,this._integrationMaterial=null}fromScene(e,t=0,n=.1,r=100,i={}){let{size:a=256,position:o=ea}=i,s=this._renderer;this._setSize(a);let c=this._allocateTarget(),l=this._getSourceTarget(!0);t>0&&(l.texture.mipmapsAutoUpdate=!1);let u=s.autoClear,d=s.autoClearColor,f=s.autoClearDepth,p=s.autoClearStencil,m=e.background;s.autoClear=!0,s.autoClearColor=!0,s.autoClearDepth=!0,s.autoClearStencil=!0,m===null&&(e.background=s.getClearColor(ta));let h=new cr(n,r,l);return h.position.copy(o),h.update(s,e),s.autoClear=u,s.autoClearColor=d,s.autoClearDepth=f,s.autoClearStencil=p,e.background=m,t>0&&(l.texture.mipmapsAutoUpdate=!0,this._blur(c,t)),this._applyPMREM(c),c}fromEquirectangular(e,t=null){return this._fromTexture(e,t)}fromCubemap(e,t=null){return this._fromTexture(e,t)}compileCubemapShader(){this._cubemapMaterial===null&&(this._cubemapMaterial=la(),this._compileMaterial(this._cubemapMaterial))}compileEquirectangularShader(){this._equirectMaterial===null&&(this._equirectMaterial=ca(),this._compileMaterial(this._equirectMaterial))}dispose(){this._sourceTarget!==null&&this._sourceTarget.dispose(),this._cubemapMaterial!==null&&this._cubemapMaterial.dispose(),this._equirectMaterial!==null&&this._equirectMaterial.dispose(),this._blurMaterial!==null&&this._blurMaterial.dispose(),this._ggxMaterial!==null&&this._ggxMaterial.dispose(),this._integrationMaterial!==null&&this._integrationMaterial.dispose(),this._boxMesh.geometry.dispose()}static lodToRoughness(e,t){return t>0?1-Math.sqrt(1-e/t):0}_setSize(e){this._cubeSize=Math.max(fi,M(e))}_fromTexture(e,t){e.mapping===301||e.mapping===302?this._setSize(e.image.length===0?fi:e.image[0].width||e.image[0].image.width):this._setSize(e.image.width/4);let n=t||this._allocateTarget();return this._textureToCubemap(e),this._applyPMREM(n),n}_allocateTarget(){let e=this._cubeSize,t=ra(e,!1,!1),n=Math.log2(e)-pi;for(let r=0;r<=n;r++)t.texture.mipmaps.push({width:e>>r,height:e>>r});return t.texture.name=`PMREM`,t.texture.isPMREMTexture=!0,t}_getSourceTarget(e=!1){let t=this._cubeSize,n=this._sourceTarget;return(n===null||n.width!==t||e&&n.depthBuffer===!1)&&(n!==null&&n.dispose(),this._sourceTarget=ra(t,!0,e)),this._sourceTarget}_compileMaterial(e){this._boxMesh.material=e,this._renderer.compile(this._boxMesh,this._cubeCamera.children[0])}_renderCube(e,t,n){let r=this._boxMesh,i=this._cubeCamera;r.material=n,i.renderTarget=e,i.activeMipmapLevel=t;let a=e.width>>t;e.viewport.set(0,0,a,a),i.update(this._renderer,r),e.viewport.set(0,0,e.width,e.height)}_textureToCubemap(e){let t;e.mapping===301||e.mapping===302?(this._cubemapMaterial===null&&(this._cubemapMaterial=la()),t=this._cubemapMaterial,t.uniforms.flipEnvMap.value=e.isRenderTargetTexture===!1?-1:1):(this._equirectMaterial===null&&(this._equirectMaterial=ca()),t=this._equirectMaterial),t.uniforms.envMap.value=e,this._renderCube(this._getSourceTarget(),0,t)}_applyPMREM(t){this._ggxMaterial===null&&(this._ggxMaterial=aa(),this._integrationMaterial=oa());let n=this._cubeSize,r=t.texture.mipmaps.length-1,i=this._ggxMaterial.uniforms;i.envMap.value=this._sourceTarget.texture;let a=this._integrationMaterial.uniforms;a.envMap.value=this._sourceTarget.texture,a.sourceLod.value=Math.log2(n/gi);for(let o=0;o<=r;o++){let s=e.lodToRoughness(o,r);if(o>r-_i)a.roughness.value=s,this._renderCube(t,o,this._integrationMaterial);else{let e=s>0?Math.log2(n)+.5*Math.log2(6/(hi*s**4))+.5:0;i.roughness.value=s,i.lodBias.value=e,this._renderCube(t,o,this._ggxMaterial)}}}_blur(e,t){this._blurMaterial===null&&(this._blurMaterial=sa());let n=this._blurMaterial,r=n.uniforms,i=this._sourceTarget;r.sigma.value=Math.min(t,Math.PI)/Math.SQRT2,r.envMap.value=i.texture,this._renderCube(e,0,n),r.envMap.value=e.texture,this._renderCube(i,0,n)}};function ra(e,t,n){return new di(e,{minFilter:ln,generateMipmaps:t,type:C,colorSpace:en,depthBuffer:n})}function ia(e,t,n){return new O({name:e,uniforms:t,vertexShader:K.cube_vert,fragmentShader:n,side:1,blending:0,depthTest:!1,depthWrite:!1})}function aa(){return ia(`PMREMGGXConvolution`,{envMap:{value:null},roughness:{value:0},lodBias:{value:0}},`

		#define GGX_SAMPLES ${hi}u

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float roughness;
		uniform float lodBias;

		#include <common>

		// Van der Corput radical inverse
		float radicalInverse_VdC( uint bits ) {

			bits = ( bits << 16u ) | ( bits >> 16u );
			bits = ( ( bits & 0x55555555u ) << 1u ) | ( ( bits & 0xAAAAAAAAu ) >> 1u );
			bits = ( ( bits & 0x33333333u ) << 2u ) | ( ( bits & 0xCCCCCCCCu ) >> 2u );
			bits = ( ( bits & 0x0F0F0F0Fu ) << 4u ) | ( ( bits & 0xF0F0F0F0u ) >> 4u );
			bits = ( ( bits & 0x00FF00FFu ) << 8u ) | ( ( bits & 0xFF00FF00u ) >> 8u );
			return float( bits ) * 2.3283064365386963e-10; // / 0x100000000

		}

		// Hammersley sequence
		vec2 hammersley( uint i, uint N ) {

			return vec2( float( i ) / float( N ), radicalInverse_VdC( i ) );

		}

		void main() {

			vec3 N = normalize( vWorldDirection );

			// For very low roughness, just sample the environment directly
			if ( roughness < 0.001 ) {

				gl_FragColor = vec4( textureLod( envMap, N, 0.0 ).rgb, 1.0 );
				return;

			}

			float alpha = roughness * roughness;
			float alpha2 = alpha * alpha;

			// Tangent space basis for VNDF sampling
			vec3 up = abs( N.z ) < 0.999 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
			vec3 tangent = normalize( cross( up, N ) );
			vec3 bitangent = cross( N, tangent );

			vec3 prefilteredColor = vec3( 0.0 );
			float totalWeight = 0.0;

			for ( uint i = 0u; i < GGX_SAMPLES; i ++ ) {

				vec2 Xi = hammersley( i, GGX_SAMPLES );

				// With V = N, sample the reflected direction directly.
				float invQ = 1.0 / ( 1.0 - Xi.x + alpha2 * Xi.x );
				float NdotL = ( 1.0 - Xi.x - alpha2 * Xi.x ) * invQ;

				if ( NdotL > 0.0 ) {

					float phi = 2.0 * PI * Xi.y;
					float sinTheta = 2.0 * alpha * sqrt( Xi.x * ( 1.0 - Xi.x ) ) * invQ;
					vec3 L = N * NdotL + ( tangent * cos( phi ) + bitangent * sin( phi ) ) * sinTheta;

					// Match the source mip to the sample's solid angle. The terms
					// independent of the sample are precomputed in lodBias.
					float d = alpha2 * invQ;
					float lod = max( log2( d ) + lodBias, 0.0 );

					// Weight by NdotL for the split-sum approximation
					prefilteredColor += textureLod( envMap, L, lod ).rgb * NdotL;
					totalWeight += NdotL;

				}

			}

			gl_FragColor = vec4( prefilteredColor / totalWeight, 1.0 );

		}
	`)}function oa(){return ia(`PMREMGGXIntegration`,{envMap:{value:null},roughness:{value:0},sourceLod:{value:0},sourceSize:{value:gi}},`

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float roughness;
		uniform float sourceLod;
		uniform int sourceSize;

		void main() {

			vec3 N = normalize( vWorldDirection );

			float alpha = roughness * roughness;
			float alpha2 = alpha * alpha;

			float texelSize = 2.0 / float( sourceSize );

			vec3 prefilteredColor = vec3( 0.0 );
			float totalWeight = 0.0;

			// Pair opposite texels: only the one in N's hemisphere contributes.
			for ( int face = 0; face < 3; face ++ ) {

				for ( int y = 0; y < sourceSize; y ++ ) {

					for ( int x = 0; x < sourceSize; x ++ ) {

						vec2 uv = ( vec2( x, y ) + 0.5 ) * texelSize - 1.0;
						vec3 texelDirection = face == 0 ? vec3( 1.0, uv ) : ( face == 1 ? vec3( uv.x, 1.0, uv.y ) : vec3( uv, 1.0 ) );

						float invDistance = inversesqrt( 1.0 + dot( uv, uv ) );
						float NdotL = dot( N, texelDirection );
						texelDirection *= NdotL < 0.0 ? - 1.0 : 1.0;
						NdotL = abs( NdotL ) * invDistance;

						// With V = N, NdotH squared is ( 1 + NdotL ) / 2. Common factors
						// in the GGX distribution and texel solid angle cancel when normalized.
						float d = 1.0 + alpha2 + ( alpha2 - 1.0 ) * NdotL;
						float weight = NdotL * invDistance * invDistance * invDistance / ( d * d );

						prefilteredColor += textureLod( envMap, texelDirection, sourceLod ).rgb * weight;
						totalWeight += weight;

					}

				}

			}

			gl_FragColor = vec4( prefilteredColor / totalWeight, 1.0 );

		}
	`)}function sa(){return ia(`PMREMSphericalGaussianBlur`,{envMap:{value:null},sigma:{value:0}},`

		#define SAMPLES ${mi}
		#define GOLDEN_ANGLE 2.39996322973

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float sigma;

		#include <common>

		void main() {

			vec3 outputDirection = normalize( vWorldDirection );

			vec3 up = abs( outputDirection.z ) < 0.999 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
			vec3 tangent = normalize( cross( up, outputDirection ) );
			vec3 bitangent = cross( outputDirection, tangent );

			// Truncate the kernel at three standard deviations or at the antipode.
			float thetaMax = min( 3.0 * sigma, PI );
			float truncation = 1.0 - exp( - 0.5 * thetaMax * thetaMax / ( sigma * sigma ) );

			vec3 accumColor = vec3( 0.0 );
			float accumWeight = 0.0;

			for ( int i = 0; i < SAMPLES; i ++ ) {

				// Stratified inverse-CDF sampling of the Gaussian, placed on a golden-angle spiral.
				float stratum = ( float( i ) + 0.5 ) / float( SAMPLES );
				float theta = sigma * sqrt( - 2.0 * log( 1.0 - stratum * truncation ) );
				float phi = float( i ) * GOLDEN_ANGLE;

				vec3 offset = cos( phi ) * tangent + sin( phi ) * bitangent;
				vec3 sampleDirection = cos( theta ) * outputDirection + sin( theta ) * offset;

				// Correct the planar sample density to solid angle.
				float weight = sin( theta ) / theta;

				accumColor += weight * textureLod( envMap, sampleDirection, 0.0 ).rgb;
				accumWeight += weight;

			}

			gl_FragColor = vec4( accumColor / accumWeight, 1.0 );

		}
	`)}function ca(){return ia(`PMREMEquirectangularToCubemap`,{envMap:{value:null}},`

		varying vec3 vWorldDirection;

		uniform sampler2D envMap;

		#include <common>

		void main() {

			// Average four subpixel samples to preserve small, bright features.
			vec3 direction = normalize( vWorldDirection );
			vec3 dx = dFdx( direction ) * 0.25;
			vec3 dy = dFdy( direction ) * 0.25;

			vec3 color = textureLod( envMap, equirectUv( normalize( direction - dx - dy ) ), 0.0 ).rgb;
			color += textureLod( envMap, equirectUv( normalize( direction + dx - dy ) ), 0.0 ).rgb;
			color += textureLod( envMap, equirectUv( normalize( direction - dx + dy ) ), 0.0 ).rgb;
			color += textureLod( envMap, equirectUv( normalize( direction + dx + dy ) ), 0.0 ).rgb;
			gl_FragColor = vec4( color * 0.25, 1.0 );

		}
	`)}function la(){return ia(`PMREMCubemapToCubemap`,{envMap:{value:null},flipEnvMap:{value:-1}},`

		varying vec3 vWorldDirection;

		uniform samplerCube envMap;
		uniform float flipEnvMap;

		void main() {

			gl_FragColor = vec4( textureCube( envMap, vec3( flipEnvMap * vWorldDirection.x, vWorldDirection.yz ) ).rgb, 1.0 );

		}
	`)}function ua(e){let t=new WeakMap,n=new WeakMap,r=null;function i(n){if(n&&n.isTexture){let r=n.mapping;if(r===303||r===304){if(t.has(n))return o(t.get(n).texture,n.mapping);{let r=n.image;if(r&&r.height>0){let i=new di(r.height);return i.fromEquirectangularTexture(e,n),t.set(n,i),n.addEventListener(`dispose`,c),o(i.texture,n.mapping)}return null}}}return n}function a(t){if(t&&t.isTexture&&t.isPMREMTexture!==!0){let i=t.mapping,a=i===303||i===304,o=i===301||i===302;if(a||o){let i=n.get(t),c=i===void 0?0:i.texture.pmremVersion;if(t.isRenderTargetTexture&&t.pmremVersion!==c)return r===null&&(r=new na(e)),i=a?r.fromEquirectangular(t,i):r.fromCubemap(t,i),i.texture.pmremVersion=t.pmremVersion,n.set(t,i),i.texture;if(i!==void 0)return i.texture;{let c=t.image;return a&&c&&c.height>0||o&&c&&s(c)?(r===null&&(r=new na(e)),i=a?r.fromEquirectangular(t):r.fromCubemap(t),i.texture.pmremVersion=t.pmremVersion,n.set(t,i),t.addEventListener(`dispose`,l),i.texture):null}}}return t}function o(e,t){return t===303?e.mapping=301:t===304&&(e.mapping=302),e}function s(e){let t=0;for(let n=0;n<6;n++)e[n]!==void 0&&t++;return t===6}function c(e){let n=e.target;n.removeEventListener(`dispose`,c);let r=t.get(n);r!==void 0&&(t.delete(n),r.dispose())}function l(e){let t=e.target;t.removeEventListener(`dispose`,l);let r=n.get(t);r!==void 0&&(n.delete(t),r.dispose())}return{get:function(e,t=!1){return e==null?null:t?a(e):i(e)},dispose:function(){t=new WeakMap,n=new WeakMap,r!==null&&(r.dispose(),r=null)}}}function da(e){let t={};function n(n){if(t[n]!==void 0)return t[n];let r=e.getExtension(n);return t[n]=r,r}return{has:function(e){return n(e)!==null},init:function(){n(`EXT_color_buffer_float`),n(`WEBGL_clip_cull_distance`),n(`OES_texture_float_linear`),n(`EXT_color_buffer_half_float`),n(`WEBGL_multisampled_render_to_texture`),n(`WEBGL_render_shared_exponent`)},get:function(e){let t=n(e);return t===null&&fr(`WebGLRenderer: `+e+` extension not supported.`),t}}}function fa(e,t,n,r){let i={},a=new WeakMap,o=new FinalizationRegistry(e=>delete i[e]);function s(e){c(e.target)}function c(e){e.index!==null&&t.remove(e.index);for(let n in e.attributes)t.remove(e.attributes[n]);e.removeEventListener(`dispose`,s),delete i[e.id],o.unregister(e);let c=a.get(e);c&&(t.remove(c),a.delete(e)),r.releaseStatesOfGeometry(e),e.isInstancedBufferGeometry===!0&&delete e._maxInstanceCount,n.memory.geometries--}function l(e){let n=e.index,r=e.attributes.position,i=0;if(r===void 0)return;let o=n===null?r.array.length/3-1:n.array.length,s=new(r.count>=65535?nr:U)(Math.ceil(o/3)*6,1),c=s.array;if(n!==null){let e=n.array;i=n.version;for(let t=0,n=0;t<o;t+=3){let r=e[t+0],i=e[t+1],a=e[t+2];c[n++]=r,c[n++]=i,c[n++]=i,c[n++]=a,c[n++]=a,c[n++]=r}}else{i=r.version;for(let e=0,t=0;e<o;e+=3){let n=e+0,r=e+1,i=e+2;c[t++]=n,c[t++]=r,c[t++]=r,c[t++]=i,c[t++]=i,c[t++]=n}}s.version=i;let l=a.get(e);l&&t.remove(l),a.set(e,s)}return{get:function(e,t){return i[t.id]===void 0&&(t.addEventListener(`dispose`,s),i[t.id]=new WeakRef(t),o.register(t,t.id,t),n.memory.geometries++),t},update:function(n){let r=n.attributes;for(let n in r)t.update(r[n],e.ARRAY_BUFFER)},getWireframeAttribute:function(e){let t=a.get(e);if(t){let n=e.index;n!==null&&t.version<n.version&&l(e)}else l(e);return a.get(e)},dispose:function(){for(let e in i){let t=i[e].deref();t!==void 0&&c(t)}}}}function pa(e,t,n){let r,i,a;this.setMode=function(e){r=e},this.setIndex=function(e){i=e.type,a=e.bytesPerElement},this.render=function(t,o){e.drawElements(r,o,i,t*a),n.update(o,r,1)},this.renderInstances=function(t,o,s){s!==0&&(e.drawElementsInstanced(r,o,i,t*a,s),n.update(o,r,s))},this.renderMultiDraw=function(e,a,o){if(o===0)return;t.get(`WEBGL_multi_draw`).multiDrawElementsWEBGL(r,a,0,i,e,0,o);let s=0;for(let e=0;e<o;e++)s+=a[e];n.update(s,r,1)}}function ma(e){let t={geometries:0,textures:0},n={frame:0,calls:0,triangles:0,points:0,lines:0};return{memory:t,render:n,programs:null,autoReset:!0,reset:function(){n.calls=0,n.triangles=0,n.points=0,n.lines=0},update:function(t,r,i){switch(n.calls++,r){case e.TRIANGLES:n.triangles+=t/3*i;break;case e.LINES:n.lines+=t/2*i;break;case e.LINE_STRIP:n.lines+=i*(t-1);break;case e.LINE_LOOP:n.lines+=i*t;break;case e.POINTS:n.points+=i*t;break;default:on(`WebGLInfo: Unknown draw mode:`,r)}}}}function ha(e,t,n){let r=new WeakMap,i=new p;return{update:function(a,o,s){let c=a.morphTargetInfluences,l=o.morphAttributes.position||o.morphAttributes.normal||o.morphAttributes.color,u=l===void 0?0:l.length,d=r.get(o);if(d===void 0||d.count!==u){d!==void 0&&d.texture.dispose();let e=o.morphAttributes.position!==void 0,n=o.morphAttributes.normal!==void 0,a=o.morphAttributes.color!==void 0,s=o.morphAttributes.position||[],c=o.morphAttributes.normal||[],l=o.morphAttributes.color||[],f=0;e===!0&&(f=1),n===!0&&(f=2),a===!0&&(f=3);let p=o.attributes.position.count*f,m=1;p>t.maxTextureSize&&(m=Math.ceil(p/t.maxTextureSize),p=t.maxTextureSize);let h=new Float32Array(p*m*4*u),g=new ir(h,p,m,u);g.type=ur,g.needsUpdate=!0;let _=f*4;for(let t=0;t<u;t++){let r=s[t],o=c[t],u=l[t],d=p*m*4*t;for(let t=0;t<r.count;t++){let s=t*_;e===!0&&(i.fromBufferAttribute(r,t),h[d+s+0]=i.x,h[d+s+1]=i.y,h[d+s+2]=i.z,h[d+s+3]=0),n===!0&&(i.fromBufferAttribute(o,t),h[d+s+4]=i.x,h[d+s+5]=i.y,h[d+s+6]=i.z,h[d+s+7]=0),a===!0&&(i.fromBufferAttribute(u,t),h[d+s+8]=i.x,h[d+s+9]=i.y,h[d+s+10]=i.z,h[d+s+11]=u.itemSize===4?i.w:1)}}d={count:u,texture:g,size:new sr(p,m)},r.set(o,d);function v(){g.dispose(),r.delete(o),o.removeEventListener(`dispose`,v)}o.addEventListener(`dispose`,v)}if(a.isInstancedMesh===!0&&a.morphTexture!==null)s.getUniforms().setValue(e,`morphTexture`,a.morphTexture,n);else{let t=0;for(let e=0;e<c.length;e++)t+=c[e];let n=o.morphTargetsRelative?1:1-t;s.getUniforms().setValue(e,`morphTargetBaseInfluence`,n),s.getUniforms().setValue(e,`morphTargetInfluences`,c)}s.getUniforms().setValue(e,`morphTargetsTexture`,d.texture,n),s.getUniforms().setValue(e,`morphTargetsTextureSize`,d.size)}}}function ga(e,t,n,r,i){let a=new WeakMap;function o(e){let t=e.target;t.removeEventListener(`dispose`,o),r.releaseStatesOfObject(t),n.remove(t.instanceMatrix),t.instanceColor!==null&&n.remove(t.instanceColor)}return{update:function(r){let s=i.render.frame,c=r.geometry,l=t.get(r,c);if(a.get(l)!==s&&(t.update(l),a.set(l,s)),r.isInstancedMesh&&(r.hasEventListener(`dispose`,o)===!1&&r.addEventListener(`dispose`,o),a.get(r)!==s&&(n.update(r.instanceMatrix,e.ARRAY_BUFFER),r.instanceColor!==null&&n.update(r.instanceColor,e.ARRAY_BUFFER),a.set(r,s))),r.isSkinnedMesh){let e=r.skeleton;a.get(e)!==s&&(e.update(),a.set(e,s))}return l},dispose:function(){a=new WeakMap}}}var _a={1:`LINEAR_TONE_MAPPING`,2:`REINHARD_TONE_MAPPING`,3:`CINEON_TONE_MAPPING`,4:`ACES_FILMIC_TONE_MAPPING`,6:`AGX_TONE_MAPPING`,7:`NEUTRAL_TONE_MAPPING`,5:`CUSTOM_TONE_MAPPING`};function eo(e,t,n,r,i,a){let o=new v(t,n,{type:e,depthBuffer:i,stencilBuffer:a,samples:r?4:0,storeMultisampledDepthBuffer:!1,storeMultisampledStencilBuffer:!1,resolveDepthBuffer:!1,resolveStencilBuffer:!1}),s=null,c=null,l=null,u=new W;u.setAttribute(`position`,new I([-1,3,0,-1,-1,0,3,-1,0],3)),u.setAttribute(`uv`,new I([0,2,0,0,2,0],2));let d=new x({uniforms:{tDiffuse:{value:null}},vertexShader:`
			precision highp float;

			uniform mat4 modelViewMatrix;
			uniform mat4 projectionMatrix;

			attribute vec3 position;
			attribute vec2 uv;

			varying vec2 vUv;

			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			}`,fragmentShader:`
			precision highp float;

			uniform sampler2D tDiffuse;

			varying vec2 vUv;

			#include <tonemapping_pars_fragment>
			#include <colorspace_pars_fragment>

			void main() {
				gl_FragColor = texture2D( tDiffuse, vUv );

				#ifdef LINEAR_TONE_MAPPING
					gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );
				#elif defined( REINHARD_TONE_MAPPING )
					gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );
				#elif defined( CINEON_TONE_MAPPING )
					gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );
				#elif defined( ACES_FILMIC_TONE_MAPPING )
					gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );
				#elif defined( AGX_TONE_MAPPING )
					gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );
				#elif defined( NEUTRAL_TONE_MAPPING )
					gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );
				#elif defined( CUSTOM_TONE_MAPPING )
					gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );
				#endif

				#ifdef SRGB_TRANSFER
					gl_FragColor = sRGBTransferOETF( gl_FragColor );
				#endif
			}`,depthTest:!1,depthWrite:!1}),f=new ar(u,d),p=new fe(-1,1,1,-1,0,1),m=null,h=null,g=!1,_,y=null,b=[],S=!1;this.setSize=function(e,t){o.setSize(e,t),s!==null&&s.setSize(e,t),c!==null&&c.setSize(e,t);for(let n=0;n<b.length;n++){let r=b[n];r.setSize&&r.setSize(e,t)}},this.setEffects=function(e){b=e,S=b.length>0&&b[0].isRenderPass===!0;let t=o.width,n=o.height;b.length>0&&s===null&&(s=new v(t,n,{type:C,depthBuffer:!1,stencilBuffer:!1}),c=new v(t,n,{type:C,depthBuffer:!1,stencilBuffer:!1}));let r=i===!0&&b.some(e=>e.needsDepthTexture===!0);r!==(o.depthTexture!==null)&&(r===!0&&l===null&&(l=new sn(t,n),a===!0&&(l.format=re,l.type=tn)),o.dispose(),o.depthTexture=r?l:null,o.resolveDepthBuffer=r,o.storeMultisampledDepthBuffer=r);for(let e=0;e<b.length;e++){let i=b[e];i.setSize&&i.setSize(t,n),r&&i.needsDepthTexture===!0&&i.setDepthTexture&&i.setDepthTexture(l)}},this.begin=function(e,t){if(g||e.toneMapping===0&&b.length===0)return!1;if(y=t,t!==null){let e=t.width,n=t.height;(o.width!==e||o.height!==n)&&this.setSize(e,n)}return S===!1&&e.setRenderTarget(o),_=e.toneMapping,e.toneMapping=0,!0},this.hasRenderPass=function(){return S},this.end=function(e,t){e.toneMapping=_,g=!0;let n=o,r=s;for(let i=0;i<b.length;i++){let a=b[i];a.enabled!==!1&&(a.render(e,r,n,t),a.needsSwap!==!1&&(n=r,r=r===s?c:s))}if(m!==e.outputColorSpace||h!==e.toneMapping){m=e.outputColorSpace,h=e.toneMapping,d.defines={},at.getTransfer(m)===`srgb`&&(d.defines.SRGB_TRANSFER=``);let t=_a[h];t&&(d.defines[t]=``),d.needsUpdate=!0}d.uniforms.tDiffuse.value=n.texture,e.setRenderTarget(y),e.render(f,p),y=null,g=!1},this.isCompositing=function(){return g},this.dispose=function(){o.dispose(),s!==null&&s.dispose(),c!==null&&c.dispose(),u.dispose(),d.dispose()}}var to=new ct,no=new sn(1,1),ro=new ut(1),io=new ir,ao=new f,oo=new or,so=[],co=[],lo=new Float32Array(16),uo=new Float32Array(9),fo=new Float32Array(4);function po(e,t,n){let r=e[0];if(r<=0||r>0)return e;let i=t*n,a=so[i];if(a===void 0&&(a=new Float32Array(i),so[i]=a),t!==0){r.toArray(a,0);for(let r=1,i=0;r!==t;++r)i+=n,e[r].toArray(a,i)}return a}function mo(e,t){if(e.length!==t.length)return!1;for(let n=0,r=e.length;n<r;n++)if(e[n]!==t[n])return!1;return!0}function ho(e,t){for(let n=0,r=t.length;n<r;n++)e[n]=t[n]}function go(e,t){let n=co[t];n===void 0&&(n=new Int32Array(t),co[t]=n);for(let r=0;r!==t;++r)n[r]=e.allocateTextureUnit();return n}function _o(e,t){let n=this.cache;n[0]!==t&&(e.uniform1f(this.addr,t),n[0]=t)}function es(e,t){let n=this.cache;if(t.x!==void 0)(n[0]!==t.x||n[1]!==t.y)&&(e.uniform2f(this.addr,t.x,t.y),n[0]=t.x,n[1]=t.y);else{if(mo(n,t))return;e.uniform2fv(this.addr,t),ho(n,t)}}function ts(e,t){let n=this.cache;if(t.x!==void 0)(n[0]!==t.x||n[1]!==t.y||n[2]!==t.z)&&(e.uniform3f(this.addr,t.x,t.y,t.z),n[0]=t.x,n[1]=t.y,n[2]=t.z);else if(t.r!==void 0)(n[0]!==t.r||n[1]!==t.g||n[2]!==t.b)&&(e.uniform3f(this.addr,t.r,t.g,t.b),n[0]=t.r,n[1]=t.g,n[2]=t.b);else{if(mo(n,t))return;e.uniform3fv(this.addr,t),ho(n,t)}}function ns(e,t){let n=this.cache;if(t.x!==void 0)(n[0]!==t.x||n[1]!==t.y||n[2]!==t.z||n[3]!==t.w)&&(e.uniform4f(this.addr,t.x,t.y,t.z,t.w),n[0]=t.x,n[1]=t.y,n[2]=t.z,n[3]=t.w);else{if(mo(n,t))return;e.uniform4fv(this.addr,t),ho(n,t)}}function rs(e,t){let n=this.cache,r=t.elements;if(r===void 0){if(mo(n,t))return;e.uniformMatrix2fv(this.addr,!1,t),ho(n,t)}else{if(mo(n,r))return;fo.set(r),e.uniformMatrix2fv(this.addr,!1,fo),ho(n,r)}}function is(e,t){let n=this.cache,r=t.elements;if(r===void 0){if(mo(n,t))return;e.uniformMatrix3fv(this.addr,!1,t),ho(n,t)}else{if(mo(n,r))return;uo.set(r),e.uniformMatrix3fv(this.addr,!1,uo),ho(n,r)}}function as(e,t){let n=this.cache,r=t.elements;if(r===void 0){if(mo(n,t))return;e.uniformMatrix4fv(this.addr,!1,t),ho(n,t)}else{if(mo(n,r))return;lo.set(r),e.uniformMatrix4fv(this.addr,!1,lo),ho(n,r)}}function os(e,t){let n=this.cache;n[0]!==t&&(e.uniform1i(this.addr,t),n[0]=t)}function ss(e,t){let n=this.cache;if(t.x!==void 0)(n[0]!==t.x||n[1]!==t.y)&&(e.uniform2i(this.addr,t.x,t.y),n[0]=t.x,n[1]=t.y);else{if(mo(n,t))return;e.uniform2iv(this.addr,t),ho(n,t)}}function cs(e,t){let n=this.cache;if(t.x!==void 0)(n[0]!==t.x||n[1]!==t.y||n[2]!==t.z)&&(e.uniform3i(this.addr,t.x,t.y,t.z),n[0]=t.x,n[1]=t.y,n[2]=t.z);else{if(mo(n,t))return;e.uniform3iv(this.addr,t),ho(n,t)}}function ls(e,t){let n=this.cache;if(t.x!==void 0)(n[0]!==t.x||n[1]!==t.y||n[2]!==t.z||n[3]!==t.w)&&(e.uniform4i(this.addr,t.x,t.y,t.z,t.w),n[0]=t.x,n[1]=t.y,n[2]=t.z,n[3]=t.w);else{if(mo(n,t))return;e.uniform4iv(this.addr,t),ho(n,t)}}function us(e,t){let n=this.cache;n[0]!==t&&(e.uniform1ui(this.addr,t),n[0]=t)}function ds(e,t){let n=this.cache;if(t.x!==void 0)(n[0]!==t.x||n[1]!==t.y)&&(e.uniform2ui(this.addr,t.x,t.y),n[0]=t.x,n[1]=t.y);else{if(mo(n,t))return;e.uniform2uiv(this.addr,t),ho(n,t)}}function fs(e,t){let n=this.cache;if(t.x!==void 0)(n[0]!==t.x||n[1]!==t.y||n[2]!==t.z)&&(e.uniform3ui(this.addr,t.x,t.y,t.z),n[0]=t.x,n[1]=t.y,n[2]=t.z);else{if(mo(n,t))return;e.uniform3uiv(this.addr,t),ho(n,t)}}function ps(e,t){let n=this.cache;if(t.x!==void 0)(n[0]!==t.x||n[1]!==t.y||n[2]!==t.z||n[3]!==t.w)&&(e.uniform4ui(this.addr,t.x,t.y,t.z,t.w),n[0]=t.x,n[1]=t.y,n[2]=t.z,n[3]=t.w);else{if(mo(n,t))return;e.uniform4uiv(this.addr,t),ho(n,t)}}function ms(e){return e.version===0&&(e.compareFunction=519,e.needsUpdate=!0),e}function hs(e,t,n){let r=this.cache,i=n.allocateTextureUnit(),a;r[0]!==i&&(e.uniform1i(this.addr,i),r[0]=i),a=this.type===e.SAMPLER_2D_SHADOW?ms(no):to,n.setTexture2D(t||a,i)}function gs(e,t,n){let r=this.cache,i=n.allocateTextureUnit();r[0]!==i&&(e.uniform1i(this.addr,i),r[0]=i),n.setTexture3D(t||ao,i)}function _s(e,t,n){let r=this.cache,i=n.allocateTextureUnit(),a;r[0]!==i&&(e.uniform1i(this.addr,i),r[0]=i),a=this.type===e.SAMPLER_CUBE_SHADOW?ms(ro):oo,n.setTextureCube(t||a,i)}function ec(e,t,n){let r=this.cache,i=n.allocateTextureUnit();r[0]!==i&&(e.uniform1i(this.addr,i),r[0]=i),n.setTexture2DArray(t||io,i)}function tc(e){switch(e){case 5126:return _o;case 35664:return es;case 35665:return ts;case 35666:return ns;case 35674:return rs;case 35675:return is;case 35676:return as;case 5124:case 35670:return os;case 35667:case 35671:return ss;case 35668:case 35672:return cs;case 35669:case 35673:return ls;case 5125:return us;case 36294:return ds;case 36295:return fs;case 36296:return ps;case 35678:case 36198:case 36298:case 36306:case 35682:return hs;case 35679:case 36299:case 36307:return gs;case 35680:case 36300:case 36308:case 36293:return _s;case 36289:case 36303:case 36311:case 36292:return ec}}function nc(e,t){e.uniform1fv(this.addr,t)}function rc(e,t){let n=po(t,this.size,2);e.uniform2fv(this.addr,n)}function ic(e,t){let n=po(t,this.size,3);e.uniform3fv(this.addr,n)}function ac(e,t){let n=po(t,this.size,4);e.uniform4fv(this.addr,n)}function oc(e,t){let n=po(t,this.size,4);e.uniformMatrix2fv(this.addr,!1,n)}function sc(e,t){let n=po(t,this.size,9);e.uniformMatrix3fv(this.addr,!1,n)}function cc(e,t){let n=po(t,this.size,16);e.uniformMatrix4fv(this.addr,!1,n)}function lc(e,t){e.uniform1iv(this.addr,t)}function uc(e,t){e.uniform2iv(this.addr,t)}function dc(e,t){e.uniform3iv(this.addr,t)}function fc(e,t){e.uniform4iv(this.addr,t)}function pc(e,t){e.uniform1uiv(this.addr,t)}function mc(e,t){e.uniform2uiv(this.addr,t)}function hc(e,t){e.uniform3uiv(this.addr,t)}function gc(e,t){e.uniform4uiv(this.addr,t)}function _c(e,t,n){let r=this.cache,i=t.length,a=go(n,i),o;mo(r,a)||(e.uniform1iv(this.addr,a),ho(r,a)),o=this.type===e.SAMPLER_2D_SHADOW?ms(no):to;for(let e=0;e!==i;++e)n.setTexture2D(t[e]||o,a[e])}function el(e,t,n){let r=this.cache,i=t.length,a=go(n,i);mo(r,a)||(e.uniform1iv(this.addr,a),ho(r,a));for(let e=0;e!==i;++e)n.setTexture3D(t[e]||ao,a[e])}function tl(e,t,n){let r=this.cache,i=t.length,a=go(n,i),o;mo(r,a)||(e.uniform1iv(this.addr,a),ho(r,a)),o=this.type===e.SAMPLER_CUBE_SHADOW?ms(ro):oo;for(let e=0;e!==i;++e)n.setTextureCube(t[e]||o,a[e])}function nl(e,t,n){let r=this.cache,i=t.length,a=go(n,i);mo(r,a)||(e.uniform1iv(this.addr,a),ho(r,a));for(let e=0;e!==i;++e)n.setTexture2DArray(t[e]||io,a[e])}function rl(e){switch(e){case 5126:return nc;case 35664:return rc;case 35665:return ic;case 35666:return ac;case 35674:return oc;case 35675:return sc;case 35676:return cc;case 5124:case 35670:return lc;case 35667:case 35671:return uc;case 35668:case 35672:return dc;case 35669:case 35673:return fc;case 5125:return pc;case 36294:return mc;case 36295:return hc;case 36296:return gc;case 35678:case 36198:case 36298:case 36306:case 35682:return _c;case 35679:case 36299:case 36307:return el;case 35680:case 36300:case 36308:case 36293:return tl;case 36289:case 36303:case 36311:case 36292:return nl}}var il=class{constructor(e,t,n){this.id=e,this.addr=n,this.cache=[],this.type=t.type,this.setValue=tc(t.type)}},al=class{constructor(e,t,n){this.id=e,this.addr=n,this.cache=[],this.type=t.type,this.size=t.size,this.setValue=rl(t.type)}},ol=class{constructor(e){this.id=e,this.seq=[],this.map={}}setValue(e,t,n){let r=this.seq;for(let i=0,a=r.length;i!==a;++i){let a=r[i];a.setValue(e,t[a.id],n)}}},sl=/(\w+)(\])?(\[|\.)?/g;function cl(e,t){e.seq.push(t),e.map[t.id]=t}function ll(e,t,n){let r=e.name,i=r.length;for(sl.lastIndex=0;;){let a=sl.exec(r),o=sl.lastIndex,s=a[1],c=a[2]===`]`,l=a[3];if(c&&(s|=0),l===void 0||l===`[`&&o+2===i){cl(n,l===void 0?new il(s,e,t):new al(s,e,t));break}{let e=n.map[s];e===void 0&&(e=new ol(s),cl(n,e)),n=e}}}var ul=class{constructor(e,t){this.seq=[],this.map={};let n=e.getProgramParameter(t,e.ACTIVE_UNIFORMS);for(let r=0;r<n;++r){let n=e.getActiveUniform(t,r);ll(n,e.getUniformLocation(t,n.name),this)}let r=[],i=[];for(let t of this.seq)t.type===e.SAMPLER_2D_SHADOW||t.type===e.SAMPLER_CUBE_SHADOW||t.type===e.SAMPLER_2D_ARRAY_SHADOW?r.push(t):i.push(t);r.length>0&&(this.seq=r.concat(i))}setValue(e,t,n,r){let i=this.map[t];i!==void 0&&i.setValue(e,n,r)}setOptional(e,t,n){let r=t[n];r!==void 0&&this.setValue(e,n,r)}static upload(e,t,n,r){for(let i=0,a=t.length;i!==a;++i){let a=t[i],o=n[a.id];o.needsUpdate!==!1&&a.setValue(e,o.value,r)}}static seqWithValue(e,t){let n=[];for(let r=0,i=e.length;r!==i;++r){let i=e[r];i.id in t&&n.push(i)}return n}};function dl(e,t,n){let r=e.createShader(t);return e.shaderSource(r,n),e.compileShader(r),r}var fl=37297,pl=0;function ml(e,t){let n=e.split(`
`),r=[],i=Math.max(t-6,0),a=Math.min(t+6,n.length);for(let e=i;e<a;e++){let i=e+1;r.push(`${i===t?`>`:` `} ${i}: ${n[e]}`)}return r.join(`
`)}var hl=new R;function gl(e){at._getMatrix(hl,at.workingColorSpace,e);let t=`mat3( ${hl.elements.map(e=>e.toFixed(4))} )`;switch(at.getTransfer(e)){case st:return[t,`LinearTransferOETF`];case k:return[t,`sRGBTransferOETF`];default:return de(`WebGLProgram: Unsupported color space: `,e),[t,`LinearTransferOETF`]}}function _l(e,t,n){let r=e.getShaderParameter(t,e.COMPILE_STATUS),i=(e.getShaderInfoLog(t)||``).trim();if(r&&i===``)return``;let a=/ERROR: 0:(\d+)/.exec(i);if(a){let r=parseInt(a[1]);return n.toUpperCase()+`

`+i+`

`+ml(e.getShaderSource(t),r)}return i}var eu={1:`Linear`,2:`Reinhard`,3:`Cineon`,4:`ACESFilmic`,6:`AgX`,7:`Neutral`,5:`Custom`},tu=new L;function nu(e){let t=[];for(let n in e){let r=e[n];r!==!1&&t.push(`#define `+n+` `+r)}return t.join(`
`)}function ru(e,t){let n={},r=e.getProgramParameter(t,e.ACTIVE_ATTRIBUTES);for(let i=0;i<r;i++){let r=e.getActiveAttrib(t,i),a=r.name,o=1;r.type===e.FLOAT_MAT2&&(o=2),r.type===e.FLOAT_MAT3&&(o=3),r.type===e.FLOAT_MAT4&&(o=4),n[a]={type:r.type,location:e.getAttribLocation(t,a),locationSize:o}}return n}function iu(e){return e!==``}function au(e,t){let n=t.numSpotLightShadows+t.numSpotLightMaps-t.numSpotLightShadowsWithMaps;return e.replace(/NUM_SUN_LIGHTS/g,t.numSunLights).replace(/NUM_DIR_LIGHTS/g,t.numDirLights).replace(/NUM_SPOT_LIGHTS/g,t.numSpotLights).replace(/NUM_SPOT_LIGHT_MAPS/g,t.numSpotLightMaps).replace(/NUM_SPOT_LIGHT_COORDS/g,n).replace(/NUM_RECT_AREA_LIGHTS/g,t.numRectAreaLights).replace(/NUM_POINT_LIGHTS/g,t.numPointLights).replace(/NUM_HEMI_LIGHTS/g,t.numHemiLights).replace(/NUM_SUN_LIGHT_SHADOWS/g,t.numSunLightShadows).replace(/NUM_DIR_LIGHT_SHADOWS/g,t.numDirLightShadows).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g,t.numSpotLightShadowsWithMaps).replace(/NUM_SPOT_LIGHT_SHADOWS/g,t.numSpotLightShadows).replace(/NUM_POINT_LIGHT_SHADOWS/g,t.numPointLightShadows).replace(/NUM_LIGHT_PROBE_GRIDS/g,t.numLightProbeGrids)}function ou(e,t){return e.replace(/NUM_CLIPPING_PLANES/g,t.numClippingPlanes).replace(/UNION_CLIPPING_PLANES/g,t.numClippingPlanes-t.numClipIntersection)}var su=/^[ \t]*#include +<([\w\d./]+)>/gm;function cu(e){return e.replace(su,lu)}function lu(e,t){let n=K[t];if(n===void 0)throw Error(`THREE.WebGLProgram: Can not resolve #include <`+t+`>`);return cu(n)}var uu=/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;function du(e){return e.replace(uu,fu)}function fu(e,t,n,r){let i=``;for(let e=parseInt(t);e<parseInt(n);e++)i+=r.replace(/\[\s*i\s*\]/g,`[ `+e+` ]`).replace(/UNROLLED_LOOP_INDEX/g,e);return i}function pu(e){let t=`precision ${e.precision} float;
	precision ${e.precision} int;
	precision ${e.precision} sampler2D;
	precision ${e.precision} samplerCube;
	precision ${e.precision} sampler3D;
	precision ${e.precision} sampler2DArray;
	precision ${e.precision} sampler2DShadow;
	precision ${e.precision} samplerCubeShadow;
	precision ${e.precision} sampler2DArrayShadow;
	precision ${e.precision} isampler2D;
	precision ${e.precision} isampler3D;
	precision ${e.precision} isamplerCube;
	precision ${e.precision} isampler2DArray;
	precision ${e.precision} usampler2D;
	precision ${e.precision} usampler3D;
	precision ${e.precision} usamplerCube;
	precision ${e.precision} usampler2DArray;
	`;return e.precision===`highp`?t+=`
#define HIGH_PRECISION`:e.precision===`mediump`?t+=`
#define MEDIUM_PRECISION`:e.precision===`lowp`&&(t+=`
#define LOW_PRECISION`),t}var mu={1:`SHADOWMAP_TYPE_PCF`,3:`SHADOWMAP_TYPE_VSM`},hu={302:`ENVMAP_MODE_REFRACTION`},gu={0:`ENVMAP_BLENDING_MULTIPLY`,1:`ENVMAP_BLENDING_MIX`,2:`ENVMAP_BLENDING_ADD`};function _u(e,t,n,r){let i=e.getContext(),a=n.defines,o=n.vertexShader,s=n.fragmentShader,c=function(e){return mu[e.shadowMapType]||`SHADOWMAP_TYPE_BASIC`}(n),l=n.envMapPMREM===!0?`ENVMAP_TYPE_PMREM`:`ENVMAP_TYPE_CUBE`,u=n.envMap===!1?`ENVMAP_MODE_REFLECTION`:hu[n.envMapMode]||`ENVMAP_MODE_REFLECTION`,d=n.envMap===!1?`ENVMAP_BLENDING_NONE`:gu[n.combine]||`ENVMAP_BLENDING_NONE`,f=[n.extensionClipCullDistance?`#extension GL_ANGLE_clip_cull_distance : require`:``,n.extensionMultiDraw?`#extension GL_ANGLE_multi_draw : require`:``].filter(iu).join(`
`),p=nu(a),m=i.createProgram(),h,g,_=n.glslVersion?`#version `+n.glslVersion+`
`:``;n.isRawShaderMaterial?((h=[`#define SHADER_TYPE `+n.shaderType,`#define SHADER_NAME `+n.shaderName,p].filter(iu).join(`
`)).length>0&&(h+=`
`),(g=[`#define SHADER_TYPE `+n.shaderType,`#define SHADER_NAME `+n.shaderName,p].filter(iu).join(`
`)).length>0&&(g+=`
`)):(h=[pu(n),`#define SHADER_TYPE `+n.shaderType,`#define SHADER_NAME `+n.shaderName,p,n.extensionClipCullDistance?`#define USE_CLIP_DISTANCE`:``,n.batching?`#define USE_BATCHING`:``,n.batchingColor?`#define USE_BATCHING_COLOR`:``,n.instancing?`#define USE_INSTANCING`:``,n.instancingColor?`#define USE_INSTANCING_COLOR`:``,n.instancingMorph?`#define USE_INSTANCING_MORPH`:``,n.useFog&&n.fog?`#define USE_FOG`:``,n.useFog&&n.fogExp2?`#define FOG_EXP2`:``,n.map?`#define USE_MAP`:``,n.envMap?`#define USE_ENVMAP`:``,n.envMap?`#define `+u:``,n.lightMap?`#define USE_LIGHTMAP`:``,n.aoMap?`#define USE_AOMAP`:``,n.bumpMap?`#define USE_BUMPMAP`:``,n.normalMap?`#define USE_NORMALMAP`:``,n.normalMapObjectSpace?`#define USE_NORMALMAP_OBJECTSPACE`:``,n.normalMapTangentSpace?`#define USE_NORMALMAP_TANGENTSPACE`:``,n.displacementMap?`#define USE_DISPLACEMENTMAP`:``,n.emissiveMap?`#define USE_EMISSIVEMAP`:``,n.anisotropy?`#define USE_ANISOTROPY`:``,n.anisotropyMap?`#define USE_ANISOTROPYMAP`:``,n.clearcoatMap?`#define USE_CLEARCOATMAP`:``,n.clearcoatRoughnessMap?`#define USE_CLEARCOAT_ROUGHNESSMAP`:``,n.clearcoatNormalMap?`#define USE_CLEARCOAT_NORMALMAP`:``,n.diffuseRoughnessMap?`#define USE_DIFFUSE_ROUGHNESSMAP`:``,n.iridescenceMap?`#define USE_IRIDESCENCEMAP`:``,n.iridescenceThicknessMap?`#define USE_IRIDESCENCE_THICKNESSMAP`:``,n.specularMap?`#define USE_SPECULARMAP`:``,n.specularColorMap?`#define USE_SPECULAR_COLORMAP`:``,n.specularIntensityMap?`#define USE_SPECULAR_INTENSITYMAP`:``,n.roughnessMap?`#define USE_ROUGHNESSMAP`:``,n.metalnessMap?`#define USE_METALNESSMAP`:``,n.alphaMap?`#define USE_ALPHAMAP`:``,n.alphaHash?`#define USE_ALPHAHASH`:``,n.transmission?`#define USE_TRANSMISSION`:``,n.transmissionMap?`#define USE_TRANSMISSIONMAP`:``,n.thicknessMap?`#define USE_THICKNESSMAP`:``,n.sheenColorMap?`#define USE_SHEEN_COLORMAP`:``,n.sheenRoughnessMap?`#define USE_SHEEN_ROUGHNESSMAP`:``,n.mapUv?`#define MAP_UV `+n.mapUv:``,n.alphaMapUv?`#define ALPHAMAP_UV `+n.alphaMapUv:``,n.lightMapUv?`#define LIGHTMAP_UV `+n.lightMapUv:``,n.aoMapUv?`#define AOMAP_UV `+n.aoMapUv:``,n.emissiveMapUv?`#define EMISSIVEMAP_UV `+n.emissiveMapUv:``,n.bumpMapUv?`#define BUMPMAP_UV `+n.bumpMapUv:``,n.normalMapUv?`#define NORMALMAP_UV `+n.normalMapUv:``,n.displacementMapUv?`#define DISPLACEMENTMAP_UV `+n.displacementMapUv:``,n.metalnessMapUv?`#define METALNESSMAP_UV `+n.metalnessMapUv:``,n.roughnessMapUv?`#define ROUGHNESSMAP_UV `+n.roughnessMapUv:``,n.anisotropyMapUv?`#define ANISOTROPYMAP_UV `+n.anisotropyMapUv:``,n.clearcoatMapUv?`#define CLEARCOATMAP_UV `+n.clearcoatMapUv:``,n.clearcoatNormalMapUv?`#define CLEARCOAT_NORMALMAP_UV `+n.clearcoatNormalMapUv:``,n.clearcoatRoughnessMapUv?`#define CLEARCOAT_ROUGHNESSMAP_UV `+n.clearcoatRoughnessMapUv:``,n.diffuseRoughnessMapUv?`#define DIFFUSE_ROUGHNESSMAP_UV `+n.diffuseRoughnessMapUv:``,n.iridescenceMapUv?`#define IRIDESCENCEMAP_UV `+n.iridescenceMapUv:``,n.iridescenceThicknessMapUv?`#define IRIDESCENCE_THICKNESSMAP_UV `+n.iridescenceThicknessMapUv:``,n.sheenColorMapUv?`#define SHEEN_COLORMAP_UV `+n.sheenColorMapUv:``,n.sheenRoughnessMapUv?`#define SHEEN_ROUGHNESSMAP_UV `+n.sheenRoughnessMapUv:``,n.specularMapUv?`#define SPECULARMAP_UV `+n.specularMapUv:``,n.specularColorMapUv?`#define SPECULAR_COLORMAP_UV `+n.specularColorMapUv:``,n.specularIntensityMapUv?`#define SPECULAR_INTENSITYMAP_UV `+n.specularIntensityMapUv:``,n.transmissionMapUv?`#define TRANSMISSIONMAP_UV `+n.transmissionMapUv:``,n.thicknessMapUv?`#define THICKNESSMAP_UV `+n.thicknessMapUv:``,n.vertexTangents&&n.flatShading===!1?`#define USE_TANGENT`:``,n.vertexNormals?`#define HAS_NORMAL`:``,n.vertexColors?`#define USE_COLOR`:``,n.vertexAlphas?`#define USE_COLOR_ALPHA`:``,n.vertexUv1s?`#define USE_UV1`:``,n.vertexUv2s?`#define USE_UV2`:``,n.vertexUv3s?`#define USE_UV3`:``,n.pointsUvs?`#define USE_POINTS_UV`:``,n.flatShading?`#define FLAT_SHADED`:``,n.skinning?`#define USE_SKINNING`:``,n.morphTargets?`#define USE_MORPHTARGETS`:``,n.morphNormals&&n.flatShading===!1?`#define USE_MORPHNORMALS`:``,n.morphColors?`#define USE_MORPHCOLORS`:``,n.morphTargetsCount>0?`#define MORPHTARGETS_TEXTURE_STRIDE `+n.morphTextureStride:``,n.morphTargetsCount>0?`#define MORPHTARGETS_COUNT `+n.morphTargetsCount:``,n.doubleSided?`#define DOUBLE_SIDED`:``,n.flipSided?`#define FLIP_SIDED`:``,n.shadowMapEnabled?`#define USE_SHADOWMAP`:``,n.shadowMapEnabled?`#define `+c:``,n.sizeAttenuation?`#define USE_SIZEATTENUATION`:``,n.numLightProbes>0?`#define USE_LIGHT_PROBES`:``,n.logarithmicDepthBuffer?`#define USE_LOGARITHMIC_DEPTH_BUFFER`:``,n.reversedDepthBuffer?`#define USE_REVERSED_DEPTH_BUFFER`:``,`uniform mat4 modelMatrix;`,`uniform mat4 modelViewMatrix;`,`uniform mat4 projectionMatrix;`,`uniform mat4 viewMatrix;`,`uniform mat3 normalMatrix;`,`uniform vec3 cameraPosition;`,`uniform bool isOrthographic;`,`#ifdef USE_INSTANCING`,`	attribute mat4 instanceMatrix;`,`#endif`,`#ifdef USE_INSTANCING_COLOR`,`	attribute vec3 instanceColor;`,`#endif`,`#ifdef USE_INSTANCING_MORPH`,`	uniform sampler2D morphTexture;`,`#endif`,`attribute vec3 position;`,`attribute vec3 normal;`,`attribute vec2 uv;`,`#ifdef USE_UV1`,`	attribute vec2 uv1;`,`#endif`,`#ifdef USE_UV2`,`	attribute vec2 uv2;`,`#endif`,`#ifdef USE_UV3`,`	attribute vec2 uv3;`,`#endif`,`#ifdef USE_TANGENT`,`	attribute vec4 tangent;`,`#endif`,`#if defined( USE_COLOR_ALPHA )`,`	attribute vec4 color;`,`#elif defined( USE_COLOR )`,`	attribute vec3 color;`,`#endif`,`#ifdef USE_SKINNING`,`	attribute vec4 skinIndex;`,`	attribute vec4 skinWeight;`,`#endif`,`
`].filter(iu).join(`
`),g=[pu(n),`#define SHADER_TYPE `+n.shaderType,`#define SHADER_NAME `+n.shaderName,p,n.useFog&&n.fog?`#define USE_FOG`:``,n.useFog&&n.fogExp2?`#define FOG_EXP2`:``,n.alphaToCoverage?`#define ALPHA_TO_COVERAGE`:``,n.map?`#define USE_MAP`:``,n.matcap?`#define USE_MATCAP`:``,n.envMap?`#define USE_ENVMAP`:``,n.envMap?`#define `+l:``,n.envMap?`#define `+u:``,n.envMap?`#define `+d:``,n.envMapPMREM?`#define ENVMAP_MAX_LOD `+n.envMapMaxLod+`.0`:``,n.envMapPMREM?`#define ENVMAP_SIZE `+n.envMapSize+`.0`:``,n.lightMap?`#define USE_LIGHTMAP`:``,n.aoMap?`#define USE_AOMAP`:``,n.bumpMap?`#define USE_BUMPMAP`:``,n.normalMap?`#define USE_NORMALMAP`:``,n.normalMapObjectSpace?`#define USE_NORMALMAP_OBJECTSPACE`:``,n.normalMapTangentSpace?`#define USE_NORMALMAP_TANGENTSPACE`:``,n.packedNormalMap?`#define USE_PACKED_NORMALMAP`:``,n.emissiveMap?`#define USE_EMISSIVEMAP`:``,n.anisotropy?`#define USE_ANISOTROPY`:``,n.anisotropyMap?`#define USE_ANISOTROPYMAP`:``,n.clearcoat?`#define USE_CLEARCOAT`:``,n.clearcoatMap?`#define USE_CLEARCOATMAP`:``,n.clearcoatRoughnessMap?`#define USE_CLEARCOAT_ROUGHNESSMAP`:``,n.clearcoatNormalMap?`#define USE_CLEARCOAT_NORMALMAP`:``,n.diffuseRoughness?`#define USE_DIFFUSE_ROUGHNESS`:``,n.diffuseRoughnessMap?`#define USE_DIFFUSE_ROUGHNESSMAP`:``,n.dispersion?`#define USE_DISPERSION`:``,n.retroreflection?`#define USE_RETROREFLECTION`:``,n.iridescence?`#define USE_IRIDESCENCE`:``,n.iridescenceMap?`#define USE_IRIDESCENCEMAP`:``,n.iridescenceThicknessMap?`#define USE_IRIDESCENCE_THICKNESSMAP`:``,n.specularMap?`#define USE_SPECULARMAP`:``,n.specularColorMap?`#define USE_SPECULAR_COLORMAP`:``,n.specularIntensityMap?`#define USE_SPECULAR_INTENSITYMAP`:``,n.roughnessMap?`#define USE_ROUGHNESSMAP`:``,n.metalnessMap?`#define USE_METALNESSMAP`:``,n.alphaMap?`#define USE_ALPHAMAP`:``,n.alphaTest?`#define USE_ALPHATEST`:``,n.alphaHash?`#define USE_ALPHAHASH`:``,n.sheen?`#define USE_SHEEN`:``,n.sheenColorMap?`#define USE_SHEEN_COLORMAP`:``,n.sheenRoughnessMap?`#define USE_SHEEN_ROUGHNESSMAP`:``,n.transmission?`#define USE_TRANSMISSION`:``,n.transmissionMap?`#define USE_TRANSMISSIONMAP`:``,n.thicknessMap?`#define USE_THICKNESSMAP`:``,n.vertexTangents&&n.flatShading===!1?`#define USE_TANGENT`:``,n.vertexColors||n.instancingColor?`#define USE_COLOR`:``,n.vertexAlphas||n.batchingColor?`#define USE_COLOR_ALPHA`:``,n.vertexUv1s?`#define USE_UV1`:``,n.vertexUv2s?`#define USE_UV2`:``,n.vertexUv3s?`#define USE_UV3`:``,n.pointsUvs?`#define USE_POINTS_UV`:``,n.gradientMap?`#define USE_GRADIENTMAP`:``,n.flatShading?`#define FLAT_SHADED`:``,n.doubleSided?`#define DOUBLE_SIDED`:``,n.flipSided?`#define FLIP_SIDED`:``,n.shadowMapEnabled?`#define USE_SHADOWMAP`:``,n.shadowMapEnabled?`#define `+c:``,n.premultipliedAlpha?`#define PREMULTIPLIED_ALPHA`:``,n.numLightProbes>0?`#define USE_LIGHT_PROBES`:``,n.decodeVideoTexture?`#define DECODE_VIDEO_TEXTURE`:``,n.decodeVideoTextureEmissive?`#define DECODE_VIDEO_TEXTURE_EMISSIVE`:``,n.logarithmicDepthBuffer?`#define USE_LOGARITHMIC_DEPTH_BUFFER`:``,n.reversedDepthBuffer?`#define USE_REVERSED_DEPTH_BUFFER`:``,`uniform mat4 viewMatrix;`,`uniform vec3 cameraPosition;`,`uniform bool isOrthographic;`,n.toneMapping===0?``:`#define TONE_MAPPING`,n.toneMapping===0?``:K.tonemapping_pars_fragment,n.toneMapping===0?``:function(e,t){let n=eu[t];return n===void 0?(de(`WebGLProgram: Unsupported toneMapping:`,t),`vec3 toneMapping( vec3 color ) { return LinearToneMapping( color ); }`):`vec3 toneMapping( vec3 color ) { return `+n+`ToneMapping( color ); }`}(`toneMapping`,n.toneMapping),n.dithering?`#define DITHERING`:``,n.opaque?`#define OPAQUE`:``,K.colorspace_pars_fragment,function(e,t){let n=gl(t);return[`vec4 ${e}( vec4 value ) {`,`	return ${n[1]}( vec4( ${n[0]} * value.rgb, value.a ) );`,`}`].join(`
`)}(`linearToOutputTexel`,n.outputColorSpace),(at.getLuminanceCoefficients(tu),[`float luminance( const in vec3 rgb ) {`,`	const vec3 weights = vec3( ${tu.x.toFixed(4)}, ${tu.y.toFixed(4)}, ${tu.z.toFixed(4)} );`,`	return dot( weights, rgb );`,`}`].join(`
`)),n.useDepthPacking?`#define DEPTH_PACKING `+n.depthPacking:``,`
`].filter(iu).join(`
`)),o=cu(o),o=au(o,n),o=ou(o,n),s=cu(s),s=au(s,n),s=ou(s,n),o=du(o),s=du(s),n.isRawShaderMaterial!==!0&&(_=`#version 300 es
`,h=[f,`#define attribute in`,`#define varying out`,`#define texture2D texture`].join(`
`)+`
`+h,g=[`#define varying in`,n.glslVersion===`300 es`?``:`layout(location = 0) out highp vec4 pc_fragColor;`,n.glslVersion===`300 es`?``:`#define gl_FragColor pc_fragColor`,`#define gl_FragDepthEXT gl_FragDepth`,`#define texture2D texture`,`#define textureCube texture`,`#define texture2DProj textureProj`,`#define texture2DLodEXT textureLod`,`#define texture2DProjLodEXT textureProjLod`,`#define textureCubeLodEXT textureLod`,`#define texture2DGradEXT textureGrad`,`#define texture2DProjGradEXT textureProjGrad`,`#define textureCubeGradEXT textureGrad`].join(`
`)+`
`+g);let v=_+h+o,y=_+g+s,b=dl(i,i.VERTEX_SHADER,v),x=dl(i,i.FRAGMENT_SHADER,y);i.attachShader(m,b),i.attachShader(m,x),n.index0AttributeName===void 0?n.hasPositionAttribute===!0&&i.bindAttribLocation(m,0,`position`):i.bindAttribLocation(m,0,n.index0AttributeName),i.linkProgram(m);function S(t){if(e.debug.checkShaderErrors){let n=i.getProgramInfoLog(m)||``,r=i.getShaderInfoLog(b)||``,a=i.getShaderInfoLog(x)||``,o=n.trim(),s=r.trim(),c=a.trim(),l=!0,u=!0;if(i.getProgramParameter(m,i.LINK_STATUS)===!1){if(l=!1,typeof e.debug.onShaderError==`function`)e.debug.onShaderError(i,m,b,x);else{let e=_l(i,b,`vertex`),n=_l(i,x,`fragment`);on(`WebGLProgram: Shader Error `+i.getError()+` - VALIDATE_STATUS `+i.getProgramParameter(m,i.VALIDATE_STATUS)+`

Material Name: `+t.name+`
Material Type: `+t.type+`

Program Info Log: `+o+`
`+e+`
`+n)}}else o===``?(s===``||c===``)&&(u=!1):de(`WebGLProgram: Program Info Log:`,o);u&&(t.diagnostics={runnable:l,programLog:o,vertexShader:{log:s,prefix:h},fragmentShader:{log:c,prefix:g}})}i.deleteShader(b),i.deleteShader(x),C=new ul(i,m),w=ru(i,m)}let C;this.getUniforms=function(){return C===void 0&&S(this),C};let w;this.getAttributes=function(){return w===void 0&&S(this),w};let T=n.rendererExtensionParallelShaderCompile===!1;return this.isReady=function(){return T===!1&&(T=i.getProgramParameter(m,fl)),T},this.destroy=function(){r.releaseStatesOfProgram(this),i.deleteProgram(m),this.program=void 0},this.type=n.shaderType,this.name=n.shaderName,this.id=pl++,this.cacheKey=t,this.usedTimes=1,this.program=m,this.vertexShader=b,this.fragmentShader=x,this}var ed=0,td=class{constructor(){this.shaderCache=new Map,this.materialCache=new Map}update(e,t,n){let r=this._getShaderCacheForMaterial(e);return r.has(t)===!1&&(r.add(t),t.usedTimes++),r.has(n)===!1&&(r.add(n),n.usedTimes++),this}remove(e){let t=this.materialCache.get(e);for(let e of t)e.usedTimes--,e.usedTimes===0&&this.shaderCache.delete(e.code);return this.materialCache.delete(e),this}getVertexShaderStage(e){return this._getShaderStage(e.vertexShader)}getFragmentShaderStage(e){return this._getShaderStage(e.fragmentShader)}dispose(){this.shaderCache.clear(),this.materialCache.clear()}_getShaderCacheForMaterial(e){let t=this.materialCache,n=t.get(e);return n===void 0&&(n=new Set,t.set(e,n)),n}_getShaderStage(e){let t=this.shaderCache,n=t.get(e);return n===void 0&&(n=new nd(e),t.set(e,n)),n}},nd=class{constructor(e){this.id=ed++,this.code=e,this.usedTimes=0}};function rd(e,t,n,r,i,a){let o=new dn,s=new td,c=new Set,l=[],u=new Map,d=r.logarithmicDepthBuffer,f={MeshDepthMaterial:`depth`,MeshDistanceMaterial:`distance`,MeshNormalMaterial:`normal`,MeshBasicMaterial:`basic`,MeshLambertMaterial:`lambert`,MeshPhongMaterial:`phong`,MeshToonMaterial:`toon`,MeshStandardMaterial:`physical`,MeshPhysicalMaterial:`physical`,MeshMatcapMaterial:`matcap`,LineBasicMaterial:`basic`,LineDashedMaterial:`dashed`,PointsMaterial:`points`,ShadowMaterial:`shadow`,SpriteMaterial:`sprite`};function p(e){return c.add(e),e===0?`uv`:`uv${e}`}function m(e,t){e.push(t.precision),e.push(t.outputColorSpace),e.push(t.envMapMode),e.push(t.envMapPMREM),e.push(t.envMapMaxLod),e.push(t.envMapSize),e.push(t.mapUv),e.push(t.alphaMapUv),e.push(t.lightMapUv),e.push(t.aoMapUv),e.push(t.bumpMapUv),e.push(t.normalMapUv),e.push(t.displacementMapUv),e.push(t.emissiveMapUv),e.push(t.metalnessMapUv),e.push(t.roughnessMapUv),e.push(t.anisotropyMapUv),e.push(t.clearcoatMapUv),e.push(t.clearcoatNormalMapUv),e.push(t.clearcoatRoughnessMapUv),e.push(t.diffuseRoughnessMapUv),e.push(t.iridescenceMapUv),e.push(t.iridescenceThicknessMapUv),e.push(t.sheenColorMapUv),e.push(t.sheenRoughnessMapUv),e.push(t.specularMapUv),e.push(t.specularColorMapUv),e.push(t.specularIntensityMapUv),e.push(t.transmissionMapUv),e.push(t.thicknessMapUv),e.push(t.combine),e.push(t.fogExp2),e.push(t.sizeAttenuation),e.push(t.morphTargetsCount),e.push(t.numSunLights),e.push(t.numDirLights),e.push(t.numPointLights),e.push(t.numSpotLights),e.push(t.numSpotLightMaps),e.push(t.numHemiLights),e.push(t.numRectAreaLights),e.push(t.numSunLightShadows),e.push(t.numDirLightShadows),e.push(t.numPointLightShadows),e.push(t.numSpotLightShadows),e.push(t.numSpotLightShadowsWithMaps),e.push(t.numLightProbes),e.push(t.numLightProbeGrids),e.push(t.shadowMapType),e.push(t.toneMapping),e.push(t.numClippingPlanes),e.push(t.numClipIntersection),e.push(t.depthPacking)}function h(e,t){o.disableAll(),t.instancing&&o.enable(0),t.instancingColor&&o.enable(1),t.instancingMorph&&o.enable(2),t.matcap&&o.enable(3),t.envMap&&o.enable(4),t.normalMapObjectSpace&&o.enable(5),t.normalMapTangentSpace&&o.enable(6),t.clearcoat&&o.enable(7),t.iridescence&&o.enable(8),t.alphaTest&&o.enable(9),t.vertexColors&&o.enable(10),t.vertexAlphas&&o.enable(11),t.vertexUv1s&&o.enable(12),t.vertexUv2s&&o.enable(13),t.vertexUv3s&&o.enable(14),t.vertexTangents&&o.enable(15),t.anisotropy&&o.enable(16),t.alphaHash&&o.enable(17),t.batching&&o.enable(18),t.dispersion&&o.enable(19),t.retroreflection&&o.enable(24),t.diffuseRoughness&&o.enable(25),t.batchingColor&&o.enable(20),t.gradientMap&&o.enable(21),t.packedNormalMap&&o.enable(22),t.vertexNormals&&o.enable(23),e.push(o.mask),o.disableAll(),t.fog&&o.enable(0),t.useFog&&o.enable(1),t.flatShading&&o.enable(2),t.logarithmicDepthBuffer&&o.enable(3),t.reversedDepthBuffer&&o.enable(4),t.skinning&&o.enable(5),t.morphTargets&&o.enable(6),t.morphNormals&&o.enable(7),t.morphColors&&o.enable(8),t.premultipliedAlpha&&o.enable(9),t.shadowMapEnabled&&o.enable(10),t.doubleSided&&o.enable(11),t.flipSided&&o.enable(12),t.useDepthPacking&&o.enable(13),t.dithering&&o.enable(14),t.transmission&&o.enable(15),t.sheen&&o.enable(16),t.opaque&&o.enable(17),t.pointsUvs&&o.enable(18),t.decodeVideoTexture&&o.enable(19),t.decodeVideoTextureEmissive&&o.enable(20),t.alphaToCoverage&&o.enable(21),t.numLightProbeGrids>0&&o.enable(22),t.hasPositionAttribute&&o.enable(23),e.push(o.mask)}return{getParameters:function(i,o,l,u,m,h){var g;let _=u.fog,v=m.geometry,y=i.isMeshStandardMaterial||i.isMeshLambertMaterial||i.isMeshPhongMaterial?u.environment:null,b=i.isMeshStandardMaterial||i.isMeshLambertMaterial&&!i.envMap||i.isMeshPhongMaterial&&!i.envMap,x=t.get(i.envMap||y,b),S=f[i.type],C=r.precision;i.precision!==null&&(C=r.getMaxPrecision(i.precision))!==i.precision&&de(`WebGLProgram.getParameters:`,i.precision,`not supported, using`,C,`instead.`);let w=v.morphAttributes.position||v.morphAttributes.normal||v.morphAttributes.color,T=w===void 0?0:w.length,E=0,D,O,k,A;if(v.morphAttributes.position!==void 0&&(E=1),v.morphAttributes.normal!==void 0&&(E=2),v.morphAttributes.color!==void 0&&(E=3),S){let e=ni[S];D=e.vertexShader,O=e.fragmentShader}else{D=i.vertexShader,O=i.fragmentShader;let e=s.getVertexShaderStage(i),t=s.getFragmentShaderStage(i);s.update(i,e,t),k=e.id,A=t.id}let j=e.getRenderTarget(),ee=e.state.buffers.depth.getReversed(),M=m.isInstancedMesh===!0,N=m.isBatchedMesh===!0,P=!!i.map,te=!!i.matcap,ne=!!x,re=ne&&x.isPMREMTexture===!0,ie=!!i.aoMap,ae=!!i.lightMap,F=!!i.bumpMap&&i.wireframe===!1,oe=!!i.normalMap,se=!!i.displacementMap,ce=!!i.emissiveMap,le=!!i.metalnessMap,I=!!i.roughnessMap,ue=i.anisotropy>0,fe=i.clearcoat>0,pe=i.diffuseRoughness>0,L=i.dispersion>0,R=i.retroreflectivity>0,me=i.iridescence>0,he=i.sheen>0,ge=i.transmission>0,_e=ue&&!!i.anisotropyMap,et=fe&&!!i.clearcoatMap,tt=fe&&!!i.clearcoatNormalMap,nt=fe&&!!i.clearcoatRoughnessMap,rt=pe&&!!i.diffuseRoughnessMap,it=me&&!!i.iridescenceMap,ot=me&&!!i.iridescenceThicknessMap,st=he&&!!i.sheenColorMap,ct=he&&!!i.sheenRoughnessMap,lt=!!i.specularMap,ut=!!i.specularColorMap,dt=!!i.specularIntensityMap,ft=ge&&!!i.transmissionMap,pt=ge&&!!i.thicknessMap,mt=!!i.gradientMap,ht=!!i.alphaMap,gt=i.alphaTest>0,_t=!!i.alphaHash,z=!!i.extensions,en=0;i.toneMapped&&(j===null||j.isXRRenderTarget===!0)&&(en=e.toneMapping);let B=re?x.isCompressedCubeTexture?x.image[0].mipmaps:x.mipmaps:null,tn={shaderID:S,shaderType:i.type,shaderName:i.name,vertexShader:D,fragmentShader:O,defines:i.defines,customVertexShaderID:k,customFragmentShaderID:A,isRawShaderMaterial:i.isRawShaderMaterial===!0,glslVersion:i.glslVersion,precision:C,batching:N,batchingColor:N&&m._colorsTexture!==null,instancing:M,instancingColor:M&&m.instanceColor!==null,instancingMorph:M&&m.morphTexture!==null,outputColorSpace:j===null?e.outputColorSpace:j.isXRRenderTarget===!0?j.texture.colorSpace:at.workingColorSpace,alphaToCoverage:!!i.alphaToCoverage,map:P,matcap:te,envMap:ne,envMapMode:ne&&x.mapping,envMapPMREM:re,envMapMaxLod:re?B.length-1:null,envMapSize:re?B[0].width:null,aoMap:ie,lightMap:ae,bumpMap:F,normalMap:oe,displacementMap:se,emissiveMap:ce,normalMapObjectSpace:oe&&i.normalMapType===1,normalMapTangentSpace:oe&&i.normalMapType===0,packedNormalMap:oe&&i.normalMapType===0&&((g=i.normalMap.format)===1030||g===37490||g===36285),metalnessMap:le,roughnessMap:I,anisotropy:ue,anisotropyMap:_e,clearcoat:fe,clearcoatMap:et,clearcoatNormalMap:tt,clearcoatRoughnessMap:nt,diffuseRoughness:pe,diffuseRoughnessMap:rt,dispersion:L,retroreflection:R,iridescence:me,iridescenceMap:it,iridescenceThicknessMap:ot,sheen:he,sheenColorMap:st,sheenRoughnessMap:ct,specularMap:lt,specularColorMap:ut,specularIntensityMap:dt,transmission:ge,transmissionMap:ft,thicknessMap:pt,gradientMap:mt,opaque:i.transparent===!1&&i.blending===1&&i.alphaToCoverage===!1,alphaMap:ht,alphaTest:gt,alphaHash:_t,combine:i.combine,mapUv:P&&p(i.map.channel),aoMapUv:ie&&p(i.aoMap.channel),lightMapUv:ae&&p(i.lightMap.channel),bumpMapUv:F&&p(i.bumpMap.channel),normalMapUv:oe&&p(i.normalMap.channel),displacementMapUv:se&&p(i.displacementMap.channel),emissiveMapUv:ce&&p(i.emissiveMap.channel),metalnessMapUv:le&&p(i.metalnessMap.channel),roughnessMapUv:I&&p(i.roughnessMap.channel),anisotropyMapUv:_e&&p(i.anisotropyMap.channel),clearcoatMapUv:et&&p(i.clearcoatMap.channel),clearcoatNormalMapUv:tt&&p(i.clearcoatNormalMap.channel),clearcoatRoughnessMapUv:nt&&p(i.clearcoatRoughnessMap.channel),diffuseRoughnessMapUv:rt&&p(i.diffuseRoughnessMap.channel),iridescenceMapUv:it&&p(i.iridescenceMap.channel),iridescenceThicknessMapUv:ot&&p(i.iridescenceThicknessMap.channel),sheenColorMapUv:st&&p(i.sheenColorMap.channel),sheenRoughnessMapUv:ct&&p(i.sheenRoughnessMap.channel),specularMapUv:lt&&p(i.specularMap.channel),specularColorMapUv:ut&&p(i.specularColorMap.channel),specularIntensityMapUv:dt&&p(i.specularIntensityMap.channel),transmissionMapUv:ft&&p(i.transmissionMap.channel),thicknessMapUv:pt&&p(i.thicknessMap.channel),alphaMapUv:ht&&p(i.alphaMap.channel),vertexTangents:!!v.attributes.tangent&&(oe||ue),vertexNormals:!!v.attributes.normal,vertexColors:i.vertexColors,vertexAlphas:i.vertexColors===!0&&!!v.attributes.color&&v.attributes.color.itemSize===4,pointsUvs:m.isPoints===!0&&!!v.attributes.uv&&(P||ht),fog:!!_,useFog:i.fog===!0,fogExp2:!!_&&_.isFogExp2,flatShading:i.wireframe===!1&&(i.flatShading===!0||v.attributes.normal===void 0&&oe===!1&&(i.isMeshLambertMaterial||i.isMeshPhongMaterial||i.isMeshStandardMaterial||i.isMeshPhysicalMaterial)),sizeAttenuation:i.sizeAttenuation===!0,logarithmicDepthBuffer:d,reversedDepthBuffer:ee,skinning:m.isSkinnedMesh===!0,hasPositionAttribute:v.attributes.position!==void 0,morphTargets:v.morphAttributes.position!==void 0,morphNormals:v.morphAttributes.normal!==void 0,morphColors:v.morphAttributes.color!==void 0,morphTargetsCount:T,morphTextureStride:E,numSunLights:o.sun.length,numDirLights:o.directional.length,numPointLights:o.point.length,numSpotLights:o.spot.length,numSpotLightMaps:o.spotLightMap.length,numRectAreaLights:o.rectArea.length,numHemiLights:o.hemi.length,numSunLightShadows:o.sunShadowMap.length,numDirLightShadows:o.directionalShadowMap.length,numPointLightShadows:o.pointShadowMap.length,numSpotLightShadows:o.spotShadowMap.length,numSpotLightShadowsWithMaps:o.numSpotLightShadowsWithMaps,numLightProbes:o.numLightProbes,numLightProbeGrids:h.filter(e=>e.texture!==null).length,numClippingPlanes:a.numPlanes,numClipIntersection:a.numIntersection,dithering:i.dithering,shadowMapEnabled:e.shadowMap.enabled&&l.length>0,shadowMapType:e.shadowMap.type,toneMapping:en,decodeVideoTexture:P&&i.map.isVideoTexture===!0&&at.getTransfer(i.map.colorSpace)===`srgb`,decodeVideoTextureEmissive:ce&&i.emissiveMap.isVideoTexture===!0&&at.getTransfer(i.emissiveMap.colorSpace)===`srgb`,premultipliedAlpha:i.premultipliedAlpha,doubleSided:i.side===2,flipSided:i.side===1,useDepthPacking:i.depthPacking>=0,depthPacking:i.depthPacking||0,index0AttributeName:i.index0AttributeName,extensionClipCullDistance:z&&i.extensions.clipCullDistance===!0&&n.has(`WEBGL_clip_cull_distance`),extensionMultiDraw:(z&&i.extensions.multiDraw===!0||N)&&n.has(`WEBGL_multi_draw`),rendererExtensionParallelShaderCompile:n.has(`KHR_parallel_shader_compile`),customProgramCacheKey:i.customProgramCacheKey()};return tn.vertexUv1s=c.has(1),tn.vertexUv2s=c.has(2),tn.vertexUv3s=c.has(3),c.clear(),tn},getProgramCacheKey:function(t){let n=[];if(t.shaderID?n.push(t.shaderID):(n.push(t.customVertexShaderID),n.push(t.customFragmentShaderID)),t.defines!==void 0)for(let e in t.defines)n.push(e),n.push(t.defines[e]);return t.isRawShaderMaterial===!1&&(m(n,t),h(n,t),n.push(e.outputColorSpace)),n.push(t.customProgramCacheKey),n.join()},getUniforms:function(e){let t=f[e.type],n;if(t){let e=ni[t];n=gt.clone(e.uniforms)}else n=e.uniforms;return n},acquireProgram:function(t,n){let r=u.get(n);return r===void 0?(r=new _u(e,n,t,i),l.push(r),u.set(n,r)):++r.usedTimes,r},releaseProgram:function(e){if(--e.usedTimes===0){let t=l.indexOf(e);l[t]=l[l.length-1],l.pop(),u.delete(e.cacheKey),e.destroy()}},releaseShaderCache:function(e){s.remove(e)},programs:l,dispose:function(){s.dispose()}}}function id(){let e=new WeakMap;return{has:function(t){return e.has(t)},get:function(t){let n=e.get(t);return n===void 0&&(n={},e.set(t,n)),n},remove:function(t){e.delete(t)},update:function(t,n,r){e.get(t)[n]=r},dispose:function(){e=new WeakMap}}}function ad(e,t){return e.groupOrder===t.groupOrder?e.renderOrder===t.renderOrder?e.material.id===t.material.id?e.materialVariant===t.materialVariant?e.z===t.z?e.id-t.id:e.z-t.z:e.materialVariant-t.materialVariant:e.material.id-t.material.id:e.renderOrder-t.renderOrder:e.groupOrder-t.groupOrder}function od(e,t){return e.groupOrder===t.groupOrder?e.renderOrder===t.renderOrder?e.z===t.z?e.id-t.id:t.z-e.z:e.renderOrder-t.renderOrder:e.groupOrder-t.groupOrder}function sd(){let e=[],t=0,n=[],r=[],i=[];function a(e){let t=0;return e.isInstancedMesh&&(t+=2),e.isSkinnedMesh&&(t+=1),t}function o(n,r,i,o,s,c){let l=e[t];return l===void 0?(l={id:n.id,object:n,geometry:r,material:i,materialVariant:a(n),groupOrder:o,renderOrder:n.renderOrder,z:s,group:c},e[t]=l):(l.id=n.id,l.object=n,l.geometry=r,l.material=i,l.materialVariant=a(n),l.groupOrder=o,l.renderOrder=n.renderOrder,l.z=s,l.group=c),t++,l}return{opaque:n,transmissive:r,transparent:i,init:function(){t=0,n.length=0,r.length=0,i.length=0},push:function(e,t,a,s,c,l,u){u.reversedDepth===!0&&(c=-c);let d=o(e,t,a,s,c,l);a.transmission>0?r.push(d):a.transparent===!0?i.push(d):n.push(d)},unshift:function(e,t,a,s,c,l){let u=o(e,t,a,s,c,l);a.transmission>0?r.unshift(u):a.transparent===!0?i.unshift(u):n.unshift(u)},finish:function(){for(let n=t,r=e.length;n<r;n++){let t=e[n];if(t.id===null)break;t.id=null,t.object=null,t.geometry=null,t.material=null,t.group=null}},sort:function(e,t){n.length>1&&n.sort(e||ad),r.length>1&&r.sort(t||od),i.length>1&&i.sort(t||od)}}}function cd(){let e=new WeakMap;return{get:function(t,n){let r=e.get(t),i;return r===void 0?(i=new sd,e.set(t,[i])):n>=r.length?(i=new sd,r.push(i)):i=r[n],i},dispose:function(){e=new WeakMap}}}function ld(){let e={};return{get:function(t){if(e[t.id]!==void 0)return e[t.id];let n;switch(t.type){case`SunLight`:case`DirectionalLight`:n={direction:new L,color:new z};break;case`SpotLight`:n={position:new L,direction:new L,color:new z,distance:0,coneCos:0,penumbraCos:0,decay:0};break;case`PointLight`:n={position:new L,color:new z,distance:0,decay:0};break;case`HemisphereLight`:n={direction:new L,skyColor:new z,groundColor:new z};break;case`RectAreaLight`:n={color:new z,position:new L,halfWidth:new L,halfHeight:new L}}return e[t.id]=n,n}}}function ud(){let e={};return{get:function(t){if(e[t.id]!==void 0)return e[t.id];let n;switch(t.type){case`SunLight`:case`DirectionalLight`:case`SpotLight`:n={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new sr};break;case`PointLight`:n={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new sr,shadowCameraNear:1,shadowCameraFar:1e3}}return e[t.id]=n,n}}}var dd=0;function fd(e,t){return(t.castShadow?2:0)-(e.castShadow?2:0)+ +!!t.map-!!e.map}function pd(e){let t=new ld,n=ud(),r={version:0,hash:{sunLength:-1,directionalLength:-1,pointLength:-1,spotLength:-1,rectAreaLength:-1,hemiLength:-1,numSunShadows:-1,numDirectionalShadows:-1,numPointShadows:-1,numSpotShadows:-1,numSpotMaps:-1,numLightProbes:-1},ambient:[0,0,0],probe:[],sun:[],sunShadow:[],sunShadowMap:[],sunShadowMatrix:[],sunShadowCascade:[],directional:[],directionalShadow:[],directionalShadowMap:[],directionalShadowMatrix:[],spot:[],spotLightMap:[],spotShadow:[],spotShadowMap:[],spotLightMatrix:[],rectArea:[],rectAreaLTC1:null,rectAreaLTC2:null,point:[],pointShadow:[],pointShadowMap:[],pointShadowMatrix:[],hemi:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};for(let e=0;e<9;e++)r.probe.push(new L);let i=new L,a=new m,o=new m;return{setup:function(i){let a=0,o=0,s=0;for(let e=0;e<9;e++)r.probe[e].set(0,0,0);let c=0,l=0,u=0,d=0,f=0,p=0,m=0,h=0,g=0,_=0,v=0,y=0,b=0,x=0;i.sort(fd);for(let e=0,S=i.length;e<S;e++){let S=i[e],C=S.color,w=S.intensity,T=S.distance,E=null;if(S.shadow&&S.shadow.map&&(E=S.shadow.map.texture.format===1030?S.shadow.map.texture:S.shadow.map.depthTexture||S.shadow.map.texture),S.isAmbientLight)a+=C.r*w,o+=C.g*w,s+=C.b*w;else if(S.isLightProbe){for(let e=0;e<9;e++)r.probe[e].addScaledVector(S.sh.coefficients[e],w);x++}else if(S.isSunLight){let e=t.get(S);if(e.color.copy(S.color).multiplyScalar(S.intensity),S.castShadow){let e=S.shadow,t=n.get(S);t.shadowIntensity=e.intensity,t.shadowBias=e.bias,t.shadowNormalBias=e.normalBias,t.shadowRadius=e.radius,t.shadowMapSize.copy(e.mapSize).multiply(e.getFrameExtents()),r.sunShadow[l]=t,r.sunShadowMap[l]=E;let i=e.getViewportCount();for(let t=0;t<i;t++)r.sunShadowMatrix[u+t]=e.getMatrix(t),r.sunShadowCascade[u+t]=e._cascadeData[t];u+=i,l++}r.sun[c]=e,c++}else if(S.isDirectionalLight){let e=t.get(S);if(e.color.copy(S.color).multiplyScalar(S.intensity),S.castShadow){let e=S.shadow,t=n.get(S);t.shadowIntensity=e.intensity,t.shadowBias=e.bias,t.shadowNormalBias=e.normalBias,t.shadowRadius=e.radius,t.shadowMapSize=e.mapSize,r.directionalShadow[d]=t,r.directionalShadowMap[d]=E,r.directionalShadowMatrix[d]=S.shadow.matrix,g++}r.directional[d]=e,d++}else if(S.isSpotLight){let e=t.get(S);e.position.setFromMatrixPosition(S.matrixWorld),e.color.copy(C).multiplyScalar(w),e.distance=T,e.coneCos=Math.cos(S.angle),e.penumbraCos=Math.cos(S.angle*(1-S.penumbra)),e.decay=S.decay,r.spot[p]=e;let i=S.shadow;if(S.map&&(r.spotLightMap[y]=S.map,y++,i.updateMatrices(S),S.castShadow&&b++),r.spotLightMatrix[p]=i.matrix,S.castShadow){let e=n.get(S);e.shadowIntensity=i.intensity,e.shadowBias=i.bias,e.shadowNormalBias=i.normalBias,e.shadowRadius=i.radius,e.shadowMapSize=i.mapSize,r.spotShadow[p]=e,r.spotShadowMap[p]=E,v++}p++}else if(S.isRectAreaLight){let e=t.get(S);e.color.copy(C).multiplyScalar(w),e.halfWidth.set(S.width*.5,0,0),e.halfHeight.set(0,S.height*.5,0),r.rectArea[m]=e,m++}else if(S.isPointLight){let e=t.get(S);if(e.color.copy(S.color).multiplyScalar(S.intensity),e.distance=S.distance,e.decay=S.decay,S.castShadow){let e=S.shadow,t=n.get(S);t.shadowIntensity=e.intensity,t.shadowBias=e.bias,t.shadowNormalBias=e.normalBias,t.shadowRadius=e.radius,t.shadowMapSize=e.mapSize,t.shadowCameraNear=e.camera.near,t.shadowCameraFar=e.camera.far,r.pointShadow[f]=t,r.pointShadowMap[f]=E,r.pointShadowMatrix[f]=S.shadow.matrix,_++}r.point[f]=e,f++}else if(S.isHemisphereLight){let e=t.get(S);e.skyColor.copy(S.color).multiplyScalar(w),e.groundColor.copy(S.groundColor).multiplyScalar(w),r.hemi[h]=e,h++}}m>0&&(e.has(`OES_texture_float_linear`)===!0?(r.rectAreaLTC1=q.LTC_FLOAT_1,r.rectAreaLTC2=q.LTC_FLOAT_2):(r.rectAreaLTC1=q.LTC_HALF_1,r.rectAreaLTC2=q.LTC_HALF_2)),r.ambient[0]=a,r.ambient[1]=o,r.ambient[2]=s;let S=r.hash;(S.sunLength!==c||S.directionalLength!==d||S.pointLength!==f||S.spotLength!==p||S.rectAreaLength!==m||S.hemiLength!==h||S.numSunShadows!==l||S.numDirectionalShadows!==g||S.numPointShadows!==_||S.numSpotShadows!==v||S.numSpotMaps!==y||S.numLightProbes!==x)&&(r.sun.length=c,r.directional.length=d,r.spot.length=p,r.rectArea.length=m,r.point.length=f,r.hemi.length=h,r.sunShadow.length=l,r.sunShadowMap.length=l,r.sunShadowMatrix.length=u,r.sunShadowCascade.length=u,r.directionalShadow.length=g,r.directionalShadowMap.length=g,r.directionalShadowMatrix.length=g,r.pointShadow.length=_,r.pointShadowMap.length=_,r.pointShadowMatrix.length=_,r.spotShadow.length=v,r.spotShadowMap.length=v,r.spotLightMatrix.length=v+y-b,r.spotLightMap.length=y,r.numSpotLightShadowsWithMaps=b,r.numLightProbes=x,S.sunLength=c,S.directionalLength=d,S.pointLength=f,S.spotLength=p,S.rectAreaLength=m,S.hemiLength=h,S.numSunShadows=l,S.numDirectionalShadows=g,S.numPointShadows=_,S.numSpotShadows=v,S.numSpotMaps=y,S.numLightProbes=x,r.version=dd++)},setupView:function(e,t){let n=0,s=0,c=0,l=0,u=0,d=0,f=t.matrixWorldInverse;for(let t=0,p=e.length;t<p;t++){let p=e[t];if(p.isSunLight){let e=r.sun[n];e.direction.setFromMatrixPosition(p.matrixWorld),e.direction.transformDirection(f),n++}else if(p.isDirectionalLight){let e=r.directional[s];e.direction.setFromMatrixPosition(p.matrixWorld),i.setFromMatrixPosition(p.target.matrixWorld),e.direction.sub(i),e.direction.transformDirection(f),s++}else if(p.isSpotLight){let e=r.spot[l];e.position.setFromMatrixPosition(p.matrixWorld),e.position.applyMatrix4(f),e.direction.setFromMatrixPosition(p.matrixWorld),i.setFromMatrixPosition(p.target.matrixWorld),e.direction.sub(i),e.direction.transformDirection(f),l++}else if(p.isRectAreaLight){let e=r.rectArea[u];e.position.setFromMatrixPosition(p.matrixWorld),e.position.applyMatrix4(f),o.identity(),a.copy(p.matrixWorld),a.premultiply(f),o.extractRotation(a),e.halfWidth.set(p.width*.5,0,0),e.halfHeight.set(0,p.height*.5,0),e.halfWidth.applyMatrix4(o),e.halfHeight.applyMatrix4(o),u++}else if(p.isPointLight){let e=r.point[c];e.position.setFromMatrixPosition(p.matrixWorld),e.position.applyMatrix4(f),c++}else if(p.isHemisphereLight){let e=r.hemi[d];e.direction.setFromMatrixPosition(p.matrixWorld),e.direction.transformDirection(f),d++}}},state:r}}function md(e){let t=new pd(e),n=[],r=[],i=[],a={lightsArray:n,shadowsArray:r,lightProbeGridArray:i,camera:null,lights:t,transmissionRenderTarget:{},textureUnits:0};return{init:function(e){a.camera=e,n.length=0,r.length=0,i.length=0},state:a,setupLights:function(){t.setup(n),i.sort((e,t)=>e.priority-t.priority||e.id-t.id)},setupLightsView:function(e){t.setupView(n,e)},pushLight:function(e){e.isLightProbeGrid?i.push(e):n.push(e)},pushShadow:function(e){r.push(e)}}}function hd(e){let t=new WeakMap;return{get:function(n,r=0){let i=t.get(n),a;return i===void 0?(a=new md(e),t.set(n,[a])):r>=i.length?(a=new md(e),i.push(a)):a=i[r],a},dispose:function(){t=new WeakMap}}}var gd=`void main() {
	gl_Position = vec4( position, 1.0 );
}`,_d=`uniform sampler2D shadow_pass;
uniform vec2 resolution;
uniform float radius;
void main() {
	const float samples = float( VSM_SAMPLES );
	float mean = 0.0;
	float squared_mean = 0.0;
	float uvStride = samples <= 1.0 ? 0.0 : 2.0 / ( samples - 1.0 );
	float uvStart = samples <= 1.0 ? 0.0 : - 1.0;
	for ( float i = 0.0; i < samples; i ++ ) {
		float uvOffset = uvStart + i * uvStride;
		#ifdef HORIZONTAL_PASS
			vec2 distribution = texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( uvOffset, 0.0 ) * radius ) / resolution ).rg;
			mean += distribution.x;
			squared_mean += distribution.y * distribution.y + distribution.x * distribution.x;
		#else
			float depth = texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( 0.0, uvOffset ) * radius ) / resolution ).r;
			mean += depth;
			squared_mean += depth * depth;
		#endif
	}
	mean = mean / samples;
	squared_mean = squared_mean / samples;
	float std_dev = sqrt( max( 0.0, squared_mean - mean * mean ) );
	gl_FragColor = vec4( mean, std_dev, 0.0, 1.0 );
}`,ef=[new L(1,0,0),new L(-1,0,0),new L(0,1,0),new L(0,-1,0),new L(0,0,1),new L(0,0,-1)],tf=[new L(0,-1,0),new L(0,-1,0),new L(0,0,1),new L(0,0,-1),new L(0,-1,0),new L(0,-1,0)],nf=new m,rf=new L,af=new L;function of(e,t,n){let r=new _e,i=new sr,a=new sr,o=new p,s=new y,c=new _,l={},u=n.maxTextureSize,d={0:1,1:0,2:2},f=new O({defines:{VSM_SAMPLES:8},uniforms:{shadow_pass:{value:null},resolution:{value:new sr},radius:{value:4}},vertexShader:gd,fragmentShader:_d}),m=f.clone();m.defines.HORIZONTAL_PASS=1;let g=new W;g.setAttribute(`position`,new H(new Float32Array([-1,-1,.5,3,-1,.5,-1,3,.5]),3));let b=new ar(g,f),x=this;this.enabled=!1,this.autoUpdate=!0,this.needsUpdate=!1,this.type=1;let S=this.type;this.render=function(t,n,s){if(x.enabled===!1||x.autoUpdate===!1&&x.needsUpdate===!1||t.length===0)return;this.type===2&&(de(`WebGLShadowMap: PCFSoftShadowMap has been removed. Using PCFShadowMap instead.`),this.type=1);let c=e.getRenderTarget(),l=e.getActiveCubeFace(),d=e.getActiveMipmapLevel(),f=e.state;f.setBlending(0),f.buffers.depth.getReversed()===!0?f.buffers.color.setClear(0,0,0,0):f.buffers.color.setClear(1,1,1,1),f.buffers.depth.setTest(!0),f.setScissorTest(!1);let p=S!==this.type;p&&n.traverse(function(e){e.material&&(Array.isArray(e.material)?e.material.forEach(e=>e.needsUpdate=!0):e.material.needsUpdate=!0)});for(let c=0,l=t.length;c<l;c++){let l=t[c],d=l.shadow;if(d===void 0){de(`WebGLShadowMap:`,l,`has no shadow.`);continue}if(d.autoUpdate===!1&&d.needsUpdate===!1)continue;i.copy(d.mapSize);let m=d.getFrameExtents();i.multiply(m),a.copy(d.mapSize),(i.x>u||i.y>u)&&(i.x>u&&(a.x=Math.floor(u/m.x),i.x=a.x*m.x,d.mapSize.x=a.x),i.y>u&&(a.y=Math.floor(u/m.y),i.y=a.y*m.y,d.mapSize.y=a.y));let g=e.state.buffers.depth.getReversed();if(d.camera._reversedDepth=g,d.map===null||p===!0){if(d.map!==null&&(d.map.depthTexture!==null&&(d.map.depthTexture.dispose(),d.map.depthTexture=null),d.map.dispose()),this.type===3){if(l.isPointLight){de(`WebGLShadowMap: VSM shadow maps are not supported for PointLights. Use PCF or BasicShadowMap instead.`);continue}d.map=new v(i.x,i.y,{format:P,type:C,minFilter:_t,magFilter:_t,generateMipmaps:!1}),d.map.texture.name=l.name+`.shadowMap`,d.map.depthTexture=new sn(i.x,i.y,ur),d.map.depthTexture.name=l.name+`.shadowMapDepth`,d.map.depthTexture.format=h,d.map.depthTexture.compareFunction=null,d.map.depthTexture.minFilter=N,d.map.depthTexture.magFilter=N}else l.isPointLight?(d.map=new di(i.x),d.map.depthTexture=new ut(i.x,ot)):(d.map=new v(i.x,i.y),d.map.depthTexture=new sn(i.x,i.y,ot)),d.map.depthTexture.name=l.name+`.shadowMap`,d.map.depthTexture.format=h,this.type===1?(d.map.depthTexture.compareFunction=g?518:515,d.map.depthTexture.minFilter=_t,d.map.depthTexture.magFilter=_t):(d.map.depthTexture.compareFunction=null,d.map.depthTexture.minFilter=N,d.map.depthTexture.magFilter=N);d.camera.updateProjectionMatrix()}d.map.isWebGLCubeRenderTarget!==!0&&(d.map.width!==i.x||d.map.height!==i.y)&&d.map.setSize(i.x,i.y);let _=d.map.isWebGLCubeRenderTarget?6:d.getViewportCount();l.isPointLight!==!0&&d.updateMatrices(l,s);let y=d.camera.layers.mask&0xfffffffe?d.camera.layers:s.layers;for(let t=0;t<_;t++){let i=d.getCamera(t);if(l.isPointLight){let e=d.camera,n=d.matrix,r=l.distance||e.far;r!==e.far&&(e.far=r,e.updateProjectionMatrix()),rf.setFromMatrixPosition(l.matrixWorld),e.position.copy(rf),af.copy(e.position),af.add(ef[t]),e.up.copy(tf[t]),e.lookAt(af),e.updateMatrixWorld(),n.makeTranslation(-rf.x,-rf.y,-rf.z),nf.multiplyMatrices(e.projectionMatrix,e.matrixWorldInverse),d._frustum.setFromProjectionMatrix(nf,e.coordinateSystem,e.reversedDepth)}if(d.map.isWebGLCubeRenderTarget)e.setRenderTarget(d.map,t),e.clear();else{t===0&&(e.setRenderTarget(d.map),e.clear());let n=d.getViewport(t);o.set(a.x*n.x,a.y*n.y,a.x*n.z,a.y*n.w),f.viewport(o)}r=d.getFrustum(t),E(n,s,i,l,y,this.type)}d.isPointLightShadow!==!0&&this.type===3&&w(d,s),d.needsUpdate=!1}S=this.type,x.needsUpdate=!1,e.setRenderTarget(c,l,d)};function w(n,r){let a=t.update(b);f.defines.VSM_SAMPLES!==n.blurSamples&&(f.defines.VSM_SAMPLES=n.blurSamples,m.defines.VSM_SAMPLES=n.blurSamples,f.needsUpdate=!0,m.needsUpdate=!0),n.mapPass===null?n.mapPass=new v(i.x,i.y,{format:P,type:C}):(n.mapPass.width!==n.map.width||n.mapPass.height!==n.map.height)&&n.mapPass.setSize(n.map.width,n.map.height),f.uniforms.shadow_pass.value=n.map.depthTexture,f.uniforms.resolution.value.set(n.map.width,n.map.height),f.uniforms.radius.value=n.radius,e.setRenderTarget(n.mapPass),e.clear(),e.renderBufferDirect(r,null,a,f,b,null),m.uniforms.shadow_pass.value=n.mapPass.texture,m.uniforms.resolution.value.set(n.map.width,n.map.height),m.uniforms.radius.value=n.radius,e.setRenderTarget(n.map),e.clear(),e.renderBufferDirect(r,null,a,m,b,null)}function T(t,n,r,i){let a=null,o=r.isPointLight===!0?t.customDistanceMaterial:t.customDepthMaterial;if(o!==void 0)a=o;else if(a=r.isPointLight===!0?c:s,e.localClippingEnabled&&n.clipShadows===!0&&Array.isArray(n.clippingPlanes)&&n.clippingPlanes.length!==0||n.displacementMap&&n.displacementScale!==0||n.alphaMap&&n.alphaTest>0||n.map&&n.alphaTest>0||n.alphaToCoverage===!0){let e=a.uuid,t=n.uuid,r=l[e];r===void 0&&(r={},l[e]=r);let i=r[t];i===void 0&&(i=a.clone(),r[t]=i,n.addEventListener(`dispose`,D)),a=i}if(a.visible=n.visible,a.wireframe=n.wireframe,i===3?a.side=n.shadowSide===null?n.side:n.shadowSide:a.side=n.shadowSide===null?d[n.side]:n.shadowSide,a.alphaMap=n.alphaMap,a.alphaTest=n.alphaToCoverage===!0?.5:n.alphaTest,a.map=n.map,a.clipShadows=n.clipShadows,a.clippingPlanes=n.clippingPlanes,a.clipIntersection=n.clipIntersection,a.displacementMap=n.displacementMap,a.displacementScale=n.displacementScale,a.displacementBias=n.displacementBias,a.wireframeLinewidth=n.wireframeLinewidth,a.linewidth=n.linewidth,r.isPointLight===!0&&a.isMeshDistanceMaterial===!0){let t=e.properties.get(a);t.light=r}return a}function E(n,i,a,o,s,c){if(n.visible===!1)return;if(n.layers.test(s)&&(n.isMesh||n.isLine||n.isPoints)&&(n.castShadow||n.receiveShadow&&c===3)&&(!n.frustumCulled||n.intersectsFrustum(r))){n.modelViewMatrix.multiplyMatrices(a.matrixWorldInverse,n.matrixWorld);let r=t.update(n),s=n.material;if(Array.isArray(s)){let t=r.groups;for(let l=0,u=t.length;l<u;l++){let u=t[l],d=s[u.materialIndex];if(d&&d.visible){let t=T(n,d,o,c);n.onBeforeShadow(e,n,i,a,r,t,u),e.renderBufferDirect(a,null,r,t,n,u),n.onAfterShadow(e,n,i,a,r,t,u)}}}else if(s.visible){let t=T(n,s,o,c);n.onBeforeShadow(e,n,i,a,r,t,null),e.renderBufferDirect(a,null,r,t,n,null),n.onAfterShadow(e,n,i,a,r,t,null)}}let l=n.children;for(let e=0,t=l.length;e<t;e++)E(l[e],i,a,o,s,c)}function D(e){e.target.removeEventListener(`dispose`,D);for(let t in l){let n=l[t],r=e.target.uuid;r in n&&(n[r].dispose(),delete n[r])}}}function sf(e,t){let n=new function(){let t=!1,n=new p,r=null,i=new p(0,0,0,0);return{setMask:function(n){r!==n&&!t&&(e.colorMask(n,n,n,n),r=n)},setLocked:function(e){t=e},setClear:function(t,r,a,o,s){s===!0&&(t*=o,r*=o,a*=o),n.set(t,r,a,o),i.equals(n)===!1&&(e.clearColor(t,r,a,o),i.copy(n))},reset:function(){t=!1,r=null,i.set(-1,0,0,0)}}},r=new function(){let n=!1,r=!1,i=null,a=null,o=null;return{setReversed:function(e){if(r!==e){let n=t.get(`EXT_clip_control`);e?n.clipControlEXT(n.LOWER_LEFT_EXT,n.ZERO_TO_ONE_EXT):n.clipControlEXT(n.LOWER_LEFT_EXT,n.NEGATIVE_ONE_TO_ONE_EXT),r=e;let i=o;o=null,this.setClear(i)}},getReversed:function(){return r},setTest:function(t){t?se(e.DEPTH_TEST):ce(e.DEPTH_TEST)},setMask:function(t){i!==t&&!n&&(e.depthMask(t),i=t)},setFunc:function(t){if(r&&(t=u[t]),a!==t){switch(t){case 0:e.depthFunc(e.NEVER);break;case 1:e.depthFunc(e.ALWAYS);break;case 2:e.depthFunc(e.LESS);break;case 3:e.depthFunc(e.LEQUAL);break;case 4:e.depthFunc(e.EQUAL);break;case 5:e.depthFunc(e.GEQUAL);break;case 6:e.depthFunc(e.GREATER);break;case 7:e.depthFunc(e.NOTEQUAL);break;default:e.depthFunc(e.LEQUAL)}a=t}},setLocked:function(e){n=e},setClear:function(t){o!==t&&(o=t,r&&(t=1-t),e.clearDepth(t))},reset:function(){n=!1,i=null,a=null,o=null,r=!1}}},i=new function(){let t=!1,n=null,r=null,i=null,a=null,o=null,s=null,c=null,l=null;return{setTest:function(n){t||(n?se(e.STENCIL_TEST):ce(e.STENCIL_TEST))},setMask:function(r){n!==r&&!t&&(e.stencilMask(r),n=r)},setFunc:function(t,n,o){(r!==t||i!==n||a!==o)&&(e.stencilFunc(t,n,o),r=t,i=n,a=o)},setOp:function(t,n,r){(o!==t||s!==n||c!==r)&&(e.stencilOp(t,n,r),o=t,s=n,c=r)},setLocked:function(e){t=e},setClear:function(t){l!==t&&(e.clearStencil(t),l=t)},reset:function(){t=!1,n=null,r=null,i=null,a=null,o=null,s=null,c=null,l=null}}},a={},o=new WeakMap,s={},c={},l={},d=new WeakMap,f=[],m=null,h=!1,g=null,_=null,v=null,y=null,b=null,x=null,S=null,C=new z(0,0,0),w=0,T=!1,E=null,D=null,O=null,k=null,A=null,j=e.getParameter(e.MAX_COMBINED_TEXTURE_IMAGE_UNITS),ee=!1,M=0,N=e.getParameter(e.VERSION);N.indexOf(`WebGL`)===-1?N.indexOf(`OpenGL ES`)!==-1&&(M=parseFloat(/^OpenGL ES (\d)/.exec(N)[1]),ee=M>=2):(M=parseFloat(/^WebGL (\d)/.exec(N)[1]),ee=M>=1);let P=null,te={},ne=e.getParameter(e.SCISSOR_BOX),re=e.getParameter(e.VIEWPORT),ie=new p().fromArray(ne),ae=new p().fromArray(re);function F(t,n,r,i){let a=new Uint8Array(4),o=e.createTexture();e.bindTexture(t,o),e.texParameteri(t,e.TEXTURE_MIN_FILTER,e.NEAREST),e.texParameteri(t,e.TEXTURE_MAG_FILTER,e.NEAREST);for(let o=0;o<r;o++)t===e.TEXTURE_3D||t===e.TEXTURE_2D_ARRAY?e.texImage3D(n,0,e.RGBA,1,1,i,0,e.RGBA,e.UNSIGNED_BYTE,a):e.texImage2D(n+o,0,e.RGBA,1,1,0,e.RGBA,e.UNSIGNED_BYTE,a);return o}let oe={};oe[e.TEXTURE_2D]=F(e.TEXTURE_2D,e.TEXTURE_2D,1),oe[e.TEXTURE_CUBE_MAP]=F(e.TEXTURE_CUBE_MAP,e.TEXTURE_CUBE_MAP_POSITIVE_X,6),oe[e.TEXTURE_2D_ARRAY]=F(e.TEXTURE_2D_ARRAY,e.TEXTURE_2D_ARRAY,1,1),oe[e.TEXTURE_3D]=F(e.TEXTURE_3D,e.TEXTURE_3D,1,1),n.setClear(0,0,0,1),r.setClear(1),i.setClear(0),se(e.DEPTH_TEST),r.setFunc(3),de(!1),fe(1),se(e.CULL_FACE),ue(0);function se(t){s[t]!==!0&&(e.enable(t),s[t]=!0)}function ce(t){s[t]!==!1&&(e.disable(t),s[t]=!1)}let le={100:e.FUNC_ADD,101:e.FUNC_SUBTRACT,102:e.FUNC_REVERSE_SUBTRACT};le[103]=e.MIN,le[104]=e.MAX;let I={200:e.ZERO,201:e.ONE,202:e.SRC_COLOR,204:e.SRC_ALPHA,210:e.SRC_ALPHA_SATURATE,208:e.DST_COLOR,206:e.DST_ALPHA,203:e.ONE_MINUS_SRC_COLOR,205:e.ONE_MINUS_SRC_ALPHA,209:e.ONE_MINUS_DST_COLOR,207:e.ONE_MINUS_DST_ALPHA,211:e.CONSTANT_COLOR,212:e.ONE_MINUS_CONSTANT_COLOR,213:e.CONSTANT_ALPHA,214:e.ONE_MINUS_CONSTANT_ALPHA};function ue(t,n,r,i,a,o,s,c,l,u){if(t===0)h===!0&&(ce(e.BLEND),h=!1);else if(h===!1&&(se(e.BLEND),h=!0),t!==5){if(t!==g||u!==T){if((_!==100||b!==100)&&(e.blendEquation(e.FUNC_ADD),_=100,b=100),u)switch(t){case 1:e.blendFuncSeparate(e.ONE,e.ONE_MINUS_SRC_ALPHA,e.ONE,e.ONE_MINUS_SRC_ALPHA);break;case 2:e.blendFunc(e.ONE,e.ONE);break;case 3:e.blendFuncSeparate(e.ZERO,e.ONE_MINUS_SRC_COLOR,e.ZERO,e.ONE);break;case 4:e.blendFuncSeparate(e.DST_COLOR,e.ONE_MINUS_SRC_ALPHA,e.ZERO,e.ONE);break;default:on(`WebGLState: Invalid blending: `,t)}else switch(t){case 1:e.blendFuncSeparate(e.SRC_ALPHA,e.ONE_MINUS_SRC_ALPHA,e.ONE,e.ONE_MINUS_SRC_ALPHA);break;case 2:e.blendFuncSeparate(e.SRC_ALPHA,e.ONE,e.ONE,e.ONE);break;case 3:on(`WebGLState: SubtractiveBlending requires material.premultipliedAlpha = true`);break;case 4:on(`WebGLState: MultiplyBlending requires material.premultipliedAlpha = true`);break;default:on(`WebGLState: Invalid blending: `,t)}v=null,y=null,x=null,S=null,C.set(0,0,0),w=0,g=t,T=u}}else a||=n,o||=r,s||=i,(n!==_||a!==b)&&(e.blendEquationSeparate(le[n],le[a]),_=n,b=a),(r!==v||i!==y||o!==x||s!==S)&&(e.blendFuncSeparate(I[r],I[i],I[o],I[s]),v=r,y=i,x=o,S=s),(c.equals(C)===!1||l!==w)&&(e.blendColor(c.r,c.g,c.b,l),C.copy(c),w=l),g=t,T=!1}function de(t){E!==t&&(t?e.frontFace(e.CW):e.frontFace(e.CCW),E=t)}function fe(t){t===0?ce(e.CULL_FACE):(se(e.CULL_FACE),t!==D&&(t===1?e.cullFace(e.BACK):t===2?e.cullFace(e.FRONT):e.cullFace(e.FRONT_AND_BACK))),D=t}function pe(t,n,i){t?(se(e.POLYGON_OFFSET_FILL),(k!==n||A!==i)&&(k=n,A=i,r.getReversed()&&(n=-n,i=-i),e.polygonOffset(n,i))):ce(e.POLYGON_OFFSET_FILL)}return{buffers:{color:n,depth:r,stencil:i},enable:se,disable:ce,bindFramebuffer:function(t,n){return l[t]!==n&&(e.bindFramebuffer(t,n),l[t]=n,t===e.DRAW_FRAMEBUFFER&&(l[e.FRAMEBUFFER]=n),t===e.FRAMEBUFFER&&(l[e.DRAW_FRAMEBUFFER]=n),!0)},drawBuffers:function(t,n){let r=f,i=!1;if(t){(r=d.get(n))===void 0&&(r=[],d.set(n,r));let a=t.textures;if(r.length!==a.length||r[0]!==e.COLOR_ATTACHMENT0){for(let t=0,n=a.length;t<n;t++)r[t]=e.COLOR_ATTACHMENT0+t;r.length=a.length,i=!0}}else r[0]!==e.BACK&&(r[0]=e.BACK,i=!0);i&&e.drawBuffers(r)},useProgram:function(t){return m!==t&&(e.useProgram(t),m=t,!0)},setBlending:ue,setMaterial:function(t,a){t.side===2?ce(e.CULL_FACE):se(e.CULL_FACE);let o=t.side===1;a&&(o=!o),de(o),t.blending===1&&t.transparent===!1?ue(0):ue(t.blending,t.blendEquation,t.blendSrc,t.blendDst,t.blendEquationAlpha,t.blendSrcAlpha,t.blendDstAlpha,t.blendColor,t.blendAlpha,t.premultipliedAlpha),r.setFunc(t.depthFunc),r.setTest(t.depthTest),r.setMask(t.depthWrite),n.setMask(t.colorWrite);let s=t.stencilWrite;i.setTest(s),s&&(i.setMask(t.stencilWriteMask),i.setFunc(t.stencilFunc,t.stencilRef,t.stencilFuncMask),i.setOp(t.stencilFail,t.stencilZFail,t.stencilZPass)),pe(t.polygonOffset,t.polygonOffsetFactor,t.polygonOffsetUnits),t.alphaToCoverage===!0?se(e.SAMPLE_ALPHA_TO_COVERAGE):ce(e.SAMPLE_ALPHA_TO_COVERAGE)},setFlipSided:de,setCullFace:fe,setLineWidth:function(t){t!==O&&(ee&&e.lineWidth(t),O=t)},setPolygonOffset:pe,setScissorTest:function(t){t?se(e.SCISSOR_TEST):ce(e.SCISSOR_TEST)},activeTexture:function(t){t===void 0&&(t=e.TEXTURE0+j-1),P!==t&&(e.activeTexture(t),P=t)},bindTexture:function(t,n,r){r===void 0&&(r=P===null?e.TEXTURE0+j-1:P);let i=te[r];i===void 0&&(i={type:void 0,texture:void 0},te[r]=i),(i.type!==t||i.texture!==n)&&(P!==r&&(e.activeTexture(r),P=r),e.bindTexture(t,n||oe[t]),i.type=t,i.texture=n)},unbindTexture:function(){let t=te[P];t!==void 0&&t.type!==void 0&&(e.bindTexture(t.type,null),t.type=void 0,t.texture=void 0)},compressedTexImage2D:function(){try{e.compressedTexImage2D(...arguments)}catch(e){on(`WebGLState:`,e)}},compressedTexImage3D:function(){try{e.compressedTexImage3D(...arguments)}catch(e){on(`WebGLState:`,e)}},texImage2D:function(){try{e.texImage2D(...arguments)}catch(e){on(`WebGLState:`,e)}},texImage3D:function(){try{e.texImage3D(...arguments)}catch(e){on(`WebGLState:`,e)}},pixelStorei:function(t,n){c[t]!==n&&(e.pixelStorei(t,n),c[t]=n)},getParameter:function(t){return c[t]===void 0?e.getParameter(t):c[t]},updateUBOMapping:function(t,n){let r=o.get(n);r===void 0&&(r=new WeakMap,o.set(n,r));let i=r.get(t);i===void 0&&(i=e.getUniformBlockIndex(n,t.name),e.uniformBlockBinding(n,i,i),r.set(t,i))},uniformBlockBinding:function(t,n,r){let i=o.get(n).get(t);a[i]!==r&&(e.bindBufferBase(e.UNIFORM_BUFFER,i,r),a[i]=r)},texStorage2D:function(){try{e.texStorage2D(...arguments)}catch(e){on(`WebGLState:`,e)}},texStorage3D:function(){try{e.texStorage3D(...arguments)}catch(e){on(`WebGLState:`,e)}},texSubImage2D:function(){try{e.texSubImage2D(...arguments)}catch(e){on(`WebGLState:`,e)}},texSubImage3D:function(){try{e.texSubImage3D(...arguments)}catch(e){on(`WebGLState:`,e)}},compressedTexSubImage2D:function(){try{e.compressedTexSubImage2D(...arguments)}catch(e){on(`WebGLState:`,e)}},compressedTexSubImage3D:function(){try{e.compressedTexSubImage3D(...arguments)}catch(e){on(`WebGLState:`,e)}},scissor:function(t){ie.equals(t)===!1&&(e.scissor(t.x,t.y,t.z,t.w),ie.copy(t))},viewport:function(t){ae.equals(t)===!1&&(e.viewport(t.x,t.y,t.z,t.w),ae.copy(t))},reset:function(){e.disable(e.BLEND),e.disable(e.CULL_FACE),e.disable(e.DEPTH_TEST),e.disable(e.POLYGON_OFFSET_FILL),e.disable(e.SCISSOR_TEST),e.disable(e.STENCIL_TEST),e.disable(e.SAMPLE_ALPHA_TO_COVERAGE),e.blendEquation(e.FUNC_ADD),e.blendFunc(e.ONE,e.ZERO),e.blendFuncSeparate(e.ONE,e.ZERO,e.ONE,e.ZERO),e.blendColor(0,0,0,0),e.colorMask(!0,!0,!0,!0),e.clearColor(0,0,0,0),e.depthMask(!0),e.depthFunc(e.LESS),r.setReversed(!1),e.clearDepth(1),e.stencilMask(0xffffffff),e.stencilFunc(e.ALWAYS,0,0xffffffff),e.stencilOp(e.KEEP,e.KEEP,e.KEEP),e.clearStencil(0),e.cullFace(e.BACK),e.frontFace(e.CCW),e.polygonOffset(0,0),e.activeTexture(e.TEXTURE0),e.bindFramebuffer(e.FRAMEBUFFER,null),e.bindFramebuffer(e.DRAW_FRAMEBUFFER,null),e.bindFramebuffer(e.READ_FRAMEBUFFER,null),e.useProgram(null),e.lineWidth(1),e.scissor(0,0,e.canvas.width,e.canvas.height),e.viewport(0,0,e.canvas.width,e.canvas.height),e.pixelStorei(e.PACK_ALIGNMENT,4),e.pixelStorei(e.UNPACK_ALIGNMENT,4),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!1),e.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1),e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,e.BROWSER_DEFAULT_WEBGL),e.pixelStorei(e.PACK_ROW_LENGTH,0),e.pixelStorei(e.PACK_SKIP_PIXELS,0),e.pixelStorei(e.PACK_SKIP_ROWS,0),e.pixelStorei(e.UNPACK_ROW_LENGTH,0),e.pixelStorei(e.UNPACK_IMAGE_HEIGHT,0),e.pixelStorei(e.UNPACK_SKIP_PIXELS,0),e.pixelStorei(e.UNPACK_SKIP_ROWS,0),e.pixelStorei(e.UNPACK_SKIP_IMAGES,0),s={},c={},P=null,te={},l={},a={},d=new WeakMap,f=[],m=null,h=!1,g=null,_=null,v=null,y=null,b=null,x=null,S=null,C=new z(0,0,0),w=0,T=!1,E=null,D=null,O=null,k=null,A=null,ie.set(0,0,e.canvas.width,e.canvas.height),ae.set(0,0,e.canvas.width,e.canvas.height),n.reset(),r.reset(),i.reset()}}}function cf(e,t,n,r,i,a,o){let s=t.has(`WEBGL_multisampled_render_to_texture`)?t.get(`WEBGL_multisampled_render_to_texture`):null,c=typeof navigator>`u`?!1:/OculusBrowser/g.test(navigator.userAgent),u=new sr,d=new WeakMap,f=new Set,p,m=new WeakMap,h=new Set,g=new FinalizationRegistry(e=>h.delete(e)),_=!1;try{_=typeof OffscreenCanvas<`u`&&new OffscreenCanvas(1,1).getContext(`2d`)!==null}catch{}function v(e,t){return _?new OffscreenCanvas(e,t):l(`canvas`)}function y(e,t,n){let r=1,i=ot(e);if((i.width>n||i.height>n)&&(r=n/Math.max(i.width,i.height)),r<1){if(typeof HTMLImageElement<`u`&&e instanceof HTMLImageElement||typeof HTMLCanvasElement<`u`&&e instanceof HTMLCanvasElement||typeof ImageBitmap<`u`&&e instanceof ImageBitmap||typeof VideoFrame<`u`&&e instanceof VideoFrame){let n=Math.floor(r*i.width),a=Math.floor(r*i.height);p===void 0&&(p=v(n,a));let o=t?v(n,a):p;return o.width=n,o.height=a,o.getContext(`2d`).drawImage(e,0,0,n,a),de(`WebGLRenderer: Texture has been resized from (`+i.width+`x`+i.height+`) to (`+n+`x`+a+`).`),o}return`data`in e&&de(`WebGLRenderer: Image in DataTexture is too big (`+i.width+`x`+i.height+`).`),e}return e}function b(e){return e.generateMipmaps}function x(t){e.generateMipmap(t)}function S(t){return t.isWebGLCubeRenderTarget?e.TEXTURE_CUBE_MAP:t.isWebGL3DRenderTarget?e.TEXTURE_3D:t.isWebGLArrayRenderTarget||t.isCompressedArrayTexture?e.TEXTURE_2D_ARRAY:e.TEXTURE_2D}function C(n,r,i,a,o,s=!1){if(n!==null){if(e[n]!==void 0)return e[n];de(`WebGLRenderer: Attempt to use non-existing WebGL internal format '`+n+`'`)}let c;a&&((c=t.get(`EXT_texture_norm16`))||de(`WebGLRenderer: Unable to use normalized textures without EXT_texture_norm16 extension`));let l=r;if(r===e.RED&&(i===e.FLOAT&&(l=e.R32F),i===e.HALF_FLOAT&&(l=e.R16F),i===e.UNSIGNED_BYTE&&(l=e.R8),i===e.UNSIGNED_SHORT&&c&&(l=c.R16_EXT),i===e.SHORT&&c&&(l=c.R16_SNORM_EXT)),r===e.RED_INTEGER&&(i===e.UNSIGNED_BYTE&&(l=e.R8UI),i===e.UNSIGNED_SHORT&&(l=e.R16UI),i===e.UNSIGNED_INT&&(l=e.R32UI),i===e.BYTE&&(l=e.R8I),i===e.SHORT&&(l=e.R16I),i===e.INT&&(l=e.R32I)),r===e.RG&&(i===e.FLOAT&&(l=e.RG32F),i===e.HALF_FLOAT&&(l=e.RG16F),i===e.UNSIGNED_BYTE&&(l=e.RG8),i===e.UNSIGNED_SHORT&&c&&(l=c.RG16_EXT),i===e.SHORT&&c&&(l=c.RG16_SNORM_EXT)),r===e.RG_INTEGER&&(i===e.UNSIGNED_BYTE&&(l=e.RG8UI),i===e.UNSIGNED_SHORT&&(l=e.RG16UI),i===e.UNSIGNED_INT&&(l=e.RG32UI),i===e.BYTE&&(l=e.RG8I),i===e.SHORT&&(l=e.RG16I),i===e.INT&&(l=e.RG32I)),r===e.RGB_INTEGER&&(i===e.UNSIGNED_BYTE&&(l=e.RGB8UI),i===e.UNSIGNED_SHORT&&(l=e.RGB16UI),i===e.UNSIGNED_INT&&(l=e.RGB32UI),i===e.BYTE&&(l=e.RGB8I),i===e.SHORT&&(l=e.RGB16I),i===e.INT&&(l=e.RGB32I)),r===e.RGBA_INTEGER&&(i===e.UNSIGNED_BYTE&&(l=e.RGBA8UI),i===e.UNSIGNED_SHORT&&(l=e.RGBA16UI),i===e.UNSIGNED_INT&&(l=e.RGBA32UI),i===e.BYTE&&(l=e.RGBA8I),i===e.SHORT&&(l=e.RGBA16I),i===e.INT&&(l=e.RGBA32I)),r===e.RGB&&(i===e.UNSIGNED_SHORT&&c&&(l=c.RGB16_EXT),i===e.SHORT&&c&&(l=c.RGB16_SNORM_EXT),i===e.UNSIGNED_INT_5_9_9_9_REV&&(l=e.RGB9_E5),i===e.UNSIGNED_INT_10F_11F_11F_REV&&(l=e.R11F_G11F_B10F)),r===e.RGBA){let t=s?st:at.getTransfer(o);i===e.FLOAT&&(l=e.RGBA32F),i===e.HALF_FLOAT&&(l=e.RGBA16F),i===e.UNSIGNED_BYTE&&(l=t===`srgb`?e.SRGB8_ALPHA8:e.RGBA8),i===e.UNSIGNED_SHORT&&c&&(l=c.RGBA16_EXT),i===e.SHORT&&c&&(l=c.RGBA16_SNORM_EXT),i===e.UNSIGNED_SHORT_4_4_4_4&&(l=e.RGBA4),i===e.UNSIGNED_SHORT_5_5_5_1&&(l=e.RGB5_A1)}return(l===e.R16F||l===e.R32F||l===e.RG16F||l===e.RG32F||l===e.RGBA16F||l===e.RGBA32F)&&t.get(`EXT_color_buffer_float`),l}function w(t,n){let r;return t?n===null||n===1014||n===1020?r=e.DEPTH24_STENCIL8:n===1015?r=e.DEPTH32F_STENCIL8:n===1012&&(r=e.DEPTH24_STENCIL8,de(`DepthTexture: 16 bit depth attachment is not supported with stencil. Using 24-bit attachment.`)):n===null||n===1014||n===1020?r=e.DEPTH_COMPONENT24:n===1015?r=e.DEPTH_COMPONENT32F:n===1012&&(r=e.DEPTH_COMPONENT16),r}function T(e,t){return b(e)===!0||e.isFramebufferTexture&&e.minFilter!==1003&&e.minFilter!==1006?Math.log2(Math.max(t.width,t.height))+1:e.mipmaps.length>0?e.mipmaps.length:e.isCompressedTexture&&Array.isArray(e.image)?t.mipmaps.length:1}function E(e){let t=new WeakRef(e);r.get(e).__ref=t,h.add(t),g.register(e,t,t)}function D(e){let t=r.get(e).__ref;t!==void 0&&(h.delete(t),g.unregister(t))}function O(e){A(e.target)}function k(e){j(e.target)}function A(e){e.removeEventListener(`dispose`,O),D(e),ee(e),e.isVideoTexture&&d.delete(e),e.isHTMLTexture&&f.delete(e)}function j(e){e.removeEventListener(`dispose`,k),D(e),P(e)}function ee(e){let t=r.get(e);if(t.__webglInit===void 0)return;let n=e.source,i=m.get(n);if(i){let r=i[t.__cacheKey];r.usedTimes--,r.usedTimes===0&&M(e),Object.keys(i).length===0&&m.delete(n)}r.remove(e)}function M(t){let n=r.get(t);e.deleteTexture(n.__webglTexture);let i=t.source,a=m.get(i);delete a[n.__cacheKey],o.memory.textures--}function P(t){let n=r.get(t);n.__depthDisposeCallback&&n.__depthDisposeCallback();let i=t.depthTexture;if(i&&i.renderTarget===t&&A(i),t.isWebGLCubeRenderTarget)for(let t=0;t<6;t++){if(Array.isArray(n.__webglFramebuffer[t]))for(let r=0;r<n.__webglFramebuffer[t].length;r++)e.deleteFramebuffer(n.__webglFramebuffer[t][r]);else e.deleteFramebuffer(n.__webglFramebuffer[t]);n.__webglDepthbuffer&&e.deleteRenderbuffer(n.__webglDepthbuffer[t])}else{if(Array.isArray(n.__webglFramebuffer))for(let t=0;t<n.__webglFramebuffer.length;t++)e.deleteFramebuffer(n.__webglFramebuffer[t]);else e.deleteFramebuffer(n.__webglFramebuffer);if(n.__webglDepthbuffer&&e.deleteRenderbuffer(n.__webglDepthbuffer),n.__webglMultisampledFramebuffer&&e.deleteFramebuffer(n.__webglMultisampledFramebuffer),n.__webglColorRenderbuffer)for(let t=0;t<n.__webglColorRenderbuffer.length;t++)n.__webglColorRenderbuffer[t]&&e.deleteRenderbuffer(n.__webglColorRenderbuffer[t]);n.__webglDepthRenderbuffer&&e.deleteRenderbuffer(n.__webglDepthRenderbuffer)}let a=t.textures;for(let t=0,n=a.length;t<n;t++){let n=r.get(a[t]);n.__webglTexture&&(e.deleteTexture(n.__webglTexture),o.memory.textures--),r.remove(a[t])}r.remove(t)}let ie=0;function ae(e){let t=[];return t.push(e.wrapS),t.push(e.wrapT),t.push(e.wrapR||0),t.push(e.magFilter),t.push(e.minFilter),t.push(e.anisotropy),t.push(e.internalFormat),t.push(e.format),t.push(e.type),t.push(e.generateMipmaps),t.push(e.mipmapsAutoUpdate),t.push(e.premultiplyAlpha),t.push(e.flipY),t.push(e.unpackAlignment),t.push(e.colorSpace),t.join()}function F(t,i){let a=r.get(t);if(t.isVideoTexture&&function(e){let t=o.render.frame;d.get(e)!==t&&(d.set(e,t),e.update())}(t),t.isRenderTargetTexture===!1&&t.isExternalTexture!==!0&&t.version>0&&a.__version!==t.version){let e=t.image;if(e===null)de(`WebGLRenderer: Texture marked for update but no image data found.`);else if(e.complete===!1)de(`WebGLRenderer: Texture marked for update but image is incomplete`);else{R(a,t,i);return}}else t.isExternalTexture&&(a.__webglTexture=t.sourceTexture?t.sourceTexture:null);n.bindTexture(e.TEXTURE_2D,a.__webglTexture,e.TEXTURE0+i)}function oe(t,i){let a=r.get(t);t.version>0&&a.__version!==t.version?me(a,t,i):n.bindTexture(e.TEXTURE_CUBE_MAP,a.__webglTexture,e.TEXTURE0+i)}let se={[dr]:e.REPEAT,[B]:e.CLAMP_TO_EDGE,[V]:e.MIRRORED_REPEAT},le={[N]:e.NEAREST,[ce]:e.NEAREST_MIPMAP_NEAREST,[ne]:e.NEAREST_MIPMAP_LINEAR,[_t]:e.LINEAR,[nn]:e.LINEAR_MIPMAP_NEAREST,[ln]:e.LINEAR_MIPMAP_LINEAR},I={512:e.NEVER,519:e.ALWAYS,513:e.LESS,515:e.LEQUAL,514:e.EQUAL,518:e.GEQUAL,516:e.GREATER,517:e.NOTEQUAL};function ue(n,a){if(a.type===1015&&t.has(`OES_texture_float_linear`)===!1&&(a.magFilter===1006||a.magFilter===1007||a.magFilter===1005||a.magFilter===1008||a.minFilter===1006||a.minFilter===1007||a.minFilter===1005||a.minFilter===1008)&&de(`WebGLRenderer: Unable to use linear filtering with floating point textures. OES_texture_float_linear not supported on this device.`),e.texParameteri(n,e.TEXTURE_WRAP_S,se[a.wrapS]),e.texParameteri(n,e.TEXTURE_WRAP_T,se[a.wrapT]),(n===e.TEXTURE_3D||n===e.TEXTURE_2D_ARRAY)&&e.texParameteri(n,e.TEXTURE_WRAP_R,se[a.wrapR]),e.texParameteri(n,e.TEXTURE_MAG_FILTER,le[a.magFilter]),e.texParameteri(n,e.TEXTURE_MIN_FILTER,le[a.minFilter]),a.compareFunction&&(e.texParameteri(n,e.TEXTURE_COMPARE_MODE,e.COMPARE_REF_TO_TEXTURE),e.texParameteri(n,e.TEXTURE_COMPARE_FUNC,I[a.compareFunction])),t.has(`EXT_texture_filter_anisotropic`)===!0){if(a.magFilter===1003||a.minFilter!==1005&&a.minFilter!==1008||a.type===1015&&t.has(`OES_texture_float_linear`)===!1)return;if(a.anisotropy>1||r.get(a).__currentAnisotropy){let o=t.get(`EXT_texture_filter_anisotropic`);e.texParameterf(n,o.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(a.anisotropy,i.getMaxAnisotropy())),r.get(a).__currentAnisotropy=a.anisotropy}}}function fe(t,n){let r=!1;t.__webglInit===void 0&&(t.__webglInit=!0,n.addEventListener(`dispose`,O),E(n));let i=n.source,a=m.get(i);a===void 0&&(a={},m.set(i,a));let s=ae(n);if(s!==t.__cacheKey){a[s]===void 0&&(a[s]={texture:e.createTexture(),usedTimes:0},o.memory.textures++,r=!0),a[s].usedTimes++;let i=a[t.__cacheKey];i!==void 0&&(a[t.__cacheKey].usedTimes--,i.usedTimes===0&&M(n)),t.__cacheKey=s,t.__webglTexture=a[s].texture}return r}function pe(e,t,n){return Math.floor(Math.floor(e/n)/t)}function L(t,r,i,a){let o=t.updateRanges;if(o.length===0)n.texSubImage2D(e.TEXTURE_2D,0,0,0,r.width,r.height,i,a,r.data);else{o.sort((e,t)=>e.start-t.start);let s=0;for(let e=1;e<o.length;e++){let t=o[s],n=o[e],i=t.start+t.count,a=pe(n.start,r.width,4),c=pe(t.start,r.width,4);n.start<=i+1&&a===c&&pe(n.start+n.count-1,r.width,4)===a?t.count=Math.max(t.count,n.start+n.count-t.start):(++s,o[s]=n)}o.length=s+1;let c=n.getParameter(e.UNPACK_ROW_LENGTH),l=n.getParameter(e.UNPACK_SKIP_PIXELS),u=n.getParameter(e.UNPACK_SKIP_ROWS);n.pixelStorei(e.UNPACK_ROW_LENGTH,r.width);for(let t=0,s=o.length;t<s;t++){let s=o[t],c=Math.floor(s.start/4),l=Math.ceil(s.count/4),u=c%r.width,d=Math.floor(c/r.width),f=l;n.pixelStorei(e.UNPACK_SKIP_PIXELS,u),n.pixelStorei(e.UNPACK_SKIP_ROWS,d),n.texSubImage2D(e.TEXTURE_2D,0,u,d,f,1,i,a,r.data)}t.clearUpdateRanges(),n.pixelStorei(e.UNPACK_ROW_LENGTH,c),n.pixelStorei(e.UNPACK_SKIP_PIXELS,l),n.pixelStorei(e.UNPACK_SKIP_ROWS,u)}}function R(t,o,s){let c=e.TEXTURE_2D;(o.isDataArrayTexture||o.isCompressedArrayTexture)&&(c=e.TEXTURE_2D_ARRAY),o.isData3DTexture&&(c=e.TEXTURE_3D);let l=fe(t,o),u=o.source;n.bindTexture(c,t.__webglTexture,e.TEXTURE0+s);let d=r.get(u);if(u.version!==d.__version||l===!0){if(n.activeTexture(e.TEXTURE0+s),!(typeof ImageBitmap<`u`&&o.image instanceof ImageBitmap)){let t=at.getPrimaries(at.workingColorSpace),r=o.colorSpace===``?null:at.getPrimaries(o.colorSpace),i=o.colorSpace===``||t===r?e.NONE:e.BROWSER_DEFAULT_WEBGL;n.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,o.flipY),n.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,o.premultiplyAlpha),n.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,i)}n.pixelStorei(e.UNPACK_ALIGNMENT,o.unpackAlignment);let t=y(o.image,!1,i.maxTextureSize);t=it(o,t);let r=a.convert(o.format,o.colorSpace),p=a.convert(o.type),m=C(o.internalFormat,r,p,o.normalized,o.colorSpace,o.isVideoTexture);ue(c,o);let h,g=o.mipmaps,_=o.isVideoTexture!==!0,v=d.__version===void 0||l===!0,S=u.dataReady,E=T(o,t);if(o.isDepthTexture)m=w(o.format===re,o.type),v&&(_?n.texStorage2D(e.TEXTURE_2D,1,m,t.width,t.height):n.texImage2D(e.TEXTURE_2D,0,m,t.width,t.height,0,r,p,null));else if(o.isDataTexture){if(g.length>0){_&&v&&n.texStorage2D(e.TEXTURE_2D,E,m,g[0].width,g[0].height);for(let t=0,i=g.length;t<i;t++)h=g[t],_?S&&n.texSubImage2D(e.TEXTURE_2D,t,0,0,h.width,h.height,r,p,h.data):n.texImage2D(e.TEXTURE_2D,t,m,h.width,h.height,0,r,p,h.data);o.generateMipmaps=!1}else _?(v&&n.texStorage2D(e.TEXTURE_2D,E,m,t.width,t.height),S&&L(o,t,r,p)):n.texImage2D(e.TEXTURE_2D,0,m,t.width,t.height,0,r,p,t.data)}else if(o.isCompressedTexture){if(o.isCompressedArrayTexture){_&&v&&n.texStorage3D(e.TEXTURE_2D_ARRAY,E,m,g[0].width,g[0].height,t.depth);for(let i=0,a=g.length;i<a;i++)if(h=g[i],o.format!==1023){if(r!==null){if(_){if(S){if(o.layerUpdates.size>0){let t=te(h.width,h.height,o.format,o.type);for(let a of o.layerUpdates){let o=h.data.subarray(a*t/h.data.BYTES_PER_ELEMENT,(a+1)*t/h.data.BYTES_PER_ELEMENT);n.compressedTexSubImage3D(e.TEXTURE_2D_ARRAY,i,0,0,a,h.width,h.height,1,r,o)}}else n.compressedTexSubImage3D(e.TEXTURE_2D_ARRAY,i,0,0,0,h.width,h.height,t.depth,r,h.data)}}else n.compressedTexImage3D(e.TEXTURE_2D_ARRAY,i,m,h.width,h.height,t.depth,0,h.data,0,0)}else de(`WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()`)}else _?S&&n.texSubImage3D(e.TEXTURE_2D_ARRAY,i,0,0,0,h.width,h.height,t.depth,r,p,h.data):n.texImage3D(e.TEXTURE_2D_ARRAY,i,m,h.width,h.height,t.depth,0,r,p,h.data);o.layerUpdates.size>0&&o.clearLayerUpdates()}else{_&&v&&n.texStorage2D(e.TEXTURE_2D,E,m,g[0].width,g[0].height);for(let t=0,i=g.length;t<i;t++)h=g[t],o.format===1023?_?S&&n.texSubImage2D(e.TEXTURE_2D,t,0,0,h.width,h.height,r,p,h.data):n.texImage2D(e.TEXTURE_2D,t,m,h.width,h.height,0,r,p,h.data):r===null?de(`WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()`):_?S&&n.compressedTexSubImage2D(e.TEXTURE_2D,t,0,0,h.width,h.height,r,h.data):n.compressedTexImage2D(e.TEXTURE_2D,t,m,h.width,h.height,0,h.data)}}else if(o.isDataArrayTexture){if(_){if(v&&n.texStorage3D(e.TEXTURE_2D_ARRAY,E,m,t.width,t.height,t.depth),S){if(o.layerUpdates.size>0){let i=te(t.width,t.height,o.format,o.type);for(let a of o.layerUpdates){let o=t.data.subarray(a*i/t.data.BYTES_PER_ELEMENT,(a+1)*i/t.data.BYTES_PER_ELEMENT);n.texSubImage3D(e.TEXTURE_2D_ARRAY,0,0,0,a,t.width,t.height,1,r,p,o)}o.clearLayerUpdates()}else n.texSubImage3D(e.TEXTURE_2D_ARRAY,0,0,0,0,t.width,t.height,t.depth,r,p,t.data)}}else n.texImage3D(e.TEXTURE_2D_ARRAY,0,m,t.width,t.height,t.depth,0,r,p,t.data)}else if(o.isData3DTexture)_?(v&&n.texStorage3D(e.TEXTURE_3D,E,m,t.width,t.height,t.depth),S&&n.texSubImage3D(e.TEXTURE_3D,0,0,0,0,t.width,t.height,t.depth,r,p,t.data)):n.texImage3D(e.TEXTURE_3D,0,m,t.width,t.height,t.depth,0,r,p,t.data);else if(o.isFramebufferTexture){if(v){if(_)n.texStorage2D(e.TEXTURE_2D,E,m,t.width,t.height);else{let i=t.width,a=t.height;for(let t=0;t<E;t++)n.texImage2D(e.TEXTURE_2D,t,m,i,a,0,r,p,null),i>>=1,a>>=1}}}else if(o.isHTMLTexture){if(`texElementImage2D`in e){let n=e.canvas;if(n.hasAttribute(`layoutsubtree`)||n.setAttribute(`layoutsubtree`,`true`),t.parentNode!==n){n.appendChild(t),f.add(o),n.onpaint=e=>{let t=e.changedElements;for(let e of f)t.includes(e.image)&&(e.needsUpdate=!0)},n.requestPaint();return}if(e.texElementImage2D.length===3)e.texElementImage2D(e.TEXTURE_2D,e.RGBA8,t);else{let n=e.RGBA,r=e.RGBA,i=e.UNSIGNED_BYTE;e.texElementImage2D(e.TEXTURE_2D,0,n,r,i,t)}e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE)}}else if(g.length>0){if(_&&v){let t=ot(g[0]);n.texStorage2D(e.TEXTURE_2D,E,m,t.width,t.height)}for(let t=0,i=g.length;t<i;t++)h=g[t],_?S&&n.texSubImage2D(e.TEXTURE_2D,t,0,0,r,p,h):n.texImage2D(e.TEXTURE_2D,t,m,r,p,h);o.generateMipmaps=!1}else if(_){if(v){let r=ot(t);n.texStorage2D(e.TEXTURE_2D,E,m,r.width,r.height)}S&&n.texSubImage2D(e.TEXTURE_2D,0,0,0,r,p,t)}else n.texImage2D(e.TEXTURE_2D,0,m,r,p,t);b(o)&&o.mipmapsAutoUpdate===!0&&x(c),d.__version=u.version,o.onUpdate&&o.onUpdate(o)}t.__version=o.version}function me(t,o,s){if(o.image.length!==6)return;let c=fe(t,o),l=o.source;n.bindTexture(e.TEXTURE_CUBE_MAP,t.__webglTexture,e.TEXTURE0+s);let u=r.get(l);if(l.version!==u.__version||c===!0){n.activeTexture(e.TEXTURE0+s);let t=at.getPrimaries(at.workingColorSpace),r=o.colorSpace===``?null:at.getPrimaries(o.colorSpace),d=o.colorSpace===``||t===r?e.NONE:e.BROWSER_DEFAULT_WEBGL;n.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,o.flipY),n.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,o.premultiplyAlpha),n.pixelStorei(e.UNPACK_ALIGNMENT,o.unpackAlignment),n.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,d);let f=o.isCompressedTexture||o.image[0].isCompressedTexture,p=o.image[0]&&o.image[0].isDataTexture,m=[];for(let e=0;e<6;e++)!f&&!p?m[e]=y(o.image[e],!0,i.maxCubemapSize):m[e]=p?o.image[e].image:o.image[e],m[e]=it(o,m[e]);let h=m[0],g=a.convert(o.format,o.colorSpace),_=a.convert(o.type),v=C(o.internalFormat,g,_,o.normalized,o.colorSpace),S=o.isVideoTexture!==!0,E=u.__version===void 0||c===!0,D=l.dataReady,O=T(o,h),k;if(ue(e.TEXTURE_CUBE_MAP,o),o.isDepthTexture){if(v=w(o.format===re,o.type),E){if(S)n.texStorage2D(e.TEXTURE_CUBE_MAP,1,v,h.width,h.height);else for(let t=0;t<6;t++)n.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,0,v,h.width,h.height,0,g,_,null)}}else if(f){S&&E&&n.texStorage2D(e.TEXTURE_CUBE_MAP,O,v,h.width,h.height);for(let t=0;t<6;t++){k=m[t].mipmaps;for(let r=0;r<k.length;r++){let i=k[r];o.format===1023?S?D&&n.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,r,0,0,i.width,i.height,g,_,i.data):n.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,r,v,i.width,i.height,0,g,_,i.data):g===null?de(`WebGLRenderer: Attempt to load unsupported compressed texture format in .setTextureCube()`):S?D&&n.compressedTexSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,r,0,0,i.width,i.height,g,i.data):n.compressedTexImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,r,v,i.width,i.height,0,i.data)}}}else{if(k=o.mipmaps,S&&E){k.length>0&&O++;let t=ot(m[0]);n.texStorage2D(e.TEXTURE_CUBE_MAP,O,v,t.width,t.height)}for(let t=0;t<6;t++)if(p){S?D&&n.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,0,0,0,m[t].width,m[t].height,g,_,m[t].data):n.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,0,v,m[t].width,m[t].height,0,g,_,m[t].data);for(let r=0;r<k.length;r++){let i=k[r].image[t].image;S?D&&n.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,r+1,0,0,i.width,i.height,g,_,i.data):n.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,r+1,v,i.width,i.height,0,g,_,i.data)}}else{S?D&&n.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,0,0,0,g,_,m[t]):n.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,0,v,g,_,m[t]);for(let r=0;r<k.length;r++){let i=k[r];S?D&&n.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,r+1,0,0,g,_,i.image[t]):n.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+t,r+1,v,g,_,i.image[t])}}}b(o)&&o.mipmapsAutoUpdate===!0&&x(e.TEXTURE_CUBE_MAP),u.__version=l.version,o.onUpdate&&o.onUpdate(o)}t.__version=o.version}function he(t,i,o,c,l,u){let d=a.convert(o.format,o.colorSpace),f=a.convert(o.type),p=C(o.internalFormat,d,f,o.normalized,o.colorSpace),m=r.get(i),h=r.get(o);if(h.__renderTarget=i,!m.__hasExternalTextures){let t=Math.max(1,i.width>>u),r=Math.max(1,i.height>>u);l===e.TEXTURE_3D||l===e.TEXTURE_2D_ARRAY?n.texImage3D(l,u,p,t,r,i.depth,0,d,f,null):n.texImage2D(l,u,p,t,r,0,d,f,null)}n.bindFramebuffer(e.FRAMEBUFFER,t),rt(i)?s.framebufferTexture2DMultisampleEXT(e.FRAMEBUFFER,c,l,h.__webglTexture,0,nt(i)):(l===e.TEXTURE_2D||l>=e.TEXTURE_CUBE_MAP_POSITIVE_X&&l<=e.TEXTURE_CUBE_MAP_NEGATIVE_Z)&&e.framebufferTexture2D(e.FRAMEBUFFER,c,l,h.__webglTexture,u),n.bindFramebuffer(e.FRAMEBUFFER,null)}function ge(t,n,r){if(e.bindRenderbuffer(e.RENDERBUFFER,t),n.depthBuffer){let i=n.depthTexture,a=i&&i.isDepthTexture?i.type:null,o=w(n.stencilBuffer,a),c=n.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT;rt(n)?s.renderbufferStorageMultisampleEXT(e.RENDERBUFFER,nt(n),o,n.width,n.height):r?e.renderbufferStorageMultisample(e.RENDERBUFFER,nt(n),o,n.width,n.height):e.renderbufferStorage(e.RENDERBUFFER,o,n.width,n.height),e.framebufferRenderbuffer(e.FRAMEBUFFER,c,e.RENDERBUFFER,t)}else{let t=n.textures;for(let i=0;i<t.length;i++){let o=t[i],c=a.convert(o.format,o.colorSpace),l=a.convert(o.type),u=C(o.internalFormat,c,l,o.normalized,o.colorSpace);rt(n)?s.renderbufferStorageMultisampleEXT(e.RENDERBUFFER,nt(n),u,n.width,n.height):r?e.renderbufferStorageMultisample(e.RENDERBUFFER,nt(n),u,n.width,n.height):e.renderbufferStorage(e.RENDERBUFFER,u,n.width,n.height)}}e.bindRenderbuffer(e.RENDERBUFFER,null)}function _e(t,i,a){let o=i.isWebGLCubeRenderTarget===!0;if(n.bindFramebuffer(e.FRAMEBUFFER,t),!(i.depthTexture&&i.depthTexture.isDepthTexture))throw Error(`THREE.WebGLTextures: renderTarget.depthTexture must be an instance of THREE.DepthTexture.`);let c=r.get(i.depthTexture);c.__renderTarget=i;let l=o?i.depthTexture.image[0]:i.depthTexture.image;c.__webglTexture&&l.width===i.width&&l.height===i.height||(l.width=i.width,l.height=i.height,i.depthTexture.needsUpdate=!0),o?oe(i.depthTexture,0):F(i.depthTexture,0);let u=c.__webglTexture,d=nt(i),f=o?e.TEXTURE_CUBE_MAP_POSITIVE_X+a:e.TEXTURE_2D,p=i.depthTexture.format===1027?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT;if(i.depthTexture.format===1026)rt(i)?s.framebufferTexture2DMultisampleEXT(e.FRAMEBUFFER,p,f,u,0,d):e.framebufferTexture2D(e.FRAMEBUFFER,p,f,u,0);else if(i.depthTexture.format===1027)rt(i)?s.framebufferTexture2DMultisampleEXT(e.FRAMEBUFFER,p,f,u,0,d):e.framebufferTexture2D(e.FRAMEBUFFER,p,f,u,0);else throw Error(`THREE.WebGLTextures: Unknown depthTexture format.`)}function et(t){let i=r.get(t),a=t.isWebGLCubeRenderTarget===!0;if(i.__boundDepthTexture!==t.depthTexture){let e=t.depthTexture;if(i.__depthDisposeCallback&&i.__depthDisposeCallback(),e){let t=()=>{delete i.__boundDepthTexture,delete i.__depthDisposeCallback,e.removeEventListener(`dispose`,t)};e.addEventListener(`dispose`,t),i.__depthDisposeCallback=t}i.__boundDepthTexture=e}if(t.depthTexture&&!i.__autoAllocateDepthBuffer){if(a)for(let e=0;e<6;e++)_e(i.__webglFramebuffer[e],t,e);else t.texture.mipmaps.length>0?_e(i.__webglFramebuffer[0],t,0):_e(i.__webglFramebuffer,t,0)}else if(a){i.__webglDepthbuffer=[];for(let r=0;r<6;r++)if(n.bindFramebuffer(e.FRAMEBUFFER,i.__webglFramebuffer[r]),i.__webglDepthbuffer[r]===void 0)i.__webglDepthbuffer[r]=e.createRenderbuffer(),ge(i.__webglDepthbuffer[r],t,!1);else{let n=t.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT,a=i.__webglDepthbuffer[r];e.bindRenderbuffer(e.RENDERBUFFER,a),e.framebufferRenderbuffer(e.FRAMEBUFFER,n,e.RENDERBUFFER,a)}}else if(t.texture.mipmaps.length>0?n.bindFramebuffer(e.FRAMEBUFFER,i.__webglFramebuffer[0]):n.bindFramebuffer(e.FRAMEBUFFER,i.__webglFramebuffer),i.__webglDepthbuffer===void 0)i.__webglDepthbuffer=e.createRenderbuffer(),ge(i.__webglDepthbuffer,t,!1);else{let n=t.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT,r=i.__webglDepthbuffer;e.bindRenderbuffer(e.RENDERBUFFER,r),e.framebufferRenderbuffer(e.FRAMEBUFFER,n,e.RENDERBUFFER,r)}n.bindFramebuffer(e.FRAMEBUFFER,null)}let tt=[];function nt(e){return Math.min(i.maxSamples,e.samples)}function rt(e){let n=r.get(e);return e.samples>0&&t.has(`WEBGL_multisampled_render_to_texture`)===!0&&n.__useRenderToTexture!==!1}function it(e,t){let n=e.colorSpace,r=e.format,i=e.type;return e.isCompressedTexture===!0||e.isVideoTexture===!0||n!==`srgb-linear`&&n!==``&&(at.getTransfer(n)===`srgb`?(r!==1023||i!==1009)&&de(`WebGLTextures: sRGB encoded textures have to use RGBAFormat and UnsignedByteType.`):on(`WebGLTextures: Unsupported texture color space:`,n)),t}function ot(e){return typeof HTMLImageElement<`u`&&e instanceof HTMLImageElement?(u.width=e.naturalWidth||e.width,u.height=e.naturalHeight||e.height):typeof VideoFrame<`u`&&e instanceof VideoFrame?(u.width=e.displayWidth,u.height=e.displayHeight):(u.width=e.width,u.height=e.height),u}this.allocateTextureUnit=function(){let e=ie;return e>=i.maxTextures&&de(`WebGLTextures: Trying to use `+(e+1)+` texture units while this GPU supports only `+i.maxTextures),ie+=1,e},this.resetTextureUnits=function(){ie=0},this.getTextureUnits=function(){return ie},this.setTextureUnits=function(e){ie=e},this.setTexture2D=F,this.setTexture2DArray=function(t,i){let a=r.get(t);t.isRenderTargetTexture===!1&&t.version>0&&a.__version!==t.version?R(a,t,i):(t.isExternalTexture&&(a.__webglTexture=t.sourceTexture?t.sourceTexture:null),n.bindTexture(e.TEXTURE_2D_ARRAY,a.__webglTexture,e.TEXTURE0+i))},this.setTexture3D=function(t,i){let a=r.get(t);t.isRenderTargetTexture===!1&&t.version>0&&a.__version!==t.version?R(a,t,i):n.bindTexture(e.TEXTURE_3D,a.__webglTexture,e.TEXTURE0+i)},this.setTextureCube=oe,this.rebindTextures=function(t,n,i){let a=r.get(t);n!==void 0&&he(a.__webglFramebuffer,t,t.texture,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,0),i!==void 0&&et(t)},this.setupRenderTarget=function(t){let i=t.texture,s=r.get(t),c=r.get(i);t.addEventListener(`dispose`,k),E(t);let l=t.textures,u=t.isWebGLCubeRenderTarget===!0,d=l.length>1;if(d||(c.__webglTexture===void 0&&(c.__webglTexture=e.createTexture()),c.__version=i.version,o.memory.textures++),u){s.__webglFramebuffer=[];for(let t=0;t<6;t++)if(i.mipmaps.length>0){s.__webglFramebuffer[t]=[];for(let n=0;n<i.mipmaps.length;n++)s.__webglFramebuffer[t][n]=e.createFramebuffer()}else s.__webglFramebuffer[t]=e.createFramebuffer()}else{if(i.mipmaps.length>0){s.__webglFramebuffer=[];for(let t=0;t<i.mipmaps.length;t++)s.__webglFramebuffer[t]=e.createFramebuffer()}else s.__webglFramebuffer=e.createFramebuffer();if(d)for(let t=0,n=l.length;t<n;t++){let n=r.get(l[t]);n.__webglTexture===void 0&&(n.__webglTexture=e.createTexture(),o.memory.textures++)}if(t.samples>0&&rt(t)===!1){s.__webglMultisampledFramebuffer=e.createFramebuffer(),s.__webglColorRenderbuffer=[],n.bindFramebuffer(e.FRAMEBUFFER,s.__webglMultisampledFramebuffer);for(let n=0;n<l.length;n++){let r=l[n];s.__webglColorRenderbuffer[n]=e.createRenderbuffer(),e.bindRenderbuffer(e.RENDERBUFFER,s.__webglColorRenderbuffer[n]);let i=a.convert(r.format,r.colorSpace),o=a.convert(r.type),c=C(r.internalFormat,i,o,r.normalized,r.colorSpace,t.isXRRenderTarget===!0),u=nt(t);e.renderbufferStorageMultisample(e.RENDERBUFFER,u,c,t.width,t.height),e.framebufferRenderbuffer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0+n,e.RENDERBUFFER,s.__webglColorRenderbuffer[n])}e.bindRenderbuffer(e.RENDERBUFFER,null),t.depthBuffer&&(s.__webglDepthRenderbuffer=e.createRenderbuffer(),ge(s.__webglDepthRenderbuffer,t,!0)),n.bindFramebuffer(e.FRAMEBUFFER,null)}}if(u){n.bindTexture(e.TEXTURE_CUBE_MAP,c.__webglTexture),ue(e.TEXTURE_CUBE_MAP,i);for(let n=0;n<6;n++)if(i.mipmaps.length>0)for(let r=0;r<i.mipmaps.length;r++)he(s.__webglFramebuffer[n][r],t,i,e.COLOR_ATTACHMENT0,e.TEXTURE_CUBE_MAP_POSITIVE_X+n,r);else he(s.__webglFramebuffer[n],t,i,e.COLOR_ATTACHMENT0,e.TEXTURE_CUBE_MAP_POSITIVE_X+n,0);b(i)?x(e.TEXTURE_CUBE_MAP):i.mipmaps.length>0&&e.texParameteri(e.TEXTURE_CUBE_MAP,e.TEXTURE_MAX_LEVEL,i.mipmaps.length-1),n.unbindTexture()}else if(d){for(let i=0,a=l.length;i<a;i++){let a=l[i],o=r.get(a),c=e.TEXTURE_2D;(t.isWebGL3DRenderTarget||t.isWebGLArrayRenderTarget)&&(c=t.isWebGL3DRenderTarget?e.TEXTURE_3D:e.TEXTURE_2D_ARRAY),n.bindTexture(c,o.__webglTexture),ue(c,a),he(s.__webglFramebuffer,t,a,e.COLOR_ATTACHMENT0+i,c,0),b(a)&&x(c)}n.unbindTexture()}else{let r=e.TEXTURE_2D;if((t.isWebGL3DRenderTarget||t.isWebGLArrayRenderTarget)&&(r=t.isWebGL3DRenderTarget?e.TEXTURE_3D:e.TEXTURE_2D_ARRAY),n.bindTexture(r,c.__webglTexture),ue(r,i),i.mipmaps.length>0)for(let n=0;n<i.mipmaps.length;n++)he(s.__webglFramebuffer[n],t,i,e.COLOR_ATTACHMENT0,r,n);else he(s.__webglFramebuffer,t,i,e.COLOR_ATTACHMENT0,r,0);b(i)?x(r):i.mipmaps.length>0&&e.texParameteri(r,e.TEXTURE_MAX_LEVEL,i.mipmaps.length-1),n.unbindTexture()}t.depthBuffer&&et(t)},this.updateRenderTargetMipmap=function(e){let t=e.textures;for(let i=0,a=t.length;i<a;i++){let a=t[i];if(b(a)&&a.mipmapsAutoUpdate===!0){let t=S(e),i=r.get(a).__webglTexture;n.bindTexture(t,i),x(t),n.unbindTexture()}}},this.updateMultisampleRenderTarget=function(t){if(t.samples>0){if(rt(t)===!1){let i=t.textures,a=t.width,o=t.height,s=e.COLOR_BUFFER_BIT,l=t.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT,u=r.get(t),d=i.length>1;if(d)for(let t=0;t<i.length;t++)n.bindFramebuffer(e.FRAMEBUFFER,u.__webglMultisampledFramebuffer),e.framebufferRenderbuffer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0+t,e.RENDERBUFFER,null),n.bindFramebuffer(e.FRAMEBUFFER,u.__webglFramebuffer),e.framebufferTexture2D(e.DRAW_FRAMEBUFFER,e.COLOR_ATTACHMENT0+t,e.TEXTURE_2D,null,0);n.bindFramebuffer(e.READ_FRAMEBUFFER,u.__webglMultisampledFramebuffer),t.texture.mipmaps.length>0?n.bindFramebuffer(e.DRAW_FRAMEBUFFER,u.__webglFramebuffer[0]):n.bindFramebuffer(e.DRAW_FRAMEBUFFER,u.__webglFramebuffer);for(let n=0;n<i.length;n++){if(t.resolveDepthBuffer&&(t.depthBuffer&&(s|=e.DEPTH_BUFFER_BIT),t.stencilBuffer&&t.resolveStencilBuffer&&(s|=e.STENCIL_BUFFER_BIT)),d){e.framebufferRenderbuffer(e.READ_FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.RENDERBUFFER,u.__webglColorRenderbuffer[n]);let t=r.get(i[n]).__webglTexture;e.framebufferTexture2D(e.DRAW_FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,t,0)}e.blitFramebuffer(0,0,a,o,0,0,a,o,s,e.NEAREST),c===!0&&(tt.length=0,tt.push(e.COLOR_ATTACHMENT0+n),t.depthBuffer&&t.storeMultisampledDepthBuffer===!1&&tt.push(l),e.invalidateFramebuffer(e.READ_FRAMEBUFFER,tt))}if(n.bindFramebuffer(e.READ_FRAMEBUFFER,null),n.bindFramebuffer(e.DRAW_FRAMEBUFFER,null),d)for(let t=0;t<i.length;t++){n.bindFramebuffer(e.FRAMEBUFFER,u.__webglMultisampledFramebuffer),e.framebufferRenderbuffer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0+t,e.RENDERBUFFER,u.__webglColorRenderbuffer[t]);let a=r.get(i[t]).__webglTexture;n.bindFramebuffer(e.FRAMEBUFFER,u.__webglFramebuffer),e.framebufferTexture2D(e.DRAW_FRAMEBUFFER,e.COLOR_ATTACHMENT0+t,e.TEXTURE_2D,a,0)}n.bindFramebuffer(e.DRAW_FRAMEBUFFER,u.__webglMultisampledFramebuffer)}else if(t.depthBuffer&&t.storeMultisampledDepthBuffer===!1&&c){let n=t.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT;e.invalidateFramebuffer(e.DRAW_FRAMEBUFFER,[n])}}},this.setupDepthRenderbuffer=et,this.setupFrameBufferTexture=he,this.useMultisampledRTT=rt,this.dispose=function(){for(let e of h){let t=e.deref();t!==void 0&&(t.isRenderTarget===!0?j(t):A(t))}h.clear(),f.clear()}}function lf(e,t){return{convert:function(n,r=``){let i,a=at.getTransfer(r);if(n===1009)return e.UNSIGNED_BYTE;if(n===1017)return e.UNSIGNED_SHORT_4_4_4_4;if(n===1018)return e.UNSIGNED_SHORT_5_5_5_1;if(n===35902)return e.UNSIGNED_INT_5_9_9_9_REV;if(n===35899)return e.UNSIGNED_INT_10F_11F_11F_REV;if(n===1010)return e.BYTE;if(n===1011)return e.SHORT;if(n===1012)return e.UNSIGNED_SHORT;if(n===1013)return e.INT;if(n===1014)return e.UNSIGNED_INT;if(n===1015)return e.FLOAT;if(n===1016)return e.HALF_FLOAT;if(n===1021)return e.ALPHA;if(n===1022)return e.RGB;if(n===1023)return e.RGBA;if(n===1026)return e.DEPTH_COMPONENT;if(n===1027)return e.DEPTH_STENCIL;if(n===1028)return e.RED;if(n===1029)return e.RED_INTEGER;if(n===1030)return e.RG;if(n===1031)return e.RG_INTEGER;if(n===1033)return e.RGBA_INTEGER;if(n===33776||n===33777||n===33778||n===33779){if(a===`srgb`){if((i=t.get(`WEBGL_compressed_texture_s3tc_srgb`))!==null){if(n===33776)return i.COMPRESSED_SRGB_S3TC_DXT1_EXT;if(n===33777)return i.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT;if(n===33778)return i.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;if(n===33779)return i.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT}else return null}else if((i=t.get(`WEBGL_compressed_texture_s3tc`))!==null){if(n===33776)return i.COMPRESSED_RGB_S3TC_DXT1_EXT;if(n===33777)return i.COMPRESSED_RGBA_S3TC_DXT1_EXT;if(n===33778)return i.COMPRESSED_RGBA_S3TC_DXT3_EXT;if(n===33779)return i.COMPRESSED_RGBA_S3TC_DXT5_EXT}else return null}if(n===35840||n===35841||n===35842||n===35843){if((i=t.get(`WEBGL_compressed_texture_pvrtc`))!==null){if(n===35840)return i.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;if(n===35841)return i.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;if(n===35842)return i.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;if(n===35843)return i.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG}else return null}if(n===36196||n===37492||n===37496||n===37488||n===37489||n===37490||n===37491){if((i=t.get(`WEBGL_compressed_texture_etc`))!==null){if(n===36196||n===37492)return a===`srgb`?i.COMPRESSED_SRGB8_ETC2:i.COMPRESSED_RGB8_ETC2;if(n===37496)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:i.COMPRESSED_RGBA8_ETC2_EAC;if(n===37488)return i.COMPRESSED_R11_EAC;if(n===37489)return i.COMPRESSED_SIGNED_R11_EAC;if(n===37490)return i.COMPRESSED_RG11_EAC;if(n===37491)return i.COMPRESSED_SIGNED_RG11_EAC}else return null}if(n===37808||n===37809||n===37810||n===37811||n===37812||n===37813||n===37814||n===37815||n===37816||n===37817||n===37818||n===37819||n===37820||n===37821){if((i=t.get(`WEBGL_compressed_texture_astc`))!==null){if(n===37808)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR:i.COMPRESSED_RGBA_ASTC_4x4_KHR;if(n===37809)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR:i.COMPRESSED_RGBA_ASTC_5x4_KHR;if(n===37810)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR:i.COMPRESSED_RGBA_ASTC_5x5_KHR;if(n===37811)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR:i.COMPRESSED_RGBA_ASTC_6x5_KHR;if(n===37812)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR:i.COMPRESSED_RGBA_ASTC_6x6_KHR;if(n===37813)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR:i.COMPRESSED_RGBA_ASTC_8x5_KHR;if(n===37814)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR:i.COMPRESSED_RGBA_ASTC_8x6_KHR;if(n===37815)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR:i.COMPRESSED_RGBA_ASTC_8x8_KHR;if(n===37816)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_10x5_KHR:i.COMPRESSED_RGBA_ASTC_10x5_KHR;if(n===37817)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_10x6_KHR:i.COMPRESSED_RGBA_ASTC_10x6_KHR;if(n===37818)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_10x8_KHR:i.COMPRESSED_RGBA_ASTC_10x8_KHR;if(n===37819)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_10x10_KHR:i.COMPRESSED_RGBA_ASTC_10x10_KHR;if(n===37820)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_12x10_KHR:i.COMPRESSED_RGBA_ASTC_12x10_KHR;if(n===37821)return a===`srgb`?i.COMPRESSED_SRGB8_ALPHA8_ASTC_12x12_KHR:i.COMPRESSED_RGBA_ASTC_12x12_KHR}else return null}if(n===36492||n===36494||n===36495){if((i=t.get(`EXT_texture_compression_bptc`))!==null){if(n===36492)return a===`srgb`?i.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:i.COMPRESSED_RGBA_BPTC_UNORM_EXT;if(n===36494)return i.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;if(n===36495)return i.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT}else return null}if(n===36283||n===36284||n===36285||n===36286){if((i=t.get(`EXT_texture_compression_rgtc`))!==null){if(n===36283)return i.COMPRESSED_RED_RGTC1_EXT;if(n===36284)return i.COMPRESSED_SIGNED_RED_RGTC1_EXT;if(n===36285)return i.COMPRESSED_RED_GREEN_RGTC2_EXT;if(n===36286)return i.COMPRESSED_SIGNED_RED_GREEN_RGTC2_EXT}else return null}return n===1020?e.UNSIGNED_INT_24_8:e[n]===void 0?null:e[n]}}}var uf=`
void main() {

	gl_Position = vec4( position, 1.0 );

}`,df=`
uniform sampler2DArray depthColor;
uniform float depthWidth;
uniform float depthHeight;

void main() {

	vec2 coord = vec2( gl_FragCoord.x / depthWidth, gl_FragCoord.y / depthHeight );

	if ( coord.x >= 1.0 ) {

		gl_FragDepth = texture( depthColor, vec3( coord.x - 1.0, coord.y, 1 ) ).r;

	} else {

		gl_FragDepth = texture( depthColor, vec3( coord.x, coord.y, 0 ) ).r;

	}

}`,ff=class{constructor(){this.texture=null,this.mesh=null,this.depthNear=0,this.depthFar=0}init(e,t){if(this.texture===null){let n=new b(e.texture);(e.depthNear!==t.depthNear||e.depthFar!==t.depthFar)&&(this.depthNear=e.depthNear,this.depthFar=e.depthFar),this.texture=n}}getMesh(e){if(this.texture!==null&&this.mesh===null){let t=e.cameras[0].viewport,n=new O({vertexShader:uf,fragmentShader:df,uniforms:{depthColor:{value:this.texture},depthWidth:{value:t.z},depthHeight:{value:t.w}}});this.mesh=new ar(new E(20,20),n)}return this.mesh}reset(){this.texture=null,this.mesh=null}getDepthTexture(){return this.texture}},pf=class extends F{constructor(e,t){super();let n=this,r=null,i=1,a=null,o=`local-floor`,s=1,c=null,l=null,u=null,f=null,m=null,_=null,y=typeof XRWebGLBinding<`u`,x=new ff,S={},C=t.getContextAttributes(),w=null,T=null,E=[],D=[],O=new sr,k=null,A=null,j=new d;j.viewport=new p;let ee=new d;ee.viewport=new p;let M=[j,ee],N=new rn,P=null,te=null;this.cameraAutoUpdate=!0,this.enabled=!1,this.isPresenting=!1,this.getController=function(e){let t=E[e];return t===void 0&&(t=new g,E[e]=t),t.getTargetRaySpace()},this.getControllerGrip=function(e){let t=E[e];return t===void 0&&(t=new g,E[e]=t),t.getGripSpace()},this.getHand=function(e){let t=E[e];return t===void 0&&(t=new g,E[e]=t),t.getHandSpace()};function ne(e){let t=D.indexOf(e.inputSource);if(t===-1)return;let n=E[t];n!==void 0&&(n.update(e.inputSource,e.frame,c||a),n.dispatchEvent({type:e.type,data:e.inputSource}))}function ie(){r.removeEventListener(`select`,ne),r.removeEventListener(`selectstart`,ne),r.removeEventListener(`selectend`,ne),r.removeEventListener(`squeeze`,ne),r.removeEventListener(`squeezestart`,ne),r.removeEventListener(`squeezeend`,ne),r.removeEventListener(`end`,ie),r.removeEventListener(`inputsourceschange`,ae);for(let e=0;e<E.length;e++){let t=D[e];t!==null&&(D[e]=null,E[e].disconnect(t))}P=null,te=null,x.reset();for(let e in S)delete S[e];if(e.setRenderTarget(w),m=null,f=null,u=null,r=null,T=null,ce.stop(),n.isPresenting=!1,e.setPixelRatio(k),e.setSize(O.width,O.height,!1),A!==null){let e=A.camera;e.fov=A.fov,e.zoom=A.zoom,e.updateProjectionMatrix(),A=null}n.dispatchEvent({type:`sessionend`})}this.setFramebufferScaleFactor=function(e){i=e,n.isPresenting===!0&&de(`WebXRManager: Cannot change framebuffer scale while presenting.`)},this.setReferenceSpaceType=function(e){o=e,n.isPresenting===!0&&de(`WebXRManager: Cannot change reference space type while presenting.`)},this.getReferenceSpace=function(){return c||a},this.setReferenceSpace=function(e){c=e},this.getBaseLayer=function(){return f===null?m:f},this.getBinding=function(){return u===null&&y&&(u=new XRWebGLBinding(r,t)),u},this.getFrame=function(){return _},this.getSession=function(){return r},this.setSession=async function(l){if((r=l)!==null){if(w=e.getRenderTarget(),r.addEventListener(`select`,ne),r.addEventListener(`selectstart`,ne),r.addEventListener(`selectend`,ne),r.addEventListener(`squeeze`,ne),r.addEventListener(`squeezestart`,ne),r.addEventListener(`squeezeend`,ne),r.addEventListener(`end`,ie),r.addEventListener(`inputsourceschange`,ae),C.xrCompatible!==!0&&await t.makeXRCompatible(),k=e.getPixelRatio(),e.getSize(O),y&&`createProjectionLayer`in XRWebGLBinding.prototype){let n=null,a=null,o=null;C.depth&&(o=C.stencil?t.DEPTH24_STENCIL8:t.DEPTH_COMPONENT24,n=C.stencil?re:h,a=C.stencil?tn:ot);let s={colorFormat:t.RGBA8,depthFormat:o,scaleFactor:i};u=this.getBinding(),f=u.createProjectionLayer(s),r.updateRenderState({layers:[f]}),e.setPixelRatio(1),e.setSize(f.textureWidth,f.textureHeight,!1),T=new v(f.textureWidth,f.textureHeight,{format:un,type:pn,depthTexture:new sn(f.textureWidth,f.textureHeight,a,void 0,void 0,void 0,void 0,void 0,void 0,n),stencilBuffer:C.stencil,colorSpace:e.outputColorSpace,samples:C.antialias?4:0,resolveDepthBuffer:f.ignoreDepthValues===!1,resolveStencilBuffer:f.ignoreDepthValues===!1,storeMultisampledDepthBuffer:f.ignoreDepthValues===!1,storeMultisampledStencilBuffer:f.ignoreDepthValues===!1})}else{let n={antialias:C.antialias,alpha:!0,depth:C.depth,stencil:C.stencil,framebufferScaleFactor:i};m=new XRWebGLLayer(r,t,n),r.updateRenderState({baseLayer:m}),e.setPixelRatio(1),e.setSize(m.framebufferWidth,m.framebufferHeight,!1),T=new v(m.framebufferWidth,m.framebufferHeight,{format:un,type:pn,colorSpace:e.outputColorSpace,stencilBuffer:C.stencil,resolveDepthBuffer:m.ignoreDepthValues===!1,resolveStencilBuffer:m.ignoreDepthValues===!1,storeMultisampledDepthBuffer:m.ignoreDepthValues===!1,storeMultisampledStencilBuffer:m.ignoreDepthValues===!1})}T.isXRRenderTarget=!0,this.setFoveation(s),c=null,a=await r.requestReferenceSpace(o),ce.setContext(r),ce.start(),n.isPresenting=!0,n.dispatchEvent({type:`sessionstart`})}},this.getEnvironmentBlendMode=function(){if(r!==null)return r.environmentBlendMode},this.getDepthTexture=function(){return x.getDepthTexture()};function ae(e){for(let t=0;t<e.removed.length;t++){let n=e.removed[t],r=D.indexOf(n);r>=0&&(D[r]=null,E[r].disconnect(n))}for(let t=0;t<e.added.length;t++){let n=e.added[t],r=D.indexOf(n);if(r===-1){for(let e=0;e<E.length;e++)if(e>=D.length){D.push(n),r=e;break}else if(D[e]===null){D[e]=n,r=e;break}if(r===-1)break}let i=E[r];i&&i.connect(n)}}function F(e,t){t===null?e.matrixWorld.copy(e.matrix):e.matrixWorld.multiplyMatrices(t.matrixWorld,e.matrix),e.matrixWorldInverse.copy(e.matrixWorld).invert()}this.updateCamera=function(e){if(r===null)return;let t=e.near,n=e.far;x.texture!==null&&(x.depthNear>0&&(t=x.depthNear),x.depthFar>0&&(n=x.depthFar)),N.near=ee.near=j.near=t,N.far=ee.far=j.far=n,(P!==N.near||te!==N.far)&&(r.updateRenderState({depthNear:N.near,depthFar:N.far}),P=N.near,te=N.far),N.layers.mask=e.layers.mask|6,j.layers.mask=N.layers.mask&-5,ee.layers.mask=N.layers.mask&-3;let i=e.parent,a=N.cameras;F(N,i);for(let e=0;e<a.length;e++)F(a[e],i);N.projectionMatrix.copy(j.projectionMatrix),N.projectionMatrixInverse.copy(j.projectionMatrixInverse),A===null&&e.isPerspectiveCamera&&(A={camera:e,fov:e.fov,zoom:e.zoom}),oe(e,N,i)};function oe(e,t,n){n===null?e.matrix.copy(t.matrixWorld):(e.matrix.copy(n.matrixWorld),e.matrix.invert(),e.matrix.multiply(t.matrixWorld)),e.matrix.decompose(e.position,e.quaternion,e.scale),e.updateMatrixWorld(!0),e.projectionMatrix.copy(t.projectionMatrix),e.projectionMatrixInverse.copy(t.projectionMatrixInverse),e.isPerspectiveCamera&&(e.fov=it*2*Math.atan(1/e.projectionMatrix.elements[5]),e.zoom=1)}this.getCamera=function(){return N},this.getFoveation=function(){if(f!==null||m!==null)return s},this.setFoveation=function(e){s=e,f!==null&&(f.fixedFoveation=e),m!==null&&m.fixedFoveation!==void 0&&(m.fixedFoveation=e)},this.hasDepthSensing=function(){return x.texture!==null},this.getDepthSensingMesh=function(){return x.getMesh(N)},this.getCameraTexture=function(e){return S[e]};let se=null,ce=new ei;ce.setAnimationLoop(function(t,i){if(l=i.getViewerPose(c||a),_=i,l!==null){let t=l.views;m!==null&&(e.setRenderTargetFramebuffer(T,m.framebuffer),e.setRenderTarget(T));let i=!1;t.length!==N.cameras.length&&(N.cameras.length=0,i=!0);for(let n=0;n<t.length;n++){let r=t[n],a=null;if(m!==null)a=m.getViewport(r);else{let t=u.getViewSubImage(f,r);a=t.viewport,n===0&&(e.setRenderTargetTextures(T,t.colorTexture,t.depthStencilTexture),e.setRenderTarget(T))}let o=M[n];o===void 0&&(o=new d,o.layers.enable(n),o.viewport=new p,M[n]=o),o.matrix.fromArray(r.transform.matrix),o.matrix.decompose(o.position,o.quaternion,o.scale),o.projectionMatrix.fromArray(r.projectionMatrix),o.projectionMatrixInverse.copy(o.projectionMatrix).invert(),o.viewport.set(a.x,a.y,a.width,a.height),n===0&&(N.matrix.copy(o.matrix),N.matrix.decompose(N.position,N.quaternion,N.scale)),i===!0&&N.cameras.push(o)}let a=r.enabledFeatures;if(a&&a.includes(`depth-sensing`)&&r.depthUsage==`gpu-optimized`&&y){u=n.getBinding();let e=u.getDepthInformation(t[0]);e&&e.isValid&&e.texture&&x.init(e,r.renderState)}if(a&&a.includes(`camera-access`)&&y){e.state.unbindTexture(),u=n.getBinding();for(let e=0;e<t.length;e++){let n=t[e].camera;if(n){let e=S[n];e||(e=new b,S[n]=e);let t=u.getCameraImage(n);e.sourceTexture=t}}}}for(let e=0;e<E.length;e++){let t=D[e],n=E[e];t!==null&&n!==void 0&&n.update(t,i,c||a)}se&&se(t,i),i.detectedPlanes&&n.dispatchEvent({type:`planesdetected`,data:i}),_=null}),this.setAnimationLoop=function(e){se=e},this.dispose=function(){}}},mf=new m,hf=new R;hf.set(-1,0,0,0,1,0,0,0,1);function gf(e,t){function n(e,t){e.matrixAutoUpdate===!0&&e.updateMatrix(),t.value.copy(e.matrix)}function r(e,r){e.opacity.value=r.opacity,r.color&&e.diffuse.value.copy(r.color),r.emissive&&e.emissive.value.copy(r.emissive).multiplyScalar(r.emissiveIntensity),r.map&&(e.map.value=r.map,n(r.map,e.mapTransform)),r.alphaMap&&(e.alphaMap.value=r.alphaMap,n(r.alphaMap,e.alphaMapTransform)),r.bumpMap&&(e.bumpMap.value=r.bumpMap,n(r.bumpMap,e.bumpMapTransform),e.bumpScale.value=r.bumpScale,r.side===1&&(e.bumpScale.value*=-1)),r.normalMap&&(e.normalMap.value=r.normalMap,n(r.normalMap,e.normalMapTransform),e.normalScale.value.copy(r.normalScale),r.side===1&&e.normalScale.value.negate()),r.displacementMap&&(e.displacementMap.value=r.displacementMap,n(r.displacementMap,e.displacementMapTransform),e.displacementScale.value=r.displacementScale,e.displacementBias.value=r.displacementBias),r.emissiveMap&&(e.emissiveMap.value=r.emissiveMap,n(r.emissiveMap,e.emissiveMapTransform)),r.specularMap&&(e.specularMap.value=r.specularMap,n(r.specularMap,e.specularMapTransform)),r.alphaTest>0&&(e.alphaTest.value=r.alphaTest);let i=t.get(r),a=i.envMap,o=i.envMapRotation;a&&(e.envMap.value=a,e.envMapRotation.value.setFromMatrix4(mf.makeRotationFromEuler(o)).transpose(),a.isCubeTexture&&a.isRenderTargetTexture===!1&&e.envMapRotation.value.premultiply(hf),e.reflectivity.value=r.reflectivity,e.ior.value=r.ior,e.refractionRatio.value=r.refractionRatio),r.lightMap&&(e.lightMap.value=r.lightMap,e.lightMapIntensity.value=r.lightMapIntensity,n(r.lightMap,e.lightMapTransform)),r.aoMap&&(e.aoMap.value=r.aoMap,e.aoMapIntensity.value=r.aoMapIntensity,n(r.aoMap,e.aoMapTransform))}function i(e,t,r,i){e.diffuse.value.copy(t.color),e.opacity.value=t.opacity,e.size.value=t.size*r,e.scale.value=i*.5,t.map&&(e.map.value=t.map,n(t.map,e.uvTransform)),t.alphaMap&&(e.alphaMap.value=t.alphaMap,n(t.alphaMap,e.alphaMapTransform)),t.alphaTest>0&&(e.alphaTest.value=t.alphaTest)}function a(e,t){e.diffuse.value.copy(t.color),e.opacity.value=t.opacity,e.rotation.value=t.rotation,t.map&&(e.map.value=t.map,n(t.map,e.mapTransform)),t.alphaMap&&(e.alphaMap.value=t.alphaMap,n(t.alphaMap,e.alphaMapTransform)),t.alphaTest>0&&(e.alphaTest.value=t.alphaTest)}function o(e,t){e.metalness.value=t.metalness,t.metalnessMap&&(e.metalnessMap.value=t.metalnessMap,n(t.metalnessMap,e.metalnessMapTransform)),e.roughness.value=t.roughness,t.roughnessMap&&(e.roughnessMap.value=t.roughnessMap,n(t.roughnessMap,e.roughnessMapTransform)),t.envMap&&(e.envMapIntensity.value=t.envMapIntensity)}function s(e,t,r){e.ior.value=t.ior,t.diffuseRoughness>0&&(e.diffuseRoughness.value=t.diffuseRoughness,t.diffuseRoughnessMap&&(e.diffuseRoughnessMap.value=t.diffuseRoughnessMap,n(t.diffuseRoughnessMap,e.diffuseRoughnessMapTransform))),t.sheen>0&&(e.sheenColor.value.copy(t.sheenColor).multiplyScalar(t.sheen),e.sheenRoughness.value=t.sheenRoughness,t.sheenColorMap&&(e.sheenColorMap.value=t.sheenColorMap,n(t.sheenColorMap,e.sheenColorMapTransform)),t.sheenRoughnessMap&&(e.sheenRoughnessMap.value=t.sheenRoughnessMap,n(t.sheenRoughnessMap,e.sheenRoughnessMapTransform))),t.clearcoat>0&&(e.clearcoat.value=t.clearcoat,e.clearcoatRoughness.value=t.clearcoatRoughness,t.clearcoatMap&&(e.clearcoatMap.value=t.clearcoatMap,n(t.clearcoatMap,e.clearcoatMapTransform)),t.clearcoatRoughnessMap&&(e.clearcoatRoughnessMap.value=t.clearcoatRoughnessMap,n(t.clearcoatRoughnessMap,e.clearcoatRoughnessMapTransform)),t.clearcoatNormalMap&&(e.clearcoatNormalMap.value=t.clearcoatNormalMap,n(t.clearcoatNormalMap,e.clearcoatNormalMapTransform),e.clearcoatNormalScale.value.copy(t.clearcoatNormalScale),t.side===1&&e.clearcoatNormalScale.value.negate())),t.dispersion>0&&(e.dispersion.value=t.dispersion),t.retroreflectivity>0&&(e.retroreflectivity.value=t.retroreflectivity),t.iridescence>0&&(e.iridescence.value=t.iridescence,e.iridescenceIOR.value=t.iridescenceIOR,e.iridescenceThicknessMinimum.value=t.iridescenceThicknessMinimum,e.iridescenceThicknessMaximum.value=t.iridescenceThicknessMaximum,t.iridescenceMap&&(e.iridescenceMap.value=t.iridescenceMap,n(t.iridescenceMap,e.iridescenceMapTransform)),t.iridescenceThicknessMap&&(e.iridescenceThicknessMap.value=t.iridescenceThicknessMap,n(t.iridescenceThicknessMap,e.iridescenceThicknessMapTransform))),t.transmission>0&&(e.transmission.value=t.transmission,e.transmissionSamplerMap.value=r.texture,e.transmissionSamplerSize.value.set(r.width,r.height),t.transmissionMap&&(e.transmissionMap.value=t.transmissionMap,n(t.transmissionMap,e.transmissionMapTransform)),e.thickness.value=t.thickness,t.thicknessMap&&(e.thicknessMap.value=t.thicknessMap,n(t.thicknessMap,e.thicknessMapTransform)),e.attenuationDistance.value=t.attenuationDistance,e.attenuationColor.value.copy(t.attenuationColor)),t.anisotropy>0&&(e.anisotropyVector.value.set(t.anisotropy*Math.cos(t.anisotropyRotation),t.anisotropy*Math.sin(t.anisotropyRotation)),t.anisotropyMap&&(e.anisotropyMap.value=t.anisotropyMap,n(t.anisotropyMap,e.anisotropyMapTransform))),e.specularIntensity.value=t.specularIntensity,e.specularColor.value.copy(t.specularColor),t.specularColorMap&&(e.specularColorMap.value=t.specularColorMap,n(t.specularColorMap,e.specularColorMapTransform)),t.specularIntensityMap&&(e.specularIntensityMap.value=t.specularIntensityMap,n(t.specularIntensityMap,e.specularIntensityMapTransform))}return{refreshFogUniforms:function(t,n){n.color.getRGB(t.fogColor.value,se(e)),n.isFog?(t.fogNear.value=n.near,t.fogFar.value=n.far):n.isFogExp2&&(t.fogDensity.value=n.density)},refreshMaterialUniforms:function(e,c,l,u,d){c.isNodeMaterial?c.uniformsNeedUpdate=!1:c.isMeshBasicMaterial?r(e,c):c.isMeshLambertMaterial?(r(e,c),c.envMap&&(e.envMapIntensity.value=c.envMapIntensity)):c.isMeshToonMaterial?(r(e,c),function(e,t){t.gradientMap&&(e.gradientMap.value=t.gradientMap)}(e,c)):c.isMeshPhongMaterial?(r(e,c),function(e,t){e.specular.value.copy(t.specular),e.shininess.value=Math.max(t.shininess,1e-4)}(e,c),c.envMap&&(e.envMapIntensity.value=c.envMapIntensity)):c.isMeshStandardMaterial?(r(e,c),o(e,c),c.isMeshPhysicalMaterial&&s(e,c,d)):c.isMeshMatcapMaterial?(r(e,c),function(e,t){t.matcap&&(e.matcap.value=t.matcap)}(e,c)):c.isMeshDepthMaterial?r(e,c):c.isMeshDistanceMaterial?(r(e,c),function(e,n){let r=t.get(n).light;e.referencePosition.value.setFromMatrixPosition(r.matrixWorld),e.nearDistance.value=r.shadow.camera.near,e.farDistance.value=r.shadow.camera.far}(e,c)):c.isMeshNormalMaterial?r(e,c):c.isLineBasicMaterial?(function(e,t){e.diffuse.value.copy(t.color),e.opacity.value=t.opacity,t.map&&(e.map.value=t.map,n(t.map,e.mapTransform))}(e,c),c.isLineDashedMaterial&&function(e,t){e.dashSize.value=t.dashSize,e.totalSize.value=t.dashSize+t.gapSize,e.scale.value=t.scale}(e,c)):c.isPointsMaterial?i(e,c,l,u):c.isSpriteMaterial?a(e,c):c.isShadowMaterial?(e.color.value.copy(c.color),e.opacity.value=c.opacity):c.isShaderMaterial&&(c.uniformsNeedUpdate=!1)}}}function _f(e,t,n,r){let i={},a={};function o(t){let n=i[t.id],r=t.uniforms,a=t.__cache;e.bindBuffer(e.UNIFORM_BUFFER,n);for(let e=0,t=r.length;e<t;e++){let t=r[e];if(Array.isArray(t))for(let n=0,r=t.length;n<r;n++)s(t[n],e,n,a);else s(t,e,0,a)}e.bindBuffer(e.UNIFORM_BUFFER,null)}function s(t,n,r,i){if(l(t,n,r,i)===!0){let n=t.__offset,r=t.value;if(Array.isArray(r)){let e=0;for(let n=0;n<r.length;n++){let i=r[n],a=f(i,!0);c(i,t.__data,e),e+=a.storage/Float32Array.BYTES_PER_ELEMENT}}else c(r,t.__data,0);e.bufferSubData(e.UNIFORM_BUFFER,n,t.__data)}}function c(e,t,n){typeof e==`number`||typeof e==`boolean`?t[n]=e:e.isMatrix3?(t[n]=e.elements[0],t[n+1]=e.elements[1],t[n+2]=e.elements[2],t[n+3]=0,t[n+4]=e.elements[3],t[n+5]=e.elements[4],t[n+6]=e.elements[5],t[n+7]=0,t[n+8]=e.elements[6],t[n+9]=e.elements[7],t[n+10]=e.elements[8],t[n+11]=0):ArrayBuffer.isView(e)?t.set(e.subarray(0,t.length-n),n):e.toArray(t,n)}function l(e,t,n,r){let i=e.value,a=t+`_`+n;if(Array.isArray(i)){r[a]===void 0&&(r[a]=[]);let e=r[a],t=!1;for(let n=0;n<i.length;n++)u(i[n],e,n)===!0&&(t=!0);return t}return u(i,r,a)}function u(e,t,n){if(t[n]===void 0)return t[n]=typeof e==`number`||typeof e==`boolean`?e:ArrayBuffer.isView(e)?e.slice():e.clone(),!0;{let r=t[n];if(typeof e==`number`||typeof e==`boolean`){if(r!==e)return t[n]=e,!0}else if(ArrayBuffer.isView(e))return!0;else if(r.equals(e)===!1)return r.copy(e),!0}return!1}function d(e){let t=e.uniforms,n=0;for(let e=0,r=t.length;e<r;e++){let r=Array.isArray(t[e])?t[e]:[t[e]];for(let i=0,a=r.length;i<a;i++){let a=r[i],o=Array.isArray(a.value)?a.value:[a.value],s=Array.isArray(t[e])||Array.isArray(a.value),c=n;for(let e=0,t=o.length;e<t;e++){let t=f(o[e],s),r=n%16,i=r%t.boundary,a=r+i;n+=i,a!==0&&16-a<t.storage&&(n+=16-a),e===0&&(c=n),n+=t.storage}a.__data=new(a.type===`int`?Int32Array:a.type===`uint`?Uint32Array:Float32Array)((n-c)/Float32Array.BYTES_PER_ELEMENT),a.__offset=c}}let r=n%16;return r>0&&(n+=16-r),e.__size=n,e.__cache={},this}function f(e,t){let n={boundary:0,storage:0};return typeof e==`number`||typeof e==`boolean`?(n.boundary=4,n.storage=4):e.isVector2?(n.boundary=8,n.storage=8):e.isVector3||e.isColor?(n.boundary=16,n.storage=12):e.isVector4?(n.boundary=16,n.storage=16):e.isMatrix3?(n.boundary=16,n.storage=48):e.isMatrix4?(n.boundary=16,n.storage=64):e.isTexture?de(`WebGLRenderer: Texture samplers can not be part of an uniforms group.`):ArrayBuffer.isView(e)?(n.boundary=16,n.storage=e.byteLength):de(`WebGLRenderer: Unsupported uniform value type.`,e),t===!0&&(n.boundary=16,n.storage=Math.ceil(n.storage/16)*16),n}function p(t){let n=t.target;n.removeEventListener(`dispose`,p),e.deleteBuffer(i[n.id]),delete i[n.id],delete a[n.id]}return{bind:function(e,t){let n=t.program;r.uniformBlockBinding(e,n,i[e.id])},update:function(n,s){let c=i[n.id];c===void 0&&(d(n),c=function(t){let n=e.createBuffer(),r=t.__size,i=t.usage;return e.bindBuffer(e.UNIFORM_BUFFER,n),e.bufferData(e.UNIFORM_BUFFER,r,i),e.bindBuffer(e.UNIFORM_BUFFER,null),n}(n),i[n.id]=c,n.addEventListener(`dispose`,p));let l=s.program;r.updateUBOMapping(n,l);let u=t.render.frame;a[n.id]!==u&&(o(n),a[n.id]=u)},dispose:function(){for(let t in i)e.deleteBuffer(i[t]);i={},a={}}}}var ep=new Uint16Array([12469,15057,12620,14925,13266,14620,13807,14376,14323,13990,14545,13625,14713,13328,14840,12882,14931,12528,14996,12233,15039,11829,15066,11525,15080,11295,15085,10976,15082,10705,15073,10495,13880,14564,13898,14542,13977,14430,14158,14124,14393,13732,14556,13410,14702,12996,14814,12596,14891,12291,14937,11834,14957,11489,14958,11194,14943,10803,14921,10506,14893,10278,14858,9960,14484,14039,14487,14025,14499,13941,14524,13740,14574,13468,14654,13106,14743,12678,14818,12344,14867,11893,14889,11509,14893,11180,14881,10751,14852,10428,14812,10128,14765,9754,14712,9466,14764,13480,14764,13475,14766,13440,14766,13347,14769,13070,14786,12713,14816,12387,14844,11957,14860,11549,14868,11215,14855,10751,14825,10403,14782,10044,14729,9651,14666,9352,14599,9029,14967,12835,14966,12831,14963,12804,14954,12723,14936,12564,14917,12347,14900,11958,14886,11569,14878,11247,14859,10765,14828,10401,14784,10011,14727,9600,14660,9289,14586,8893,14508,8533,15111,12234,15110,12234,15104,12216,15092,12156,15067,12010,15028,11776,14981,11500,14942,11205,14902,10752,14861,10393,14812,9991,14752,9570,14682,9252,14603,8808,14519,8445,14431,8145,15209,11449,15208,11451,15202,11451,15190,11438,15163,11384,15117,11274,15055,10979,14994,10648,14932,10343,14871,9936,14803,9532,14729,9218,14645,8742,14556,8381,14461,8020,14365,7603,15273,10603,15272,10607,15267,10619,15256,10631,15231,10614,15182,10535,15118,10389,15042,10167,14963,9787,14883,9447,14800,9115,14710,8665,14615,8318,14514,7911,14411,7507,14279,7198,15314,9675,15313,9683,15309,9712,15298,9759,15277,9797,15229,9773,15166,9668,15084,9487,14995,9274,14898,8910,14800,8539,14697,8234,14590,7790,14479,7409,14367,7067,14178,6621,15337,8619,15337,8631,15333,8677,15325,8769,15305,8871,15264,8940,15202,8909,15119,8775,15022,8565,14916,8328,14804,8009,14688,7614,14569,7287,14448,6888,14321,6483,14088,6171,15350,7402,15350,7419,15347,7480,15340,7613,15322,7804,15287,7973,15229,8057,15148,8012,15046,7846,14933,7611,14810,7357,14682,7069,14552,6656,14421,6316,14251,5948,14007,5528,15356,5942,15356,5977,15353,6119,15348,6294,15332,6551,15302,6824,15249,7044,15171,7122,15070,7050,14949,6861,14818,6611,14679,6349,14538,6067,14398,5651,14189,5311,13935,4958,15359,4123,15359,4153,15356,4296,15353,4646,15338,5160,15311,5508,15263,5829,15188,6042,15088,6094,14966,6001,14826,5796,14678,5543,14527,5287,14377,4985,14133,4586,13869,4257,15360,1563,15360,1642,15358,2076,15354,2636,15341,3350,15317,4019,15273,4429,15203,4732,15105,4911,14981,4932,14836,4818,14679,4621,14517,4386,14359,4156,14083,3795,13808,3437,15360,122,15360,137,15358,285,15355,636,15344,1274,15322,2177,15281,2765,15215,3223,15120,3451,14995,3569,14846,3567,14681,3466,14511,3305,14344,3121,14037,2800,13753,2467,15360,0,15360,1,15359,21,15355,89,15346,253,15325,479,15287,796,15225,1148,15133,1492,15008,1749,14856,1882,14685,1886,14506,1783,14324,1608,13996,1398,13702,1183]),tp=null;function np(){return tp===null&&(tp=new me(ep,16,16,P,C),tp.name=`DFG_LUT`,tp.minFilter=_t,tp.magFilter=_t,tp.wrapS=B,tp.wrapT=B,tp.generateMipmaps=!1,tp.needsUpdate=!0),tp}var rp=class{constructor(e={}){let{canvas:t=cn(),context:n=null,depth:r=!0,stencil:i=!1,alpha:a=!1,antialias:o=!1,premultipliedAlpha:s=!0,preserveDrawingBuffer:c=!1,powerPreference:l=`default`,failIfMajorPerformanceCaveat:u=!1,reversedDepthBuffer:d=!1,outputBufferType:f=pn}=e;this.isWebGLRenderer=!0;let h;if(n!==null){if(typeof WebGLRenderingContext<`u`&&n instanceof WebGLRenderingContext)throw Error(`THREE.WebGLRenderer: WebGL 1 is not supported since r163.`);h=n.getContextAttributes().alpha}else h=a;let g=f,_=new Set([hn,oe,ue]),y=new Set([pn,ot,dt,tn,rr,lr]),b=new Uint32Array(4),x=new Int32Array(4),E={textures:[],min:[],max:[],resolution:[]},D=null,O=null,k=[],j=[],ee=null;this.domElement=t,this.debug={checkShaderErrors:!0,diagnostics:{keywords:!1},onShaderError:null},this.autoClear=!0,this.autoClearColor=!0,this.autoClearDepth=!0,this.autoClearStencil=!0,this.sortObjects=!0,this.clippingPlanes=[],this.localClippingEnabled=!1,this.toneMapping=0,this.toneMappingExposure=1,this.transmissionResolutionScale=1;let M=this,N=!1,P=null,te=null,ne=null,re=null;this._outputColorSpace=w;let ie=0,ae=0,F=null,se=-1,ce=null,le=new p,I=new p,fe=null,pe=new z(0),R=0,me=t.width,ge=t.height,et=1,tt=null,nt=null,rt=new p(0,0,me,ge),it=new p(0,0,me,ge),st=!1,ct=new _e,lt=new T,ut=!1,ft=!1,pt=new m,mt=new L,ht=new p,gt={background:null,fog:null,environment:null,overrideMaterial:null,isScene:!0},_t=!1;function en(){return F===null?et:1}let B=n;function nn(e,n){return t.getContext(e,n)}let rn,an,V,sn,H,U,un,dn,fn,mn,gn,_n,er,tr,W,nr,ir,ar,or,sr,G,cr,ur;try{let e={alpha:!0,depth:r,stencil:i,antialias:o,premultipliedAlpha:s,preserveDrawingBuffer:c,powerPreference:l,failIfMajorPerformanceCaveat:u};if(`setAttribute`in t&&t.setAttribute(`data-engine`,`three.js r187`),t.addEventListener(`webglcontextlost`,pr,!1),t.addEventListener(`webglcontextrestored`,mr,!1),t.addEventListener(`webglcontextcreationerror`,hr,!1),B===null){let t=`webgl2`;if((B=nn(t,e))===null)throw nn(t)?Error(`THREE.WebGLRenderer: Error creating WebGL context with your selected attributes.`):Error(`THREE.WebGLRenderer: Error creating WebGL context.`)}dr()}catch(e){throw t.removeEventListener(`webglcontextlost`,pr,!1),t.removeEventListener(`webglcontextrestored`,mr,!1),t.removeEventListener(`webglcontextcreationerror`,hr,!1),on(`WebGLRenderer: `+e.message),e}function dr(){rn=new da(B),rn.init(),G=new lf(B,rn),an=new li(B,rn,e,G),V=new sf(B,rn),an.reversedDepthBuffer&&d&&V.buffers.depth.setReversed(!0),te=B.createFramebuffer(),ne=B.createFramebuffer(),re=B.createFramebuffer(),sn=new ma(B),H=new id,U=new cf(B,rn,V,H,an,G,sn),un=new ua(M),dn=new ti(B),cr=new si(B,dn),fn=new fa(B,dn,sn,cr),mn=new ga(B,fn,dn,cr,sn),ar=new ha(B,an,U),W=new ui(H),gn=new rd(M,un,rn,an,cr,W),_n=new gf(M,H),er=new cd,tr=new hd(rn),ir=new oi(M,un,V,mn,h,s),nr=new of(M,mn,an),ur=new _f(B,sn,an,V),or=new ci(B,rn,sn),sr=new pa(B,rn,sn),sn.programs=gn.programs,M.capabilities=an,M.extensions=rn,M.properties=H,M.renderLists=er,M.shadowMap=nr,M.state=V,M.info=sn}g!==1009&&(ee=new eo(g,t.width,t.height,o,r,i));let fr=new pf(M,B);this.xr=fr,this.getContext=function(){return B},this.getContextAttributes=function(){return B.getContextAttributes()},this.forceContextLoss=function(){let e=rn.get(`WEBGL_lose_context`);e&&e.loseContext()},this.forceContextRestore=function(){let e=rn.get(`WEBGL_lose_context`);e&&e.restoreContext()},this.getPixelRatio=function(){return et},this.setPixelRatio=function(e){e!==void 0&&(et=e,this.setSize(me,ge,!1))},this.getSize=function(e){return e.set(me,ge)},this.setSize=function(e,n,r=!0){fr.isPresenting?de(`WebGLRenderer: Can't change size while VR device is presenting.`):(me=e,ge=n,t.width=Math.floor(e*et),t.height=Math.floor(n*et),r===!0&&(t.style.width=e+`px`,t.style.height=n+`px`),ee!==null&&ee.setSize(t.width,t.height),this.setViewport(0,0,e,n))},this.getDrawingBufferSize=function(e){return e.set(me*et,ge*et).floor()},this.setDrawingBufferSize=function(e,n,r){me=e,ge=n,et=r,t.width=Math.floor(e*r),t.height=Math.floor(n*r),this.setViewport(0,0,e,n)},this.setEffects=function(e){if(g===1009)on(`WebGLRenderer: setEffects() requires outputBufferType set to HalfFloatType or FloatType.`);else{if(e){for(let t=0;t<e.length;t++)if(e[t].isOutputPass===!0){de(`WebGLRenderer: OutputPass is not needed in setEffects(). Tone mapping and color space conversion are applied automatically.`);break}}ee.setEffects(e||[])}},this.getCurrentViewport=function(e){return e.copy(le)},this.getViewport=function(e){return e.copy(rt)},this.setViewport=function(e,t,n,r){e.isVector4?rt.set(e.x,e.y,e.z,e.w):rt.set(e,t,n,r),V.viewport(le.copy(rt).multiplyScalar(en()).round())},this.getScissor=function(e){return e.copy(it)},this.setScissor=function(e,t,n,r){e.isVector4?it.set(e.x,e.y,e.z,e.w):it.set(e,t,n,r),V.scissor(I.copy(it).multiplyScalar(en()).round())},this.getScissorTest=function(){return st},this.setScissorTest=function(e){V.setScissorTest(st=e)},this.setOpaqueSort=function(e){tt=e},this.setTransparentSort=function(e){nt=e},this.getClearColor=function(e){return e.copy(ir.getClearColor())},this.setClearColor=function(){ir.setClearColor(...arguments)},this.getClearAlpha=function(){return ir.getClearAlpha()},this.setClearAlpha=function(){ir.setClearAlpha(...arguments)},this.clear=function(e=!0,t=!0,n=!0){let r=0;if(e){let e=!1;if(F!==null){let t=F.texture.format;e=_.has(t)}if(e){let e=F.texture.type,t=y.has(e),n=ir.getClearColor(),r=ir.getClearAlpha(),i=n.r,a=n.g,o=n.b;t?(b[0]=i,b[1]=a,b[2]=o,b[3]=r,B.clearBufferuiv(B.COLOR,0,b)):(x[0]=i,x[1]=a,x[2]=o,x[3]=r,B.clearBufferiv(B.COLOR,0,x))}else r|=B.COLOR_BUFFER_BIT}t&&(r|=B.DEPTH_BUFFER_BIT,this.state.buffers.depth.setMask(!0)),n&&(r|=B.STENCIL_BUFFER_BIT,this.state.buffers.stencil.setMask(0xffffffff)),r!==0&&B.clear(r)},this.clearColor=function(){this.clear(!0,!1,!1)},this.clearDepth=function(){this.clear(!1,!0,!1)},this.clearStencil=function(){this.clear(!1,!1,!0)},this.setNodesHandler=function(e){e.setRenderer(this),P=e},this.dispose=function(){t.removeEventListener(`webglcontextlost`,pr,!1),t.removeEventListener(`webglcontextrestored`,mr,!1),t.removeEventListener(`webglcontextcreationerror`,hr,!1),ir.dispose(),er.dispose(),tr.dispose(),U.dispose(),H.dispose(),un.dispose(),mn.dispose(),fn.dispose(),cr.dispose(),ur.dispose(),gn.dispose(),fr.dispose(),fr.removeEventListener(`sessionstart`,q),fr.removeEventListener(`sessionend`,ni),ri.stop()};function pr(e){e.preventDefault(),S(`WebGLRenderer: Context Lost.`),N=!0}function mr(){S(`WebGLRenderer: Context Restored.`),N=!1;let e=sn.autoReset,t=nr.enabled,n=nr.autoUpdate,r=nr.needsUpdate,i=nr.type;dr(),sn.autoReset=e,nr.enabled=t,nr.autoUpdate=n,nr.needsUpdate=r,nr.type=i}function hr(e){on(`WebGLRenderer: A WebGL context could not be created. Reason: `,e.statusMessage)}function gr(e){let t=e.target;t.removeEventListener(`dispose`,gr),function(e){(function(e){let t=H.get(e).programs;t!==void 0&&(t.forEach(function(e){gn.releaseProgram(e)}),e.isShaderMaterial&&gn.releaseShaderCache(e))})(e),H.remove(e)}(t)}this.renderBufferDirect=function(e,t,n,r,i,a){t===null&&(t=gt);let o=i.isMesh&&i.matrixWorld.determinantAffine()<0,s=ta(e,t,n,r,i);V.setMaterial(r,o);let c=n.index,l=1;if(r.wireframe===!0){if((c=fn.getWireframeAttribute(n))===void 0)return;l=2}let u=n.drawRange,d=n.attributes.position,f=u.start*l,p=(u.start+u.count)*l;a!==null&&(f=Math.max(f,a.start*l),p=Math.min(p,(a.start+a.count)*l)),c===null?d!=null&&(f=Math.max(f,0),p=Math.min(p,d.count)):(f=Math.max(f,0),p=Math.min(p,c.count));let m=p-f;if(m<0||m===1/0)return;cr.setup(i,r,s,n,c);let h,g=or;if(c!==null&&(h=dn.get(c),(g=sr).setIndex(h)),i.isMesh)r.wireframe===!0?(V.setLineWidth(r.wireframeLinewidth*en()),g.setMode(B.LINES)):g.setMode(B.TRIANGLES);else if(i.isLine){let e=r.linewidth;e===void 0&&(e=1),V.setLineWidth(e*en()),i.isLineSegments?g.setMode(B.LINES):i.isLineLoop?g.setMode(B.LINE_LOOP):g.setMode(B.LINE_STRIP)}else i.isPoints?g.setMode(B.POINTS):i.isSprite&&g.setMode(B.TRIANGLES);if(i.isBatchedMesh){if(rn.get(`WEBGL_multi_draw`))g.renderMultiDraw(i._multiDrawStarts,i._multiDrawCounts,i._multiDrawCount);else{let e=i._multiDrawStarts,t=i._multiDrawCounts,n=i._multiDrawCount,a=c?dn.get(c).bytesPerElement:1,o=H.get(r).currentProgram.getUniforms();for(let r=0;r<n;r++)o.setValue(B,`_gl_DrawID`,r),g.render(e[r]/a,t[r])}}else if(i.isInstancedMesh)g.renderInstances(f,m,i.count);else if(n.isInstancedBufferGeometry){let e=n._maxInstanceCount===void 0?1/0:n._maxInstanceCount,t=Math.min(n.instanceCount,e);g.renderInstances(f,m,t)}else g.render(f,m)};function _r(e,t,n,r){P!==null&&e.isNodeMaterial&&P.setObject(r,e),ut===!0&&W.setState(e,n,!1),e.transparent===!0&&e.side===2&&e.forceSinglePass===!1?(e.side=1,e.needsUpdate=!0,hi(e,t,r),e.side=0,e.needsUpdate=!0,hi(e,t,r),e.side=2):hi(e,t,r)}this.compile=function(e,t,n=null){n===null&&(n=e),P!==null&&P.renderStart(e,t,n),O=tr.get(n),O.init(t),j.push(O),n.traverseVisible(function(e){e.isLight&&e.layers.test(t.layers)&&(O.pushLight(e),e.castShadow&&O.pushShadow(e))}),e!==n&&e.traverseVisible(function(e){e.isLight&&e.layers.test(t.layers)&&(O.pushLight(e),e.castShadow&&O.pushShadow(e))}),O.setupLights(),P!==null&&P.updateLights(O.state.lightsArray),ft=this.localClippingEnabled,(ut=W.init(this.clippingPlanes,ft))===!0&&W.setGlobalState(this.clippingPlanes,t),P!==null&&nr.render(O.state.shadowsArray,n,t);let r=new Set;return e.traverse(function(e){if(!(e.isMesh||e.isPoints||e.isLine||e.isSprite))return;let i=e.material;if(i){if(Array.isArray(i))for(let a=0;a<i.length;a++){let o=i[a];_r(o,n,t,e),r.add(o)}else _r(i,n,t,e),r.add(i)}}),O=j.pop(),P!==null&&P.renderEnd(),r},this.compileAsync=function(e,t,n=null){let r=this.compile(e,t,n);return new Promise(t=>{function n(){r.forEach(function(e){let t=H.get(e).currentProgram;(t===void 0||t.isReady())&&r.delete(e)}),r.size===0?t(e):setTimeout(n,10)}rn.get(`KHR_parallel_shader_compile`)===null?setTimeout(n,10):n()})};let K=null;function q(){ri.stop()}function ni(){ri.start()}let ri=new ei;ri.setAnimationLoop(function(e){K&&K(e)}),typeof self<`u`&&ri.setContext(self),this.setAnimationLoop=function(e){K=e,fr.setAnimationLoop(e),e===null?ri.stop():ri.start()},fr.addEventListener(`sessionstart`,q),fr.addEventListener(`sessionend`,ni),this.render=function(e,t){if(t!==void 0&&t.isCamera!==!0){on(`WebGLRenderer.render: camera is not an instance of THREE.Camera.`);return}if(N===!0)return;P!==null&&P.renderStart(e,t);let n=fr.enabled===!0&&fr.isPresenting===!0,r=ee!==null&&(F===null||n)&&ee.begin(M,F);if(e.matrixWorldAutoUpdate===!0&&e.updateMatrixWorld(),t.parent===null&&t.matrixWorldAutoUpdate===!0&&t.updateMatrixWorld(),fr.enabled===!0&&fr.isPresenting===!0&&(ee===null||ee.isCompositing()===!1)&&(fr.cameraAutoUpdate===!0&&fr.updateCamera(t),t=fr.getCamera()),e.isScene===!0&&e.onBeforeRender(M,e,t,F),O=tr.get(e,j.length),O.init(t),O.state.textureUnits=U.getTextureUnits(),j.push(O),pt.multiplyMatrices(t.projectionMatrix,t.matrixWorldInverse),t.isArrayCamera?lt.setFromArrayCamera(t):ct.setFromProjectionMatrix(pt,he,t.reversedDepth),ft=this.localClippingEnabled,ut=W.init(this.clippingPlanes,ft),D=er.get(e,k.length),D.init(),k.push(D),this.info.render.frame++,fr.enabled===!0&&fr.isPresenting===!0){let e=M.xr.getDepthSensingMesh();e!==null&&ii(e,t,-1/0,M.sortObjects)}ii(e,t,0,M.sortObjects),D.finish(),P!==null&&P.updateLights(O.state.lightsArray),M.sortObjects===!0&&D.sort(tt,nt),(_t=fr.enabled===!1||fr.isPresenting===!1||fr.hasDepthSensing()===!1)&&ir.addToRenderList(D,e),this.info.autoReset===!0&&this.info.reset(),ut===!0&&W.beginShadows();let i=O.state.shadowsArray;if(nr.render(i,e,t),ut===!0&&W.endShadows(),(r&&ee.hasRenderPass())===!1){let n=D.opaque,r=D.transmissive;if(O.setupLights(),t.isArrayCamera){let i=t.cameras;if(r.length>0)for(let t=0,a=i.length;t<a;t++)di(n,r,e,i[t]);_t&&ir.render(e);for(let t=0,n=i.length;t<n;t++){let n=i[t];ai(D,e,n,n.viewport)}}else r.length>0&&di(n,r,e,t),_t&&ir.render(e),ai(D,e,t)}F!==null&&ae===0&&(U.updateMultisampleRenderTarget(F),U.updateRenderTargetMipmap(F)),r&&ee.end(M),e.isScene===!0&&e.onAfterRender(M,e,t),cr.resetDefaultState(),se=-1,ce=null,j.pop(),j.length>0?(O=j[j.length-1],U.setTextureUnits(O.state.textureUnits),ut===!0&&W.setGlobalState(M.clippingPlanes,O.state.camera)):O=null,k.pop(),D=k.length>0?k[k.length-1]:null,P!==null&&P.renderEnd()};function ii(e,t,n,r){if(e.visible===!1)return;if(e.layers.test(t.layers)){if(e.isGroup)n=e.renderOrder;else if(e.isLOD)e.autoUpdate===!0&&e.update(t);else if(e.isLight)O.pushLight(e),e.castShadow&&O.pushShadow(e);else if(e.isSprite){let i=t.isArrayCamera?lt:ct;if(!e.frustumCulled||e.intersectsFrustum(i)){r&&ht.setFromMatrixPosition(e.matrixWorld).applyMatrix4(pt);let i=mn.update(e),a=e.material;a.visible&&D.push(e,i,a,n,ht.z,null,t)}}else if(e.isMesh||e.isLine||e.isPoints){let i=t.isArrayCamera?lt:ct;if(!e.frustumCulled||e.intersectsFrustum(i)){let i=mn.update(e),a=e.material;if(r&&(e.boundingSphere===void 0?(i.boundingSphere===null&&i.computeBoundingSphere(),ht.copy(i.boundingSphere.center)):(e.boundingSphere===null&&e.computeBoundingSphere(),ht.copy(e.boundingSphere.center)),ht.applyMatrix4(e.matrixWorld).applyMatrix4(pt)),Array.isArray(a)){let r=i.groups;for(let o=0,s=r.length;o<s;o++){let s=r[o],c=a[s.materialIndex];c&&c.visible&&D.push(e,i,c,n,ht.z,s,t)}}else a.visible&&D.push(e,i,a,n,ht.z,null,t)}}}let i=e.children;for(let e=0,a=i.length;e<a;e++)ii(i[e],t,n,r)}function ai(e,t,n,r){let{opaque:i,transmissive:a,transparent:o}=e;O.setupLightsView(n),ut===!0&&W.setGlobalState(M.clippingPlanes,n),r&&V.viewport(le.copy(r)),i.length>0&&fi(i,t,n),a.length>0&&fi(a,t,n),o.length>0&&fi(o,t,n),V.buffers.depth.setTest(!0),V.buffers.depth.setMask(!0),V.buffers.color.setMask(!0),V.setPolygonOffset(!1)}function di(e,t,n,r){if((n.isScene===!0?n.overrideMaterial:null)!==null)return;if(O.state.transmissionRenderTarget[r.id]===void 0){let e=rn.has(`EXT_color_buffer_half_float`)||rn.has(`EXT_color_buffer_float`);O.state.transmissionRenderTarget[r.id]=new v(1,1,{generateMipmaps:!0,type:e?C:pn,minFilter:ln,samples:Math.max(4,an.samples),stencilBuffer:i,resolveDepthBuffer:!1,resolveStencilBuffer:!1,storeMultisampledDepthBuffer:!1,storeMultisampledStencilBuffer:!1,colorSpace:at.workingColorSpace})}let a=O.state.transmissionRenderTarget[r.id],o=r.viewport||le;a.setSize(o.z*M.transmissionResolutionScale,o.w*M.transmissionResolutionScale);let s=M.getRenderTarget(),c=M.getActiveCubeFace(),l=M.getActiveMipmapLevel();M.setRenderTarget(a),M.getClearColor(pe),(R=M.getClearAlpha())<1&&M.setClearColor(0xffffff,.5),M.clear(),_t&&ir.render(n);let u=M.toneMapping;M.toneMapping=0;let d=r.viewport;if(r.viewport!==void 0&&(r.viewport=void 0),O.setupLightsView(r),ut===!0&&W.setGlobalState(M.clippingPlanes,r),fi(e,n,r),U.updateMultisampleRenderTarget(a),U.updateRenderTargetMipmap(a),rn.has(`WEBGL_multisampled_render_to_texture`)===!1){let e=!1;for(let i=0,a=t.length;i<a;i++){let{object:a,geometry:o,material:s,group:c}=t[i];if(s.side===2&&a.layers.test(r.layers)){let t=s.side;s.side=1,s.needsUpdate=!0,pi(a,n,r,o,s,c),s.side=t,s.needsUpdate=!0,e=!0}}e===!0&&(U.updateMultisampleRenderTarget(a),U.updateRenderTargetMipmap(a))}M.setRenderTarget(s,c,l),M.setClearColor(pe,R),d!==void 0&&(r.viewport=d),M.toneMapping=u}function fi(e,t,n){let r=t.isScene===!0?t.overrideMaterial:null;for(let i=0,a=e.length;i<a;i++){let a=e[i],{object:o,geometry:s,group:c}=a,l=a.material;l.allowOverride===!0&&r!==null&&(l=r),o.layers.test(n.layers)&&pi(o,t,n,s,l,c)}}function pi(e,t,n,r,i,a){P!==null&&i.isNodeMaterial&&P.setObject(e,i),e.onBeforeRender(M,t,n,r,i,a),e.modelViewMatrix.multiplyMatrices(n.matrixWorldInverse,e.matrixWorld),e.normalMatrix.getNormalMatrix(e.modelViewMatrix),i.onBeforeRender(M,t,n,r,e,a),i.transparent===!0&&i.side===2&&i.forceSinglePass===!1?(i.side=1,i.needsUpdate=!0,M.renderBufferDirect(n,t,r,i,e,a),i.side=0,i.needsUpdate=!0,M.renderBufferDirect(n,t,r,i,e,a),i.side=2):M.renderBufferDirect(n,t,r,i,e,a),e.onAfterRender(M,t,n,r,i,a)}function mi(e){let t=0;for(let n of e)n.texture!==null&&t++;return t}function hi(e,t,n){t.isScene!==!0&&(t=gt);let r=H.get(e),i=O.state.lights,a=O.state.shadowsArray,o=i.state.version,s=gn.getParameters(e,i.state,a,t,n,O.state.lightProbeGridArray),c=gn.getProgramCacheKey(s),l=r.programs;r.environment=e.isMeshStandardMaterial||e.isMeshLambertMaterial||e.isMeshPhongMaterial?t.environment:null,r.fog=t.fog;let u=e.isMeshStandardMaterial||e.isMeshLambertMaterial&&!e.envMap||e.isMeshPhongMaterial&&!e.envMap;r.envMap=un.get(e.envMap||r.environment,u),r.envMapRotation=r.environment!==null&&e.envMap===null?t.environmentRotation:e.envMapRotation,l===void 0&&(e.addEventListener(`dispose`,gr),l=new Map,r.programs=l,r.programVariants=new Map);let d=l.get(c);if(d!==void 0){if(r.currentProgram===d&&r.lightsStateVersion===o)return ea(e,s),d}else s.uniforms=gn.getUniforms(e),P!==null&&e.isNodeMaterial&&P.build(e,n,s),e.onBeforeCompile(s,M),d=gn.acquireProgram(s,c),l.set(c,d),r.uniforms=s.uniforms;let f=r.uniforms;return(!e.isShaderMaterial&&!e.isRawShaderMaterial||e.clipping===!0)&&(f.clippingPlanes=W.uniform),ea(e,s),r.needsLights=e.isMeshLambertMaterial||e.isMeshToonMaterial||e.isMeshPhongMaterial||e.isMeshStandardMaterial||e.isShadowMaterial||e.isShaderMaterial&&e.lights===!0,r.lightsStateVersion=o,r.needsLights&&(f.ambientLightColor.value=i.state.ambient,f.lightProbe.value=i.state.probe,f.sunLights.value=i.state.sun,f.sunLightShadows.value=i.state.sunShadow,f.directionalLights.value=i.state.directional,f.directionalLightShadows.value=i.state.directionalShadow,f.spotLights.value=i.state.spot,f.spotLightShadows.value=i.state.spotShadow,f.rectAreaLights.value=i.state.rectArea,f.ltc_1.value=i.state.rectAreaLTC1,f.ltc_2.value=i.state.rectAreaLTC2,f.pointLights.value=i.state.point,f.pointLightShadows.value=i.state.pointShadow,f.hemisphereLights.value=i.state.hemi,f.sunShadowMatrix.value=i.state.sunShadowMatrix,f.sunShadowCascade.value=i.state.sunShadowCascade,f.directionalShadowMatrix.value=i.state.directionalShadowMatrix,f.spotLightMatrix.value=i.state.spotLightMatrix,f.spotLightMap.value=i.state.spotLightMap,f.pointShadowMatrix.value=i.state.pointShadowMatrix),r.numLightProbeGrids=mi(O.state.lightProbeGridArray),r.currentProgram=d,r.uniformsList=null,d}function gi(e,t,n,r,i){let a=H.get(e),o=a.currentProgram.id+`,`+r+`,`+i,s=a.programVariants.get(o);return s===void 0?(s=hi(e,t,n),a.programVariants.set(o,s)):(a.currentProgram=s,a.uniformsList=null,a.outputColorSpace=r,a.toneMapping=i),s}function _i(e){if(e.uniformsList===null){let t=e.currentProgram.getUniforms();e.uniformsList=ul.seqWithValue(t.seq,e.uniforms)}return e.uniformsList}function ea(e,t){let n=H.get(e);n.outputColorSpace=t.outputColorSpace,n.batching=t.batching,n.batchingColor=t.batchingColor,n.instancing=t.instancing,n.instancingColor=t.instancingColor,n.instancingMorph=t.instancingMorph,n.skinning=t.skinning,n.morphTargets=t.morphTargets,n.morphNormals=t.morphNormals,n.morphColors=t.morphColors,n.morphTargetsCount=t.morphTargetsCount,n.numClippingPlanes=t.numClippingPlanes,n.numIntersection=t.numClipIntersection,n.vertexAlphas=t.vertexAlphas,n.vertexTangents=t.vertexTangents,n.toneMapping=t.toneMapping}function ta(e,t,n,r,i){t.isScene!==!0&&(t=gt),U.resetTextureUnits();let a=t.fog,o=r.isMeshStandardMaterial||r.isMeshLambertMaterial||r.isMeshPhongMaterial?t.environment:null,s=F===null?M.outputColorSpace:F.isXRRenderTarget===!0?F.texture.colorSpace:at.workingColorSpace,c=r.isMeshStandardMaterial||r.isMeshLambertMaterial&&!r.envMap||r.isMeshPhongMaterial&&!r.envMap,l=un.get(r.envMap||o,c),u=r.vertexColors===!0&&!!n.attributes.color&&n.attributes.color.itemSize===4,d=!!n.attributes.tangent&&(!!r.normalMap||r.anisotropy>0),f=!!n.morphAttributes.position,p=!!n.morphAttributes.normal,m=!!n.morphAttributes.color,h=0;r.toneMapped&&(F===null||F.isXRRenderTarget===!0)&&(h=M.toneMapping);let g=n.morphAttributes.position||n.morphAttributes.normal||n.morphAttributes.color,_=g===void 0?0:g.length,v=H.get(r),y=O.state.lights;if(ut===!0&&(ft===!0||e!==ce)){let t=e===ce&&r.id===se;W.setState(r,e,t)}let b=!1,x=!1;r.version===v.__version?v.needsLights&&v.lightsStateVersion!==y.state.version||i.isBatchedMesh&&v.batching===!1||!i.isBatchedMesh&&v.batching===!0||i.isBatchedMesh&&v.batchingColor===!0&&i._colorsTexture===null||i.isBatchedMesh&&v.batchingColor===!1&&i._colorsTexture!==null||i.isInstancedMesh&&v.instancing===!1||!i.isInstancedMesh&&v.instancing===!0||i.isSkinnedMesh&&v.skinning===!1||!i.isSkinnedMesh&&v.skinning===!0||i.isInstancedMesh&&v.instancingColor===!0&&i.instanceColor===null||i.isInstancedMesh&&v.instancingColor===!1&&i.instanceColor!==null||i.isInstancedMesh&&v.instancingMorph===!0&&i.morphTexture===null||i.isInstancedMesh&&v.instancingMorph===!1&&i.morphTexture!==null?b=!0:v.envMap===l?r.fog===!0&&v.fog!==a||v.numClippingPlanes!==void 0&&(v.numClippingPlanes!==W.numPlanes||v.numIntersection!==W.numIntersection)?b=!0:v.vertexAlphas===u&&v.vertexTangents===d&&v.morphTargets===f&&v.morphNormals===p&&v.morphColors===m&&v.morphTargetsCount===_&&v.numLightProbeGrids===mi(O.state.lightProbeGridArray)?(v.outputColorSpace!==s||v.toneMapping!==h)&&(x=!0):b=!0:b=!0:(b=!0,v.__version=r.version);let S=v.currentProgram;(b===!0||x===!0)&&(S=x===!0?gi(r,t,i,s,h):hi(r,t,i),P&&r.isNodeMaterial&&P.onUpdateProgram(r,S,v));let C=!1,w=!1,T=!1,D=S.getUniforms(),k=v.uniforms;if(V.useProgram(S.program)&&(T=w=C=!0),r.id!==se&&(se=r.id,w=!0),C||ce!==e){V.buffers.depth.getReversed()&&e.reversedDepth!==!0&&(e._reversedDepth=!0,e.updateProjectionMatrix()),D.setValue(B,`projectionMatrix`,e.projectionMatrix),D.setValue(B,`viewMatrix`,e.matrixWorldInverse);let t=D.map.cameraPosition;t!==void 0&&t.setValue(B,mt.setFromMatrixPosition(e.matrixWorld)),an.logarithmicDepthBuffer&&D.setValue(B,`logDepthBufFC`,2/(Math.log(e.far+1)/Math.LN2)),(r.isMeshPhongMaterial||r.isMeshToonMaterial||r.isMeshLambertMaterial||r.isMeshBasicMaterial||r.isMeshStandardMaterial||r.isShaderMaterial)&&D.setValue(B,`isOrthographic`,e.isOrthographicCamera===!0),ce!==e&&(ce=e,T=w=!0)}if(v.needsLights&&(y.state.sunShadowMap.length>0&&D.setValue(B,`sunShadowMap`,y.state.sunShadowMap,U),y.state.directionalShadowMap.length>0&&D.setValue(B,`directionalShadowMap`,y.state.directionalShadowMap,U),y.state.spotShadowMap.length>0&&D.setValue(B,`spotShadowMap`,y.state.spotShadowMap,U),y.state.pointShadowMap.length>0&&D.setValue(B,`pointShadowMap`,y.state.pointShadowMap,U)),i.isSkinnedMesh){D.setOptional(B,i,`bindMatrix`),D.setOptional(B,i,`bindMatrixInverse`);let e=i.skeleton;e&&(e.boneTexture===null&&e.computeBoneTexture(),D.setValue(B,`boneTexture`,e.boneTexture,U))}i.isBatchedMesh&&(D.setOptional(B,i,`batchingTexture`),D.setValue(B,`batchingTexture`,i._matricesTexture,U),D.setOptional(B,i,`batchingIdTexture`),D.setValue(B,`batchingIdTexture`,i._indirectTexture,U),D.setOptional(B,i,`batchingColorTexture`),i._colorsTexture!==null&&D.setValue(B,`batchingColorTexture`,i._colorsTexture,U));let A=n.morphAttributes;if((A.position!==void 0||A.normal!==void 0||A.color!==void 0)&&ar.update(i,n,S),(w||v.receiveShadow!==i.receiveShadow)&&(v.receiveShadow=i.receiveShadow,D.setValue(B,`receiveShadow`,i.receiveShadow)),(r.isMeshStandardMaterial||r.isMeshLambertMaterial||r.isMeshPhongMaterial)&&r.envMap===null&&t.environment!==null&&(k.envMapIntensity.value=t.environmentIntensity),k.dfgLUT!==void 0&&(k.dfgLUT.value=np()),w){if(D.setValue(B,`toneMappingExposure`,M.toneMappingExposure),v.needsLights&&na(k,T),a&&r.fog===!0&&_n.refreshFogUniforms(k,a),_n.refreshMaterialUniforms(k,r,et,ge,O.state.transmissionRenderTarget[e.id]),v.needsLights&&v.numLightProbeGrids>0){let e=E,t=0;for(let n of O.state.lightProbeGridArray)n.texture!==null&&(e.textures[t]=n.texture,e.min[t]=n.boundingBox.min,e.max[t]=n.boundingBox.max,e.resolution[t]=n.resolution,t++);for(let n in e)e[n].length=t;k.probesSH.value=e.textures,k.probesMin.value=e.min,k.probesMax.value=e.max,k.probesResolution.value=e.resolution}ul.upload(B,_i(v),k,U)}if(r.isShaderMaterial&&r.uniformsNeedUpdate===!0&&(ul.upload(B,_i(v),k,U),r.uniformsNeedUpdate=!1),r.isSpriteMaterial&&D.setValue(B,`center`,i.center),D.setValue(B,`modelViewMatrix`,i.modelViewMatrix),D.setValue(B,`normalMatrix`,i.normalMatrix),D.setValue(B,`modelMatrix`,i.matrixWorld),r.uniformsGroups!==void 0){let e=r.uniformsGroups;for(let t=0,n=e.length;t<n;t++){let n=e[t];ur.update(n,S),ur.bind(n,S)}}return S}function na(e,t){e.ambientLightColor.needsUpdate=t,e.lightProbe.needsUpdate=t,e.sunLights.needsUpdate=t,e.sunLightShadows.needsUpdate=t,e.directionalLights.needsUpdate=t,e.directionalLightShadows.needsUpdate=t,e.pointLights.needsUpdate=t,e.pointLightShadows.needsUpdate=t,e.spotLights.needsUpdate=t,e.spotLightShadows.needsUpdate=t,e.rectAreaLights.needsUpdate=t,e.hemisphereLights.needsUpdate=t}this.getActiveCubeFace=function(){return ie},this.getActiveMipmapLevel=function(){return ae},this.getRenderTarget=function(){return F},this.setRenderTargetTextures=function(e,t,n){let r=H.get(e);r.__autoAllocateDepthBuffer=e.resolveDepthBuffer===!1,r.__autoAllocateDepthBuffer===!1&&(r.__useRenderToTexture=!1),H.get(e.texture).__webglTexture=t,H.get(e.depthTexture).__webglTexture=r.__autoAllocateDepthBuffer?void 0:n,r.__hasExternalTextures=!0},this.setRenderTargetFramebuffer=function(e,t){let n=H.get(e);n.__webglFramebuffer=t,n.__useDefaultFramebuffer=t===void 0},this.setRenderTarget=function(e,t=0,n=0){F=e,ie=t,ae=n;let r=null,i=!1,a=!1;if(e){let o=H.get(e);if(o.__useDefaultFramebuffer!==void 0){V.bindFramebuffer(B.FRAMEBUFFER,o.__webglFramebuffer),le.copy(e.viewport),I.copy(e.scissor),fe=e.scissorTest,V.viewport(le),V.scissor(I),V.setScissorTest(fe),se=-1;return}if(o.__webglFramebuffer===void 0)U.setupRenderTarget(e);else if(o.__hasExternalTextures)U.rebindTextures(e,H.get(e.texture).__webglTexture,H.get(e.depthTexture).__webglTexture);else if(e.depthBuffer){let t=e.depthTexture;if(o.__boundDepthTexture!==t){if(t!==null&&H.has(t)&&(e.width!==t.image.width||e.height!==t.image.height))throw Error(`THREE.WebGLRenderer: Attached DepthTexture is initialized to the incorrect size.`);U.setupDepthRenderbuffer(e)}}let s=e.texture;(s.isData3DTexture||s.isDataArrayTexture||s.isCompressedArrayTexture)&&(a=!0);let c=H.get(e).__webglFramebuffer;e.isWebGLCubeRenderTarget?(r=Array.isArray(c[t])?c[t][n]:c[t],i=!0):r=e.samples>0&&U.useMultisampledRTT(e)===!1?H.get(e).__webglMultisampledFramebuffer:Array.isArray(c)?c[n]:c,le.copy(e.viewport),I.copy(e.scissor),fe=e.scissorTest}else le.copy(rt).multiplyScalar(et).floor(),I.copy(it).multiplyScalar(et).floor(),fe=st;if(n!==0&&(r=te),V.bindFramebuffer(B.FRAMEBUFFER,r)&&V.drawBuffers(e,r),V.viewport(le),V.scissor(I),V.setScissorTest(fe),i){let r=H.get(e.texture);B.framebufferTexture2D(B.FRAMEBUFFER,B.COLOR_ATTACHMENT0,B.TEXTURE_CUBE_MAP_POSITIVE_X+t,r.__webglTexture,n)}else if(a){let r=t;for(let t=0;t<e.textures.length;t++){let i=H.get(e.textures[t]);B.framebufferTextureLayer(B.FRAMEBUFFER,B.COLOR_ATTACHMENT0+t,i.__webglTexture,n,r)}}else if(e!==null&&n!==0){let t=H.get(e.texture);B.framebufferTexture2D(B.FRAMEBUFFER,B.COLOR_ATTACHMENT0,B.TEXTURE_2D,t.__webglTexture,n)}se=-1};function ra(e){let t=H.get(e);return(t.__readFormat!==e.format||t.__readType!==e.type)&&(t.__readFormat=e.format,t.__readType=e.type,t.__formatReadable=an.textureFormatReadable(e.format),t.__typeReadable=an.textureTypeReadable(e.type)),t}this.readRenderTargetPixels=function(e,t,n,r,i,a,o,s=0){if(!(e&&e.isWebGLRenderTarget)){on(`WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.`);return}let c=H.get(e).__webglFramebuffer;if(e.isWebGLCubeRenderTarget&&o!==void 0&&(c=c[o],Array.isArray(c)&&(c=c[0])),c){V.bindFramebuffer(B.FRAMEBUFFER,c);try{let o=e.textures[s],c=o.format,l=o.type;e.textures.length>1&&B.readBuffer(B.COLOR_ATTACHMENT0+s);let u=ra(o);if(u.__formatReadable===!1){on(`WebGLRenderer.readRenderTargetPixels: renderTarget is not in RGBA or implementation defined format.`);return}if(u.__typeReadable===!1){on(`WebGLRenderer.readRenderTargetPixels: renderTarget is not in UnsignedByteType or implementation defined type.`);return}t>=0&&t<=e.width-r&&n>=0&&n<=e.height-i&&B.readPixels(t,n,r,i,G.convert(c),G.convert(l),a)}finally{let e=F===null?null:H.get(F).__webglFramebuffer;V.bindFramebuffer(B.FRAMEBUFFER,e)}}},this.readRenderTargetPixelsAsync=async function(e,t,n,r,i,a,o,s=0){if(!(e&&e.isWebGLRenderTarget))throw Error(`THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.`);let c=H.get(e).__webglFramebuffer;if(e.isWebGLCubeRenderTarget&&o!==void 0&&(c=c[o],Array.isArray(c)&&(c=c[0])),c){if(t>=0&&t<=e.width-r&&n>=0&&n<=e.height-i){V.bindFramebuffer(B.FRAMEBUFFER,c);let o=e.textures[s],l=o.format,u=o.type;e.textures.length>1&&B.readBuffer(B.COLOR_ATTACHMENT0+s);let d=ra(o);if(d.__formatReadable===!1)throw Error(`THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in RGBA or implementation defined format.`);if(d.__typeReadable===!1)throw Error(`THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in UnsignedByteType or implementation defined type.`);let f=B.createBuffer();B.bindBuffer(B.PIXEL_PACK_BUFFER,f),B.bufferData(B.PIXEL_PACK_BUFFER,a.byteLength,B.STREAM_READ),B.readPixels(t,n,r,i,G.convert(l),G.convert(u),0),B.bindBuffer(B.PIXEL_PACK_BUFFER,null);let p=F===null?null:H.get(F).__webglFramebuffer;V.bindFramebuffer(B.FRAMEBUFFER,p);let m=B.fenceSync(B.SYNC_GPU_COMMANDS_COMPLETE,0);return B.flush(),await A(B,m,4),B.bindBuffer(B.PIXEL_PACK_BUFFER,f),B.getBufferSubData(B.PIXEL_PACK_BUFFER,0,a),B.bindBuffer(B.PIXEL_PACK_BUFFER,null),B.deleteBuffer(f),B.deleteSync(m),a}throw Error(`THREE.WebGLRenderer.readRenderTargetPixelsAsync: requested read bounds are out of range.`)}},this.copyFramebufferToTexture=function(e,t=null,n=0){let r=2**-n,i=Math.floor(e.image.width*r),a=Math.floor(e.image.height*r),o=t===null?0:t.x,s=t===null?0:t.y;U.setTexture2D(e,0),B.copyTexSubImage2D(B.TEXTURE_2D,n,0,0,o,s,i,a),V.unbindTexture()},this.copyTextureToTexture=function(e,t,n=null,r=null,i=0,a=0){let o,s,c,l,u,d,f,p,m,h=e.isCompressedTexture?e.mipmaps[a]:e.image;if(n!==null)o=n.max.x-n.min.x,s=n.max.y-n.min.y,c=n.isBox3?n.max.z-n.min.z:1,l=n.min.x,u=n.min.y,d=n.isBox3?n.min.z:0;else{let t=2**-i;o=Math.floor(h.width*t),s=Math.floor(h.height*t),c=e.isDataArrayTexture?h.depth:e.isData3DTexture?Math.floor(h.depth*t):1,d=u=l=0}r===null?m=p=f=0:(f=r.x,p=r.y,m=r.z);let g=G.convert(t.format),_=G.convert(t.type),v;t.isData3DTexture?(U.setTexture3D(t,0),v=B.TEXTURE_3D):t.isDataArrayTexture||t.isCompressedArrayTexture?(U.setTexture2DArray(t,0),v=B.TEXTURE_2D_ARRAY):(U.setTexture2D(t,0),v=B.TEXTURE_2D),V.activeTexture(B.TEXTURE0),V.pixelStorei(B.UNPACK_FLIP_Y_WEBGL,t.flipY),V.pixelStorei(B.UNPACK_PREMULTIPLY_ALPHA_WEBGL,t.premultiplyAlpha),V.pixelStorei(B.UNPACK_ALIGNMENT,t.unpackAlignment);let y=V.getParameter(B.UNPACK_ROW_LENGTH),b=V.getParameter(B.UNPACK_IMAGE_HEIGHT),x=V.getParameter(B.UNPACK_SKIP_PIXELS),S=V.getParameter(B.UNPACK_SKIP_ROWS),C=V.getParameter(B.UNPACK_SKIP_IMAGES);V.pixelStorei(B.UNPACK_ROW_LENGTH,h.width),V.pixelStorei(B.UNPACK_IMAGE_HEIGHT,h.height),V.pixelStorei(B.UNPACK_SKIP_PIXELS,l),V.pixelStorei(B.UNPACK_SKIP_ROWS,u),V.pixelStorei(B.UNPACK_SKIP_IMAGES,d);let w=e.isDataArrayTexture||e.isData3DTexture,T=t.isDataArrayTexture||t.isData3DTexture;if(e.isDepthTexture){let n=H.get(e),r=H.get(t),h=H.get(n.__renderTarget),g=H.get(r.__renderTarget);V.bindFramebuffer(B.READ_FRAMEBUFFER,h.__webglFramebuffer),V.bindFramebuffer(B.DRAW_FRAMEBUFFER,g.__webglFramebuffer);for(let n=0;n<c;n++)w&&(B.framebufferTextureLayer(B.READ_FRAMEBUFFER,B.COLOR_ATTACHMENT0,H.get(e).__webglTexture,i,d+n),B.framebufferTextureLayer(B.DRAW_FRAMEBUFFER,B.COLOR_ATTACHMENT0,H.get(t).__webglTexture,a,m+n)),B.blitFramebuffer(l,u,l+o,u+s,f,p,f+o,p+s,B.DEPTH_BUFFER_BIT,B.NEAREST);V.bindFramebuffer(B.READ_FRAMEBUFFER,null),V.bindFramebuffer(B.DRAW_FRAMEBUFFER,null)}else if(i!==0||e.isRenderTargetTexture||H.has(e)){let n=H.get(e),r=H.get(t);V.bindFramebuffer(B.READ_FRAMEBUFFER,ne),V.bindFramebuffer(B.DRAW_FRAMEBUFFER,re);for(let e=0;e<c;e++)w?B.framebufferTextureLayer(B.READ_FRAMEBUFFER,B.COLOR_ATTACHMENT0,n.__webglTexture,i,d+e):B.framebufferTexture2D(B.READ_FRAMEBUFFER,B.COLOR_ATTACHMENT0,B.TEXTURE_2D,n.__webglTexture,i),T?B.framebufferTextureLayer(B.DRAW_FRAMEBUFFER,B.COLOR_ATTACHMENT0,r.__webglTexture,a,m+e):B.framebufferTexture2D(B.DRAW_FRAMEBUFFER,B.COLOR_ATTACHMENT0,B.TEXTURE_2D,r.__webglTexture,a),i===0?T?B.copyTexSubImage3D(v,a,f,p,m+e,l,u,o,s):B.copyTexSubImage2D(v,a,f,p,l,u,o,s):B.blitFramebuffer(l,u,l+o,u+s,f,p,f+o,p+s,B.COLOR_BUFFER_BIT,B.NEAREST);V.bindFramebuffer(B.READ_FRAMEBUFFER,null),V.bindFramebuffer(B.DRAW_FRAMEBUFFER,null)}else T?e.isDataTexture||e.isData3DTexture?B.texSubImage3D(v,a,f,p,m,o,s,c,g,_,h.data):t.isCompressedArrayTexture?B.compressedTexSubImage3D(v,a,f,p,m,o,s,c,g,h.data):B.texSubImage3D(v,a,f,p,m,o,s,c,g,_,h):e.isDataTexture?B.texSubImage2D(B.TEXTURE_2D,a,f,p,o,s,g,_,h.data):e.isCompressedTexture?B.compressedTexSubImage2D(B.TEXTURE_2D,a,f,p,h.width,h.height,g,h.data):B.texSubImage2D(B.TEXTURE_2D,a,f,p,o,s,g,_,h);V.pixelStorei(B.UNPACK_ROW_LENGTH,y),V.pixelStorei(B.UNPACK_IMAGE_HEIGHT,b),V.pixelStorei(B.UNPACK_SKIP_PIXELS,x),V.pixelStorei(B.UNPACK_SKIP_ROWS,S),V.pixelStorei(B.UNPACK_SKIP_IMAGES,C),a===0&&t.generateMipmaps===!0&&t.mipmapsAutoUpdate===!0&&B.generateMipmap(v),V.unbindTexture()},this.initRenderTarget=function(e){H.get(e).__webglFramebuffer===void 0&&U.setupRenderTarget(e)},this.initTexture=function(e){e.isCubeTexture?U.setTextureCube(e,0):e.isData3DTexture?U.setTexture3D(e,0):e.isDataArrayTexture||e.isCompressedArrayTexture?U.setTexture2DArray(e,0):U.setTexture2D(e,0),V.unbindTexture()},this.resetState=function(){ie=0,ae=0,F=null,V.reset(),cr.reset()},typeof __THREE_DEVTOOLS__<`u`&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent(`observe`,{detail:this}))}get coordinateSystem(){return he}get outputColorSpace(){return this._outputColorSpace}set outputColorSpace(e){this._outputColorSpace=e;let t=this.getContext();t.drawingBufferColorSpace=at._getDrawingBufferColorSpace(e),t.unpackColorSpace=at._getUnpackColorSpace()}},ip=new WeakMap,ap=new WeakMap;function op(e,t,n){return e?ap.get(e)?.sample(t,n)??0:0}var sp=new WeakMap,cp=new WeakSet;function lp(e){let t={value:!1};return e.onBeforeRender=e=>{let n=e.getRenderTarget();t.value=n!==null&&cp.has(n)},t}function up(e){return e.uniforms.inkPass=lp(e),e}var dp=class{weights={value:new p(0,0,0,1)};road={value:new p(0,0,0,0)};bend={value:0};autumn;snow;constructor({forts:e,paths:t=[],backdrop:n}){let r=e.find(e=>e.id===1)?.courtyard,i=t.find(e=>e.id===`town-road`)?.points[0],a=i?.x??r?.min.x??0,o=r?.max.z,s=i?.z??t.find(e=>e.id===`pond-crossing`)?.points[0]?.z;if(o!==void 0&&s!==void 0&&s>o){let e=a+1,n=o;for(let r of t)if(r.leg===1)for(let t of r.points)t.x>a&&t.z>n&&t.z<s&&(e=t.x,n=t.z);let r=s;for(let e of t)if(e.leg===2)for(let t of e.points)r=Math.min(r,t.z);this.road.value.set(a,Math.max(a+1,e),o,Math.max(o+1,r)),this.bend.value=Math.max(0,Math.min(n-o,r-o-1))}this.autumn=e.find(e=>e.id===2)?.courtyard.max.z??30,this.snow=n.snow}springAt(e,t){let n=this.road.value;if(t>=n.w||n.z===n.w)return 0;let r=n.z+this.bend.value*G.smoothstep(e,n.x,n.y);return 1-G.smoothstep(t,r,n.w)}winterAt(e){return this.snow?G.smoothstep(e-2,this.snow.line,this.snow.full):0}autumnAt(e){return G.smoothstep(e,this.autumn,this.autumn+40)}track({x:e,y:t,z:n}){let r=this.winterAt(t),i=this.autumnAt(n),a=this.springAt(e,n),o=(1-r)*(1-i);return this.weights.value.set(o*a,o*(1-a),(1-r)*i,r)}},fp=class{fire=new p(0,0,0,0);steel=new p(0,0,0,0);bolts=Array.from({length:6},()=>new p);count={value:0};sync(e,t,n,r){if(this.fire.w=this.steel.w=0,e&&e.intensity>0){let t=e.distance/5;this.fire.set(e.position.x,e.position.y-.22*t,e.position.z,.69*t)}let i=0;if(t)for(let e of t){if(e.kind===`player`&&(e.anim===`chargeWindup`&&e.charge>.1&&this.steel.set(e.pos.x,e.pos.y+1,e.pos.z,2.25),!r?.size))break;if(e.ninjaClass===`sorcerer`&&e.castPhase===`charge`&&!e.hidden&&e.hp>0&&i<this.bolts.length){let t=r?.get(e.id);t&&this.bolts[i++].set(t.x,t.y,t.z,.45+.6*(e.castT??0))}}if(n&&i<this.bolts.length){for(let e of n)if(e.kind===`fireBolt`&&!e.stuck&&(this.bolts[i++].set(e.pos.x,e.pos.y,e.pos.z,.8),i===this.bolts.length))break}this.count.value=i}},pp=`
  varying vec2 st;
  uniform sampler2D pigment, depthMap, lamps;
  uniform vec2 planes,span,pixel;
  uniform vec4 lampBox,fire,steel,bolts[6];
  uniform int boltCount;
  uniform mat4 eye;
  bool inside(vec4 source,vec3 ray,float z){
    vec3 v=source.xyz-eye[3].xyz;
    float d=dot(v,ray)/dot(ray,ray);
    return source.w>0. && d>0. && d<z+source.w && distance(ray*d,v)<source.w;
  }
  vec4 source(vec2 uv){
    vec4 ink=texture2D(pigment,uv);
    vec3 c=ink.rgb;
    bool gold=c.r>.47 && c.g>.12 && c.r>1.07*c.g && c.g>1.75*c.b;
    bool spell=boltCount>0 && c.b>.12 && c.b>1.65*c.g && c.b>1.13*c.r && c.r>.025;
    // The heated core is pale gold. Exclude the orange hull, brass and
    // buckles, even on other tagged costumes behind the charging player.
    bool blade=steel.w>0. && abs(ink.a*255.-252.)<.55 && c.r>.8 && c.g>.63 && c.g>1.5*c.b;
    if(!gold && !spell && !blade) return vec4(0.);
    float depth=texture2D(depthMap,uv).r;
    float z=planes.x*planes.y/mix(planes.y,planes.x,depth);
    vec3 ray=mat3(eye)*vec3((uv-.5)*span,-1.);
    if(spell){
      for(int i=0;i<boltCount;i++) if(inside(bolts[i],ray,z)) return vec4(0.,0.,1.,0.);
    }
    if(blade && distance(eye[3].xyz+ray*z,steel.xyz)<steel.w) return vec4(0.,0.,0.,1.);
    if(gold){
      if(c.r>.72 && inside(fire,ray,z)) return vec4(0.,1.,0.,0.);
      vec3 p=eye[3].xyz+ray*z;
      vec2 at=(p.xz-lampBox.xy)*lampBox.zw;
      vec4 f=textureLod(lamps,at,0.);
      // Lanterns peak at .82–.87. Reject the shoulder of a brighter hearth
      // where firelit wood can have the same colour, flux and height.
      if(f.b>.73 && f.b<.88 && abs(127.5*f.a-10.-p.y)<.56 && c.r>2.8*c.b){
        vec2 stepUV=1.25*lampBox.zw;
        vec2 x=vec2(stepUV.x,0.),y=vec2(0.,stepUV.y);
        float peak=max(max(textureLod(lamps,at+x,0.).b,textureLod(lamps,at-x,0.).b),
                       max(textureLod(lamps,at+y,0.).b,textureLod(lamps,at-y,0.).b));
        if(peak<f.b+.036) return vec4(1.,0.,0.,0.);
      }
    }
    return vec4(0.);
  }
  void main(){
    vec4 sum=vec4(0.);
    for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) sum+=source(st+2.*vec2(i,j)*pixel);
    gl_FragColor=min(sum*vec4(.45,.72,.62,1.),vec4(1.));
  }`,mp=`
  varying vec2 st;
  uniform sampler2D seeds;
  void main(){
    vec2 size=vec2(textureSize(seeds,0));
    float stepSize=max(1.,size.y/27.);
    float lod=log2(stepSize);
    vec3 glow=vec3(0.);
    float mass=0.;
    for(int i=-4;i<=4;i++) for(int j=-4;j<=4;j++){
      vec2 offset=vec2(i,j);
      float w=exp(-.205*dot(offset,offset));
      vec2 uv=st+offset*stepSize/size;
      if(all(lessThan(abs(uv-.5),vec2(.5)))) glow+=w*textureLod(seeds,uv,lod).rgb;
      mass+=w;
    }
    // Steel throws a much shorter glint than the firelight.
    float steel=0.;
    for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
      vec2 uv=st+vec2(i,j)*(.45*stepSize)/size;
      steel+=textureLod(seeds,uv,max(.5,lod-1.)).a;
    }
    gl_FragColor=sqrt(vec4(glow/mass,steel/9.));
  }`,hp=class{target=new v(1,1,{depthBuffer:!1});wash;scene;eye={value:new m};constructor(e,t){let n=t.material,{pigment:r,depthMap:i,pixel:a,span:o,planes:s}=n.uniforms,{fire:c,steel:l,bolts:u,count:d}=e.emitters;this.scene=new ar(t.geometry,new O({vertexShader:n.vertexShader,fragmentShader:pp,depthTest:!1,depthWrite:!1,uniforms:{pigment:r,depthMap:i,pixel:a,span:o,planes:s,eye:this.eye,fire:{value:c},steel:{value:l},bolts:{value:u},boltCount:d,lamps:{value:e.field},lampBox:{value:e.bounds}}})),this.scene.frustumCulled=!1,this.target.texture.generateMipmaps=!0,this.target.texture.minFilter=ln,this.wash={target:new v(1,1,{depthBuffer:!1}),scene:new ar(t.geometry,new O({vertexShader:n.vertexShader,fragmentShader:mp,depthTest:!1,depthWrite:!1,uniforms:{seeds:{value:this.target.texture}}}))},this.wash.scene.frustumCulled=!1,n.uniforms.halo={value:this.wash.target.texture},n.uniforms.haloGain={value:1.48},n.fragmentShader=`uniform sampler2D halo; uniform float haloGain;
`+n.fragmentShader.replace(`if (stormWeight>0.)`,`float flake=0.; if (stormWeight>0.)`).replace(`stormWeight*max(fall.x,max(fall.y,fall.z))`,`(flake=$&)`).replace(`gl_FragColor = vec4(max(color`,`
      // Light around the mark, never a blur of the mark itself. Keep the
      // deepest soot, red dyes, warnings, pale sky and snow out of the spill.
      if(newLook && !keepRed && !keepPaper && code==255. && !hasGhost &&
         z<.9*planes.y){
        float pale=min(color.r,min(color.g,color.b));
        float value=max(color.r,max(color.g,color.b));
        vec4 h=texture2D(halo,st);
        h*=h;
        vec3 glow=vec3(1.,.425,.069)*h.r*3.7+vec3(1.,.24,.026)*h.g*6.
          +vec3(.4,.092,1.)*h.b*10.+vec3(1.,.75,.31)*h.a*4.;
        float room=smoothstep(.027,.054,value)*min(1.,.22+4.*value)
          *(1.-smoothstep(.22,.41,pale));
        // Ease up to the protected red threshold on amber wood. A binary
        // cutoff here would turn its grain into a field of orange dots.
        float red=max(base.r/max(.005,max(base.g,base.b)),color.r/max(.005,max(color.g,color.b)));
        float amber=smoothstep(.13,.24,base.g)*smoothstep(.48,.78,base.r);
        room*=(1.-smoothstep(2.1+.69*amber,3.,red))*(1.-smoothstep(0.,.25,flake));
        float pink=smoothstep(.05,.15,base.r-base.g)*smoothstep(.54,.85,base.b/max(.01,base.g));
        room*=1.-pink*smoothstep(.1,.33,base.r);
        color+=(1.-exp(-glow*haloGain))*room*(1.-smoothstep(.18,.86,line));
      }
      $&`)}resize(e,t){this.target.setSize(Math.ceil(e/6),Math.ceil(t/6)),this.wash.target.setSize(Math.ceil(e/12),Math.ceil(t/12))}render(e,t,n){this.eye.value=t.matrixWorld,e.setRenderTarget(this.target),e.render(this.scene,n),e.setRenderTarget(this.wash.target),e.render(this.wash.scene,n)}dispose(){this.scene.material.dispose(),this.target.dispose(),this.wash.scene.material.dispose(),this.wash.target.dispose()}};function gp(e,t,n){let{originX:r,originZ:i,cols:a,rows:o,cellSize:s}=e.terrain,c=Math.min(4,4096/(s*Math.max(a,o))),l=Math.ceil(a*s*c),u=Math.ceil(o*s*c);n.set(r,i,c/l,c/u);let d=new Uint8Array(l*u*4);function f(e,t,n,a,o,s=0){let f=(e-r)*c-.5,p=(t-i)*c-.5,m=Math.max(1.35,n*c);for(let e=Math.max(0,Math.ceil(p-m));e<=Math.min(u-1,p+m);e++)for(let t=Math.max(0,Math.ceil(f-m));t<=Math.min(l-1,f+m);t++){let n=1-((t-f)**2+(e-p)**2)/(m*m),r=(e*l+t)*4+a,i=255*o*n*n;n>0&&i>d[r]&&(a!==3||d[r-1]===0)&&(d[r]=Math.min(255,i),a===2&&(d[r+1]=G.clamp(Math.round(s*2+20),0,255)))}}for(let{kind:n,pos:r,scale:i,tag:a}of e.decor){let{x:e,y:o,z:s}=r,c=n===`campfire`,l=n===`lantern`||n===`stoneLantern`,u=n===`pine`||n===`maple`||n===`blossom`;if(!c&&!l&&!u&&n!==`rock`&&n!==`bamboo`)continue;let d=G.clamp(i*(u?1.3:n===`bamboo`?.31:.91),.3,2.6);f(e,s,d,0,1);let p=Math.min(9,(u?6:l?3.7:1.6)*i);for(let n=0;n<p;n+=.48*d)f(e-n*t.x,s-n*t.z,d*(.63+.6*n/p),1,.87*(1-n/p));u&&f(e-4*t.x,s-4*t.z,3*d,1,.72),(c||l&&a!==`forest-lantern`&&a!==`forest-lantern-dark`&&a!==`ronin`)&&f(e,s,c?6:3.6,2,c?1:.82,o+(c?.65:1.59*i))}for(let{tag:n,box:{min:r,max:i}}of e.solids){if(n===`wood-bridge-lamp`){f((r.x+i.x)*.5,(r.z+i.z)*.5,3.6,2,.82,i.y-.49);continue}let e=n===`haka`||n===`mourners-grave`||n===`mourners-headstone`;if(n!==`cemetery-lantern`&&n!==`toro`&&n!==`trunk`&&!e)continue;let a=(r.x+i.x)*.5,o=(r.z+i.z)*.5;if(f(a,o,G.clamp(Math.max(i.x-r.x,i.z-r.z),.65,2.5),0,1),e){let e=G.clamp((i.y-r.y-.4)/Math.max(.2,t.y),.6,3.4);for(let n=0;n<e;n+=.18)f(a-n*t.x,o-n*t.z,.42+.14*n,1,.94*(1-n/e))}(n===`cemetery-lantern`||n===`toro`)&&f(a,o,3.45,2,.87,r.y+1.25)}for(let t of e.rivers)for(let e=1;e<t.points.length;e++){let n=t.points[e-1],r=t.points[e],i=Math.ceil(Math.hypot(r.x-n.x,r.y-n.y));for(let a=0;a<i;a++){let o=a/i,s=G.lerp(t.widths[e-1],t.widths[e],o)*.5+4;f(n.x+(r.x-n.x)*o,n.y+(r.y-n.y)*o,s,3,1)}}let p=new me(d,l,u);return p.generateMipmaps=!0,p}var _p=40,em=12;function tm(e,t){if(!e.terrain)return;let n=e.terrain.paint?.includes(5);if(!e.rivers?.length&&!n)return;let{originX:r,originZ:i,cols:a,rows:o,cellSize:s,heights:c}=e.terrain,l=Math.max(.6,a*s/1024,o*s/2560),u=Math.ceil(a*s/l),d=Math.ceil(o*s/l),f=Math.max(8,u*l/92,d*l/190),m=Math.ceil(u*l/f)+1,h=Math.ceil(d*l/f)+1,g=new Uint8Array(u*d*4),_=new Float32Array(m*h).fill(-1/0),v=new Float32Array(m*h).fill(1/0),y=new Int32Array(m*h);function b(e,n,r,i){let a=4*(n*u+e);if(i<=g[a+2])return;let o=G.clamp(Math.round((r+64)*256),0,65535);if(g[a]=o>>8,g[a+1]=o&255,g[a+2]=i,g[a+3]=255,!t)return;let s=(e+.5)*l/f,c=(n+.5)*l/f;for(let t=0;t<4;t++){let a=Math.floor(s)+(t&1),o=Math.floor(c)+(t>>1),l=o*m+a,d=(a-s)**2+(o-c)**2+(i===255?0:.15);d<v[l]&&(v[l]=d,_[l]=r,y[l]=n*u+e)}}for(let t of e.rivers??[])for(let e=1;e<t.points.length;e++){let n=t.points[e-1],a=t.points[e],o=a.x-n.x,s=a.y-n.y,c=Math.hypot(o,s);if(!c)continue;let f=t.widths[e-1]/2,p=t.widths[e]/2,m=t.surfaceY[e-1],h=t.surfaceY[e],g=Math.max(f,p)+2,_=Math.max(0,Math.floor((Math.min(n.x,a.x)-g-r)/l)),v=Math.min(u-1,Math.ceil((Math.max(n.x,a.x)+g-r)/l)),y=Math.max(0,Math.floor((Math.min(n.y,a.y)-g-i)/l)),x=Math.min(d-1,Math.ceil((Math.max(n.y,a.y)+g-i)/l));for(let e=y;e<=x;e++)for(let t=_;t<=v;t++){let a=r+(t+.5)*l-n.x,u=i+(e+.5)*l-n.y,d=G.clamp((a*o+u*s)/(c*c),0,1),g=Math.sqrt((a-d*o)**2+(u-d*s)**2)-f-d*(p-f);g>=1.7||b(t,e,m+d*(h-m),Math.round(255*(1-G.smoothstep(g,.05,1.7))))}}function x(e,t){return Math.min(o-1,Math.round((t+.5)*l/s))*a+Math.min(a-1,Math.round((e+.5)*l/s))}if(n)for(let t=0;t<d;t++)for(let n=0;n<u;n++){let r=x(n,t);e.terrain.paint[r]===5&&b(n,t,c[r],95)}let S=new me(g,u,d);S.minFilter=S.magFilter=_t,S.needsUpdate=!0;let C=new p(r,i,1/(u*l),1/(d*l));if(!t)return{shore:S,bounds:C,spacing:f,atlas:void 0};let w=new Float32Array(u*d),T=new Uint32Array(u*d);for(let e=0;e<d;e++)for(let t=0;t<u;t++){let n=e*u+t;w[n]=c[x(t,e)]??0,T[n]=3425867}function E(e,t,n,a,o,s,c=0){let f=(e-r)/l,p=(t-i)/l,m=Math.max(.72,a/l),h=Math.max(.72,o/l);for(let e=Math.max(0,Math.floor(p-h));e<Math.min(d,p+h);e++)for(let t=Math.max(0,Math.floor(f-m));t<Math.min(u,f+m);t++){let r=c?((t+.5-f)/m)**2+((e+.5-p)/h)**2:0;if(r>1)continue;let i=e*u+t,a=n-c*r;a>w[i]&&(w[i]=a,T[i]=s)}}for(let{box:{min:t,max:n},material:r,tag:i}of e.solids)i?.includes(`bridge`)||r===`vine`||E((t.x+n.x)/2,(t.z+n.z)/2,n.y,(n.x-t.x)/2,(n.z-t.z)/2,r===`roof`?1121579:r===`wood`?2563356:r===`plaster`?0xa7b8bd:3621971);for(let{pos:t,kind:n,scale:r}of e.decor){if(n!==`maple`&&n!==`pine`&&n!==`blossom`&&n!==`bamboo`)continue;let e=(n===`bamboo`?.45:n===`pine`?1.6:2.6)*r;E(t.x,t.z,t.y+(n===`pine`?10:7)*r,e,e,n===`blossom`?9850967:n===`maple`?8794901:1125413,3*r)}let D=m*42,O=new Uint8Array(D*h*em*4);for(let e=0;e<_.length;e++){if(!Number.isFinite(_[e]))continue;let t=e%m,n=Math.floor(e/m),r=_[e]+.16,i=(y[e]%u+.5)*l,a=(Math.floor(y[e]/u)+.5)*l;for(let e=-1;e<=_p;e++){let o=(e+_p)%_p*2*Math.PI/_p,s=Math.cos(o),c=Math.sin(o),f=0,p=(r,i)=>{for(;f<r;){let r=4*((n*em+f++)*D+t*42+e+1);O[r]=i>>16,O[r+1]=i>>8&255,O[r+2]=i&255,O[r+3]=255}};for(let e=1.5;e<54&&f<em;e+=.68+e*.065){let t=Math.floor((i+s*e)/l),n=Math.floor((a+c*e)/l);if(t<0||n<0||t>=u||n>=d)break;let o=n*u+t;p(Math.min(em,Math.round((w[o]-r)*em/e)),T[o])}p(em,0xb5cfe3)}}let k=new me(O,D,h*em);return k.minFilter=k.magFilter=_t,k.needsUpdate=!0,{shore:S,bounds:C,spacing:f,atlas:k}}function nm(e,t){let n=Math.hypot(t.x,t.z);if(!e.length||n<.1||t.y<=0)return;let r=t.x/n,i=t.z/n,a=t.y/n,o=new m().set(i,0,-r,0,-r*a,1,-i*a,0,r,0,i,0,0,0,0,1),s=new L,c=new gn,l=new gn;for(let t=0;t<e.length;t+=4)l.expandByPoint(s.fromArray(e,t)),c.expandByPoint(s.applyMatrix4(o));c.expandByScalar(3),c.max.y+=13;let u=c.getSize(new L),d=Math.min(768,Math.ceil(u.x*4)),f=Math.min(512,Math.ceil(u.y*3)),p=new Uint8Array(2*d*f);o.setPosition(-c.min.x,-c.min.y,-c.min.z),o.premultiply(new m().makeScale(1/u.x,1/u.y,1/u.z));for(let t=0;t<e.length;t+=4){s.fromArray(e,t).applyMatrix4(o);let n=e[t+3],a=6.6+5.8*(n*17.3%1),c=(i*(97.1*n%1-.5)-r*(43.2*n%1-.5))*1.55,l=s.y*f-.5,m=a*f/u.y;for(let e=Math.ceil(l);e<=l+m;e++){let t=(e-l)/m,r=(s.x+c*t/u.x)*d-.5,i=t**6,a=Math.max(1.2,(.33+.1*n+.94*i)*d/u.x);for(let t=Math.max(0,Math.ceil(r-a));t<d&&t<=r+a;t++){let o=2*(e*d+t),c=(1-((t-r)/a)**2)**2*(.038+.052*n+.2*i),l=p[o+1]/255,u=l+c*(1-l),f=l?p[o]/(255*l):s.z;p[o]=Math.round(255*(f*l+c*(s.z-l*Math.min(s.z,f)))),p[o+1]=Math.round(255*u)}}}let h=new me(p,d,f,P);return h.minFilter=h.magFilter=_t,h.needsUpdate=!0,{texture:h,projection:o,range:u.z,bounds:l.expandByScalar(85)}}function rm(){let e=new Uint8Array(524288),t=new o(781);for(let n=0;n<6;n++)for(let r=0;r<12;r++){let i=(r+t.range(-.38,.38))*512/12,a=(n+t.range(-.39,.39))*512/6,o=t.range(-.58,.58),s=t.range(37,69),c=t.range(6,14);for(let n=-Math.ceil(s);n<=s;n++){let r=n/s,l=c*Math.sqrt(Math.max(0,1-r*r)),u=i+n*o+1.5*Math.sin(n*.18+i)+t.range(-1,1);for(let i=-22;i<=22;i++){let o=2*((Math.round(a+n)&511)*512+(Math.round(u+i)&511)),s=Math.abs(i)+t.range(-1.6,1.6)+Math.sin(.76*i+a),c=1-G.smoothstep(s,l*.34,l+2),d=Math.abs(i-l-4)<1.4&&Math.abs(r)<.7?.42:0;e[o]=Math.max(e[o],Math.round(255*Math.max(c,d)))}}}for(let n=0;n<420;n++)e[2*t.int(0,262143)+1]=t.int(90,255);let n=new me(e,512,512,P);return n.wrapS=n.wrapT=dr,n.magFilter=n.minFilter=_t,n.needsUpdate=!0,n}function im(e,t,n){if(!e.length&&!t?.length)return;let r=new gn,i=new L;for(let t of e)r.union(t.box);if(t)for(let e=0;e<t.length;e+=4)r.expandByPoint(i.fromArray(t,e));r.expandByScalar(26);let a=r.getSize(i),o=Math.min(4,4096/Math.max(a.x,a.z)),s=Math.ceil(a.x*o),c=Math.ceil(a.z*o),l=new Uint8Array(2*s*c);function u(e,t,i,a,c){let u=(e-r.min.x)*o,d=(t-r.min.z)*o,f=i*o;for(let e=Math.ceil(d-f);e<=d+f;e++)for(let t=Math.ceil(u-f);t<=u+f;t++){let n=2*(e*s+t),r=((t-u)**2+(e-d)**2)/(f*f);l[n]=Math.max(l[n],Math.round(255*(1-G.smoothstep(r,.18,1))))}for(let e=0;e<a;e+=.6/o){let t=u-e*n.x*o,r=d-e*n.z*o,i=Math.max(1.18,c*o*(1-.4*e/a));for(let n=Math.ceil(r-i);n<=r+i;n++)for(let o=Math.ceil(t-i);o<=t+i;o++){let c=2*(n*s+o)+1,u=1-((o-t)**2+(n-r)**2)/(i*i);u>0&&(l[c]=Math.max(l[c],Math.round(255*u*(1-(e/a)**3))))}}}for(let{box:{min:t,max:r},bamboo:i}of e)u((t.x+r.x)/2,(t.z+r.z)/2,i?8:12,Math.min(21,Math.max(6,(r.y-t.y)/Math.max(.2,n.y))),Math.max(.22,(r.x-t.x)*.56));if(t)for(let e=0;e<t.length;e+=4)u(t[e],t[e+2],3,0,0);let d=new me(l,s,c,P);d.minFilter=d.magFilter=_t,d.needsUpdate=!0;let f=new L(n.z,0,-n.x).normalize(),m=new L().crossVectors(n,f);return{floor:d,holes:rm(),cross:f,up:m,bounds:new p(r.min.x,r.min.z,o/s,o/c)}}var am=`
  uniform sampler2D crowns,apertures;
  uniform vec4 canopyBox;
  uniform vec3 sunAcross,sunUp;
  uniform mat4 lightToWorld;
  uniform float lightStrength;
  vec2 openingUV(vec3 p){
    return vec2(dot(p,sunAcross),dot(p,sunUp))/44.;
  }
  vec2 standUV(vec3 p){return (p.xz-canopyBox.xy)*canopyBox.zw;}
  // Metres perpendicular to sunlight. Stagger two live cells in every
  // five so neighbouring rows leave stretches of unlit ink between them.
  const float spacing=3.75;
  const vec2 phase=vec2(0.,-.25);
  vec3 sunHole(vec2 point){
    vec2 cell=floor((point-phase)/spacing+.5);
    vec2 key=mod(cell,97.);
    float seed=mod(dot(key,vec2(17.,31.))+key.x*key.y,97.);
    vec3 jitter=fract((seed*seed+seed*vec3(11.,37.,71.))/97.);
    vec2 center=phase+cell*spacing+(jitter.xy-.5)*1.36;
    float radius=mix(.22,.43,jitter.z);
    return vec3(center,mod(dot(cell,vec2(2.,3.)),5.)<2.?radius:0.);
  }
`,om=`
  const vec4 openings[42]=vec4[42](
    vec4(64.72,12.81,-426.76,.19), vec4(63.96,11.86,-425.78,.14),
    vec4(64.43,12.07,-427.10,.13), vec4(61.05,12.03,-425.57,.19),
    vec4(59.82,12.21,-425.59,.21), vec4(60.18,12.80,-426.81,.14),

    vec4(56.35,6.81,-187.33,.14), vec4(55.11,6.58,-186.76,.18),
    vec4(54.15,6.55,-187.70,.13), vec4(52.54,6.72,-187.55,.18),
    vec4(52.09,7.44,-187.22,.15),

    vec4(-27.55,24.17,-11.68,.16), vec4(-28.07,23.40,-11.97,.22),
    vec4(-28.69,23.02,-11.11,.13), vec4(-30.80,23.48,-10.68,.17),
    vec4(-32.35,23.29,-10.63,.20), vec4(-32.04,24.12,-11.51,.14),

    // Three narrower breaks above the bamboo road, fanning toward the verge.
    vec4(64.51,10.98,-425.23,.21), vec4(63.96,11.29,-424.64,.16),
    vec4(63.26,11.67,-424.09,.23),

    // Maple fork and the two breaks beside the spray.
    vec4(51.2,31.7,247.8,.18),vec4(50.3,32.4,244.1,.23),
    vec4(53.4,31.5,242.9,.16),vec4(52.6,32.8,249.2,.24),
    vec4(50.7,31.1,251.3,.15),vec4(54.6,31.9,245.3,.17),
    vec4(60.1,32.6,258.1,.22),vec4(65.4,31.8,260.7,.19),

    // Snowy cane path, then the sparse eastern edge of the graves.
    vec4(18.0,70.6,567.8,.18),vec4(21.6,70.9,569.3,.19),
    vec4(19.8,70.0,568.8,.15),vec4(15.1,70.7,566.5,.22),
    vec4(13.8,69.9,568.3,.17),vec4(16.4,71.4,570.6,.22),
    vec4(107.1,64.6,556.0,.19),vec4(110.6,64.1,554.4,.24),

    // Behind the King's threshold, clear of the open span.
    vec4(14.9,8.2,-144.5,.24),vec4(13.2,7.8,-146.3,.19),
    vec4(12.7,8.6,-143.2,.15),
    // Winter gate and first court.
    vec4(29.4,82.2,793.8,.19),vec4(32.8,81.9,793.6,.23),
    vec4(30.2,82.7,796.5,.14)
  );
  float brushLight(vec3 eye,vec3 ray,float depth,float strength,out float openAir,out float maplePool){
    openAir=0.;
    maplePool=0.;
    // Disjoint culling volumes. Fade the outer shell before switching
    // groups, especially between the cherry approach and the gate.
    int first=distance(eye,openings[0].xyz)<48.?0:
              distance(eye,openings[6].xyz)<28.?6:
              distance(eye,openings[11].xyz)<48.?11:
              distance(eye,openings[20].xyz)<40.?20:
              distance(eye,openings[28].xyz)<38.?28:
              distance(eye,openings[34].xyz)<32.?34:
              distance(eye,openings[36].xyz)<28.?36:
              distance(eye,openings[39].xyz)<32.?39:-1;
    if(first<0 || depth<=1.25) return 0.;
    bool cherry=first==6;
    float reach=cherry || first==36?28.:first==20?40.:first==28?38.:first>=34?32.:48.;
    float fade=1.-smoothstep(reach-8.,reach,distance(eye,openings[first].xyz));
    vec2 v=44.*openingUV(ray);
    float speed=length(v);
    vec2 direction=v/max(speed,.001);
    vec3 sun=cross(sunAcross,sunUp);
    vec3 lateral=sunAcross,vertical=sunUp;
    float forward=dot(ray,sun);
    float best=0.;
    int count=first==0?9:cherry?5:6;
    if(first>=20) count=first==20?8:first==28?6:first==34?2:3;
    for(int i=0;i<count;i++){
      // Morning light crosses the bamboo road from +X, camera left
      // when facing north. Only the last three gaps use this axis.
      if(first==0 && i==6){
        sun=normalize(vec3(.78,.60,.16));
        forward=dot(ray,sun);
        lateral=normalize(cross(vec3(0.,1.,0.),sun));
        vertical=cross(sun,lateral);
        v=vec2(dot(ray,lateral),dot(ray,vertical));
        speed=length(v);
        direction=v/max(speed,.001);
      }
      if(speed<.075) continue;
      vec4 hole=openings[first==0 && i>=6?17+i-6:first+i];
      vec3 offset=hole.xyz-eye;
      vec2 delta=vec2(dot(offset,lateral),dot(offset,vertical));
      float radius=hole.w*mix(1.,1.34,strength);
      if(first==20 && i<6 && depth<24.){
        // The same opening widens into a pool on the maple litter.
        float gap=length(delta-v*depth);
        maplePool=max(maplePool,fade*(1.-smoothstep(18.,24.,depth))
          *(1.-smoothstep(radius,2.6*radius,gap)));
      }
      float across=dot(delta,vec2(-direction.y,direction.x))/radius;
      if(abs(across)>1.4) continue;
      float t=dot(delta,direction)/speed;
      bool aerial=first==11 || i>=6;
      if(first>=20) aerial=true;
      if(aerial && depth<=t) continue;
      float axial=t*forward-dot(offset,sun);
      // Feather the lower end in world height at the closest ray hit.
      // These gains scale linear emission, before the display transfer.
      float lift=smoothstep(-1.8,0.,eye.y+ray.y*t-hole.y);
      float emission=cherry?mix(.05,.32,lift*lift):mix(.065,.72,smoothstep(-1.25,-.32,eye.y+ray.y*t-hole.y));
      if(first>=20){
        // Waterfall spray and gate dust catch a shorter, softer cut.
        bool spray=first==20 && i>=6;
        emission*=spray?.58:first==34?.42:first>=36?.54:.96;
        // Begin above the low trunk forks, not partway across the cliff.
        if(spray) emission*=smoothstep(.1,2.5,axial);
        if(first>=34 || spray) emission*=1.-smoothstep(1.,4.5,abs(axial));
      }
      float foreground=cherry?smoothstep(1.4,4.2,t):smoothstep(1.25,2.60,t);
      float envelope=(1.-smoothstep(1.8,7.8,abs(axial)))
        *emission*foreground*(1.-smoothstep(13.,18.,t))
        *smoothstep(.22,.95,length(delta));
      // Fade as the front of the cylinder intersects a rock or trunk.
      float chord=min(.85,radius/speed);
      envelope*=smoothstep(-chord,chord+.12,depth-t);
      if(envelope<=0.) continue;
      float d=abs(across);
      float core=1.-smoothstep(.08,.68,d);
      float rim=1.-smoothstep(.35,1.19,d);
      float fibre=sin(across*19.+.34*sin(axial*4.)+hole.y);
      float split=1.-smoothstep(.025,.125,abs(d-1.16));
      float streak=.54*core+.31*rim+(.09*rim+.13*split)*(.5+.5*fibre);
      float beam=fade*envelope*streak*smoothstep(.075,.19,speed);
      best=max(best,beam);
      // Evaluate clearance per shaft before taking the maximum. A clear
      // distant shaft cannot grant another one passage through a trunk.
      if(aerial){
        float clearance=smoothstep(chord+.5,chord+3.5,depth-t);
        openAir=max(openAir,beam*clearance*smoothstep(7.,11.,depth));
      }
    }
    return best;
  }
`,sm=`rn-look-tier-fallback`,cm=864e5,lm=1e4,um=3e3,dm=5,fm=28,pm=e=>e.has(`tier`)||e.has(`look`);function mm(){try{return typeof localStorage<`u`?localStorage:null}catch{return null}}function hm(e,t=mm(),n=Date.now()){if(!t||pm(e))return null;try{let e=t.getItem(sm);if(e===null)return null;try{let t=JSON.parse(e);if(t?.tier===`medium`&&typeof t.until==`number`&&n<t.until)return`medium`}catch{}t.removeItem(sm)}catch{}return null}function gm(e,t=mm(),n=Date.now()){if(!t||pm(e))return!1;try{return t.setItem(sm,JSON.stringify({tier:`medium`,until:n+cm})),!0}catch{return!1}}function _m(e){let t=e.phone||e.activeTier!==`high`||pm(e.query),n=0,r=[],i=0,a=0;return{sample(o,s){return t?!1:s?n<lm?(n+=o,!1):(r.push(o),(i+=o)<um||(a=function(e){let t=[...e].sort((e,t)=>e-t),n=t.length>>1;return t.length%2?t[n]:(t[n-1]+t[n])/2}(r)>fm?a+1:0,r=[],i=0,a<dm)?!1:(t=!0,gm(e.query,e.storage,e.nowMs()))):(r=[],i=a=0,!1)}}}function eh(e,t=!1,n=mm(),r=Date.now()){let i=t?`low`:e.get(`tier`)??hm(e,n,r)??`high`,a=e.get(`fx`)?.split(`,`),o=t=>e.get(`look`)!==`today`&&(i!==`low`||t===`grade`)&&(!a||a.includes(t));return{env:o(`env`),pbr:o(`pbr`),grade:o(`grade`),ssao:o(`ssao`),contact:o(`contact`),fog:o(`fog`),shafts:o(`shafts`),lights:o(`lights`),medium:i===`medium`,probes:i===`high`&&o(`probes`),ssr:i===`high`&&o(`ssr`),sss:i===`high`&&o(`sss`),taa:i===`high`&&o(`taa`),bloom:i===`high`&&o(`bloom`)}}async function th(e,t,n){n.throwIfAborted();let r=new Worker(new URL(new URL(`surface.worker-Dj_T89QC.js`,import.meta.url).href,``+import.meta.url),{type:`module`}),i;try{return await new Promise((a,o)=>{i=()=>o(n.reason),n.addEventListener(`abort`,i),r.onerror=r.onmessageerror=()=>o(Error(`Surface worker failed`)),r.onmessage=({data:e})=>{e instanceof ArrayBuffer&&e.byteLength===t?a(e):o(Error(`Invalid surface atlas`))},r.postMessage(e)})}finally{n.removeEventListener(`abort`,i),r.terminate()}}async function nh(e,t,n){let r=new URL(`../look/`,import.meta.url).href,i=await fetch(r+e+`.bin`,{signal:n});if(!i.ok||!i.body)throw Error(`Missing look asset `+e);if(e===`surfaces`)return th(await i.blob(),t,n);let a=i.body.pipeThrough(new DecompressionStream(`gzip`),{signal:n}).getReader(),o=new Uint8Array(t),s=0;for(;;){let{done:n,value:r}=await a.read();if(n)break;if(s+r.length>t)throw Error(`Oversized `+e);o.set(r,s),s+=r.length}if(s!==t)throw Error(`Truncated `+e);return o.buffer}var rh=class{fx;enabled={value:!0};epoch=0;removePreview;sky;maps;lut;mood=new L;sun=new L;strength;emitters;constructor(e,t=!0){this.fx=e,this.strength={value:t?5:3},e.bloom&&(this.emitters=new fp)}canopy;lightForest(e,t,n){this.fx.shafts&&(this.canopy?.floor.dispose(),this.canopy?.holes.dispose(),this.canopy=im(t,n,this.sun),this.canopy&&(e.initTexture(this.canopy.floor),e.initTexture(this.canopy.holes)))}daylight;level;bodies(e){if(!this.fx.contact)return;let t=0;if(e){for(let n of e)if(!(!n.grounded||(n.presence??1)<=0||n.hp<=0)&&!(n.kind!==`player`&&this.light&&(this.light.target.position.x-n.pos.x)**2+(this.light.target.position.z-n.pos.z)**2>196)&&(this.feet[t++].set(n.pos.x,n.pos.y,n.pos.z,n.presence??1),t===4))break}for(;t<4;)this.feet[t++].w=0}field;banks;grove;plant(e,t){this.fx.shafts&&(this.grove?.texture.dispose(),this.grove=nm(t,this.sun),this.grove&&e.initTexture(this.grove.texture))}bounds=new p;feet=Array.from({length:4},()=>new p(0,0,0,0));light;grave={value:0};async load(e,t,n){let[r,i,a]=await Promise.all([this.fx.env&&nh(`sky`,196608,t),this.fx.pbr&&nh(`surfaces`,8388608,t),this.fx.grade&&nh(`grade`,32**3*16,t)]);this.level=await n,this.daylight=new dp(this.level),t.throwIfAborted(),this.sun.copy(this.level.backdrop.sunDir).normalize(),(this.fx.probes||this.fx.ssr)&&(this.banks=tm(this.level,this.fx.probes),this.banks&&(e.initTexture(this.banks.shore),this.banks.atlas&&e.initTexture(this.banks.atlas))),(this.fx.lights||this.fx.contact||this.fx.pbr||this.fx.bloom)&&this.level.terrain&&(this.field=gp(this.level,this.sun,this.bounds)),r&&(this.sky=new ir(new Uint16Array(r),64,32,12),this.sky.type=C,this.sky.wrapS=dr),i&&(this.maps=new ir(new Uint8Array(i),512,512,8),this.maps.wrapS=this.maps.wrapT=dr,this.maps.generateMipmaps=!0),a&&(this.lut=new f(new Uint8Array(a),32,32,128));for(let t of[this.sky,this.maps,this.lut,this.field])t&&(t.minFilter=t.generateMipmaps?ln:_t,t.magFilter=_t,t.needsUpdate=!0,e.initTexture(t))}track({x:e,y:t,z:n}){let{forts:r}=this.level,i=r.find(e=>e.id===2)?.courtyard,a=r.find(e=>e.id===3)?.courtyard;this.grave.value=a?1-G.smoothstep(Math.hypot(e-(a.max.x+a.min.x)/2,n-(a.max.z+a.min.z)/2),20,60):0;let o=this.daylight.winterAt(t),s=this.daylight.autumn;o>0?this.mood.set(1,3,o):n>s?this.mood.set(0,1,this.daylight.autumnAt(n)):this.mood.set(i?2:0,0,G.smoothstep(n,s-150,s-65))}dispose(){this.removePreview?.(),this.removePreview=void 0,J===this&&(J=void 0),this.canopy?.floor.dispose(),this.canopy?.holes.dispose(),this.banks?.shore.dispose(),this.banks?.atlas?.dispose(),this.grove?.texture.dispose(),this.field?.dispose(),this.sky?.dispose(),this.maps?.dispose(),this.lut?.dispose()}},J;async function ih(e,t,n=matchMedia(`(pointer: coarse)`).matches){J?.dispose();let r=new URLSearchParams(location.search),i=eh(r,n);if(!(i.env||i.pbr||i.grade||i.ssao||i.contact||i.fog||i.shafts||i.lights||i.probes||i.ssr||i.sss||i.taa||i.bloom))return;let a=new rh(i,r.get(`strength`)!==`strong`),o=new AbortController,s;try{await Promise.race([a.load(e,o.signal,t),new Promise((e,t)=>{s=setTimeout(()=>t(Error(`Look load timed out`)),12e3)})]),J=a}catch(e){o.abort(),a.dispose(),console.warn(`AAA assets unavailable, using today rendering`,e)}finally{clearTimeout(s)}}function ah(){let e=J;if(!e||e.removePreview||!location.pathname.endsWith(`/game.html`))return;let t=document.createElement(`div`);t.style.cssText=`position:fixed;right:1rem;bottom:1rem;padding:.35em .7em;font:13px Georgia,serif;color:#fffaf4;background:#25272bd9;pointer-events:none;z-index:20`,t.hidden=!0,document.body.append(t);let n,r=t=>{e.epoch++,e.enabled.value=t===void 0?!e.enabled.value:t===`aaa`},i=window;i.setLook=r;let a=i=>{if(i.code!==`KeyT`||i.repeat||i.isComposing||i.altKey||i.ctrlKey||i.metaKey||i.shiftKey||i.defaultPrevented)return;let a=i.target;a?.isContentEditable||a?.closest?.(`input,textarea,select,[role="textbox"]`)||(r(),t.textContent=e.enabled.value?`New · T`:`Today · T`,t.hidden=!1,clearTimeout(n),n=setTimeout(()=>{t.hidden=!0},1050))};window.addEventListener(`keydown`,a),e.removePreview=()=>{clearTimeout(n),t.remove(),window.removeEventListener(`keydown`,a),i.setLook===r&&delete i.setLook}}function oh(e,t,n=!1){if(!J)return;let r=J.fx.sss&&t===`forest`&&!n;if(t===`world`&&J.banks&&e instanceof O){let t=e.defines.FROST;e.uniforms.inkPass||up(e),e.uniforms.bankPass=J.enabled,e.uniforms.bankShore={value:J.banks.shore},e.uniforms.bankBounds={value:J.banks.bounds},e.fragmentShader=`
      uniform bool bankPass;
      uniform sampler2D bankShore;
      uniform vec4 bankBounds;
      bool onBank(vec3 point){
        vec4 edge=textureLod(bankShore,(point.xz-bankBounds.xy)*bankBounds.zw,0.);
        float y=dot(edge.rg,vec2(255.,255./256.))/max(.001,edge.a)-64.;
        return edge.b>.001 && abs(point.y-y)<.72;
      }
      ${t?``:`
      #if !defined(GORGE) && !defined(CANE_FLOOR)
        uniform bool inkPass;
      #endif`}
    `+e.fragmentShader.replace(`#include <fog_fragment>`,`
      if(bankPass && inkPass && gl_FragColor.a==1. && N.y>.79){
        #ifdef TERRAIN
          #ifdef WALKING_PATHS
            if(max(track.r,track.g)<.08)
          #endif
          if((surfaceMix.b>.5 || dot(surfaceMix.rgb,vec3(1.))<.5) && onBank(p)) gl_FragColor.a=249./255.;
        #else
          if((finish<-.5 || (finish>8.5 && finish<13.5)) && onBank(p)) gl_FragColor.a=249./255.;
          ${J.sky||J.maps||J.field?`if(masonry && onBank(p)) gl_FragColor.a=248./255.;`:`if(abs(finish)<.5 && distance(tint,vec3(.243,.278,.329))<.009 && onBank(p)) gl_FragColor.a=249./255.;`}
        #endif
      }
      #include <fog_fragment>`)}if(t===`cast`&&(e instanceof O&&(up(e),e.fragmentShader=`uniform bool inkPass;
`+e.fragmentShader.replace(/(gl_FragColor.a = 1\. - \.87 \* ghost;\s*#endif)/,`$1
        if(newLook && inkPass && ghost==0.) gl_FragColor.a=252./255.;
        #ifdef RIVAL
          if(newLook && inkPass && ghost==0. && charge==0. && impact==0. &&
             pigment.r>3.*max(pigment.g,pigment.b)) gl_FragColor.a=253./255.;
        #endif`)),e.uniforms.newLook=J.enabled,e.fragmentShader=e.fragmentShader.replace(`pigment+=vec3(.57,.253,.063)*warmth;`,`if(!newLook) $&`),!J.sky&&!(J.fx.lights&&J.field))){e.fragmentShader=`uniform bool newLook;
`+e.fragmentShader;return}if(!(J.sky||J.maps||J.field||r))return;let i=t!==`cast`&&J.sky,a=t!==`cast`&&t!==`canes`&&(t!==`forest`||n)&&J.maps;if(!i&&t===`canes`&&!J.fx.lights)return;let o=J.field&&(t===`world`||J.fx.lights),s=e.uniforms;o&&Object.assign(s,{localField:{value:J.field},fieldBox:{value:J.bounds},soles:{value:J.feet}}),i&&Object.assign(s,{skyWash:{value:i},season:{value:J.mood}}),a&&(s.substrate={value:a}),s.newLook=J.enabled;let c=J.fx.shafts&&(t===`world`||t===`forest`);c&&(s.skyHours=J.daylight.weights),s.washSun={value:J.sun},J.sky&&(s.lightStrength=J.strength);let l=`
    uniform bool newLook;
    uniform vec3 washSun;
    ${c?`uniform vec4 skyHours;`:``}
    ${r?`
    float throughWash(vec3 face,vec3 eye,float thickness){
      float incidence=dot(-face,washSun);
      float forward=smoothstep(-.28,.91,dot(-eye,washSun));
      float travel=thickness/max(.26,abs(incidence));
      return smoothstep(-.21,.72,incidence)*(.13+.87*forward)*exp2(-2.4*travel);
    }`:``}
    ${J.sky?`
    uniform float lightStrength;
    float sunRim(vec3 face,vec3 eye){
      float lip=1.-smoothstep(${t===`cast`?`.02,.21`:`.012,.125`},abs(dot(face,eye)));
      return lightStrength*lip*smoothstep(.08,.76,dot(-eye,washSun))
        *smoothstep(-.19,.23,dot(face,washSun));
    }`:``}
    ${o?`
    uniform sampler2D localField;
    uniform vec4 fieldBox,soles[4];
    vec4 fieldAt(vec3 p){return texture(localField,(p.xz-fieldBox.xy)*fieldBox.zw);}
    vec2 lampSlope(vec3 p){
      vec2 uv=(p.xz-fieldBox.xy)*fieldBox.zw;
      return vec2(textureLodOffset(localField,uv,0.,ivec2(1,0)).b-
                      textureLodOffset(localField,uv,0.,ivec2(-1,0)).b,
                      textureLodOffset(localField,uv,0.,ivec2(0,1)).b-
                      textureLodOffset(localField,uv,0.,ivec2(0,-1)).b);
    }
    vec3 hearthGain(vec3 p,vec3 n,vec4 f){
      if(f.b<.003) return vec3(0.);
      // Positive below the flame. Block upward-facing caps above the
      // emitter, retain the underside and a softer trace on vertical posts.
      float dy=127.5*f.a-10.-p.y;
      if(dy<0. && n.y>.2) return vec3(0.);
      float visible=smoothstep(-.14,.3,dy*n.y);
      float vertical=1.-smoothstep(.08,.72,abs(n.y));
      float spill=visible;
      if(vertical>0.){
        // Flux increases toward the lamp. Its gradient separates the
        // lit and unlit sides without a per-lamp draw or another atlas.
        vec2 slope=lampSlope(p);
        float facing=smoothstep(-.028,.04,dot(slope,n.xz));
        spill=mix(visible,facing*(.25+.3*smoothstep(.84,1.,f.b)),vertical);
      }
      float reach=1.-smoothstep(1.,3.7,abs(dy));
      return vec3(1.55,.53,.095)*f.b*reach*spill;
    }`:``}
    ${i?`
    uniform highp sampler2DArray skyWash;
    uniform vec3 season;
    vec3 skyLoad(vec3 d,float layer){
      // Broad hemisphere bounce from the prefiltered meridian.
      vec2 uv=vec2(.52+.23*d.z,.5-.45*d.y);
      return mix(texture(skyWash,vec3(uv,3.*season.x+layer)).rgb,
                 texture(skyWash,vec3(uv,3.*season.y+layer)).rgb,season.z);
    }`:``}
    ${a?`
    uniform highp sampler2DArray substrate;
    vec4 relief(vec3 p,vec3 n,float id,out vec3 tilt){
      vec3 w=n*n; w*=w; w/=dot(w,vec3(1.));
      vec3 q=p*(id==7.?.62:.32);
      vec4 x=texture(substrate,vec3(q.zy,id));
      vec4 y=texture(substrate,vec3(q.xz,id));
      vec4 z=texture(substrate,vec3(q.xy,id));
      tilt=w.x*vec3(0.,x.g-.5,x.r-.5)+w.y*vec3(y.r-.5,0.,y.g-.5)+w.z*vec3(z.r-.5,z.g-.5,0.);
      return w.x*x+w.y*y+w.z*z;
    }`:``}
    vec3 washLight(vec3 p,vec3 n,vec3 eye,float id,float metal,float grain){
      float rough=.85-.46*metal;
      vec3 gain=vec3(1.);
      ${i&&t!==`canes`?`vec3 surfaceNormal=n;`:``}
      ${a?`
      vec3 tilt;
      vec4 m=relief(p,n,max(0.,id),tilt);
      float amount=step(-.5,id)*(1.-smoothstep(id==0.?32.:14.,id==0.?51.:44.,distance(p,cameraPosition)))*(1.-metal);
      rough=mix(rough,m.b,amount);
      vec3 perturbed=normalize(n+tilt*amount*1.85);
      float cut=dot(perturbed-n,washSun);
      gain+=1.03*cut-amount*(1.-m.a)*vec3(.48,.45,.4);
      gain+=.17*smoothstep(.055,.26,cut)*smoothstep(-.14,.16,grain);
      n=perturbed;`:``}
      float dry=clamp(.49+grain*2.,0.,1.);
      float sheen=(1.-rough)*dry*(.085+.19*metal);
      ${i?`
      vec3 diffuseSky=skyLoad(n,0.);
      float key=smoothstep(-.24,.67,dot(n,washSun)+.18*grain);
      gain*=mix(vec3(.68,.71,.79),vec3(1.31),key);
      vec3 bounce=clamp(diffuseSky-1.,vec3(-.7),vec3(1.));
      gain+=.21*dot(bounce,vec3(.28,.59,.13));
      ${t===`canes`?``:`
      // Use the broad surface normal for the sunward lip so fine relief
      // cannot turn a camera move into a shower of glints.
      float grazingLight=1.-smoothstep(.04,.36,abs(dot(surfaceNormal,eye)));
      float backlight=smoothstep(.05,.78,dot(-eye,washSun));
      float edgeLight=grazingLight*backlight*smoothstep(-.04,.42,dot(surfaceNormal,washSun));
      gain+=.68*edgeLight;
      ${t===`gate`||n?`
      float direct=smoothstep(.02,.42,dot(surfaceNormal,washSun));
      gain*=mix(.72,1.19,direct);`:``}`}
      gain+=sheen*smoothstep(.54,.97,dot(reflect(-eye,n),washSun));`:`
      ${J.maps?`gain+=sheen*smoothstep(.52,.95,dot(reflect(-eye,n),washSun));`:``}`}
      return clamp(gain,.25,1.96);
    }
    // Give coloured washes some fill in shade and roll off the key
    // before clipping one channel can bleach the original hue.
    vec3 litDye(vec3 dye,vec3 gain){
      float peak=max(dye.r,max(dye.g,dye.b));
      float spread=peak-min(dye.r,min(dye.g,dye.b));
      float accent=smoothstep(.11,.43,spread/max(.055,peak));
      float light=dot(gain,vec3(.28,.59,.13));
      float fill=mix(light,1.,.42*(1.-smoothstep(.55,1.,light)));
      float headroom=max(1.,1./max(.01,peak));
      vec3 lit=dye*mix(gain,vec3(min(fill,headroom)),accent);
      ${i&&(t===`world`||t===`gate`||n)?`
      float high=max(lit.r,max(lit.g,lit.b));
      // Roll the whole triplet into the remaining paper range together.
      float excess=max(0.,high-.92);
      lit*=1.-excess*excess/((.08+excess)*max(.001,high));`:``}
      return lit;
    }
  `,u=e.fragmentShader,d=o&&J.fx.lights,f=(e,t)=>d?`hearthGain(`+e+`,`+t+`,fieldAt(`+e+`))`:`vec3(0.)`;if(t===`canes`)u=u.replace(`gl_FragColor=vec4(mix(col`,`
      if(newLook){
      vec3 eyeDir=normalize(-caneRay);
      vec3 caneGain=washLight(cameraPosition+caneRay,normalize(eyeDir+vec3(0.,.6,0.)),eyeDir,-1.,0.,ink.x*.23);
      ${i?`
      #ifndef LEAF
        // Only green culms. Spare the blue joints and snow on the sprays.
        float green=smoothstep(.04,.23,(col.g-col.r)/max(.014,col.g));
        caneGain=mix(caneGain,vec3(max(.95,caneGain.g)),green);
        col*=mix(vec3(1.),vec3(.86,1.14,.81),green);
        // The ribbon's transverse coordinate spans the round culm.
        vec2 front=eyeDir.xz/max(.001,length(eyeDir.xz));
        vec2 radial=front*sqrt(max(0.,1.-ink.x*ink.x))+vec2(-front.y,front.x)*ink.x;
        float incidence=dot(radial,washSun.xz);
        // A narrow sun-facing glint. Use the projected light direction
        // at grazing angles where a round stalk nearly hides its lit side.
        float sideSun=dot(vec2(-front.y,front.x),washSun.xz)*ink.x;
        float lip=smoothstep(.57,.91,abs(ink.x))*smoothstep(.015,.36,max(incidence,sideSun));
        float jointShade=.78+.22*smoothstep(.06,.38,fract(ink.y));
        caneGain*=mix(.56,1.12,smoothstep(-.12,.68,incidence))+2.65*lip*jointShade;
        caneGain=min(caneGain,vec3(.94/max(.01,max(col.r,max(col.g,col.b)))));
      #endif`:``}
      col=litDye(col,caneGain);
      col+=.13*${f(`cameraPosition+caneRay`,`eyeDir`)}; }
      gl_FragColor=vec4(mix(col`);else if(t===`gate`){let t=`varying vec3 gatePoint;
`;e.vertexShader=t+e.vertexShader.replace(`#include <fog_vertex>`,`gatePoint=world;
#include <fog_vertex>`),u=t+u.replace(/(vec3 rgb\s*=.*;)/,`$1
      if(newLook){
      vec3 face=normalize(cross(dFdx(gatePoint),dFdy(gatePoint)));
      rgb=litDye(rgb,washLight(gatePoint,face,normalize(cameraPosition-gatePoint),2.,0.,rgb.r-.2)); rgb+=.12*${f(`gatePoint`,`face`)}; }`)}else t===`world`?(e instanceof O&&e.defines?.WELDED&&!e.defines.FROST&&!e.uniforms.inkPass&&(up(e),u=`uniform bool inkPass;
`+u),u=u.replace(`float level=clamp`,`
      vec3 washGain=vec3(1.),picked=vec3(0.);
      #ifdef WELDED
        vec3 swatch=floor(tint*255.+.5);
        bool masonry=newLook && abs(finish)<.5 &&
          (all(equal(swatch,vec3(62,71,84))) || all(equal(swatch,vec3(20,26,33))) ||
           all(equal(swatch,vec3(22,25,31))));
      #endif
      if(newLook){
      float substrateId=0., metalLoad=0.;
      #ifdef TERRAIN
        substrateId=slope>.48?1.:5.;
        #ifdef WALKING_PATHS
          if(track.g>.28) substrateId=6.;
        #endif
      #else
        if(finish<-.5 || (finish>8.5 && finish<13.5)) substrateId=1.;
        else if(abs(finish-3.)<.5) substrateId=2.;
        else if(abs(finish-4.)<.5) substrateId=3.;
        else if(finish>5.5 && finish<7.5) substrateId=7.;
        else if(finish>4.5) substrateId=-1.;
        #ifdef FROST
          if(plank>.5) substrateId=2.;
        #endif
        // Bronze bell, iron lamp frames, brass pins. Match quantized linear swatches.
        if(${J.maps?`true`:`false`} && abs(finish)<.5 && (distance(tint,vec3(.041,.1,.08))<.007 ||
          distance(tint,vec3(.017,.017,.024))<.005 || distance(tint,vec3(.462,.292,.089))<.01 ||
          distance(tint,vec3(.188,.067,.028))<.008)) metalLoad=.87;
      #endif
      #ifdef FROST
        if(snowAt(p.y)*smoothstep(.3,.83,N.y)>.45) substrateId=4.;
      #endif
      washGain=washLight(p,N,normalize(cameraPosition-p),substrateId,metalLoad,grain);
      ${i?`
        float exposed=smoothstep(.54,.99,shadow.g);
        washGain*=mix(vec3(.73,.77,.83),vec3(1.),exposed);
        float direct=exposed*smoothstep(.01,.4,dot(N,washSun));
        float signalRed=smoothstep(.02,.11,col.r-2.5*max(col.g,col.b));
        #ifndef TERRAIN
          float rimLoad=mix(.08,1.,smoothstep(.015,.12,max(col.g,col.b)));
          picked+=vec3(.065)*sunRim(N,normalize(cameraPosition-p))*exposed*(1.-signalRed)*rimLoad;
        #endif
        washGain*=mix(mix(.63,1.2,direct),1.,signalRed);
        // Preserve detail in deep recesses even when key and PCF agree.
        washGain=max(washGain,vec3(.34));
        ${c?`
        // Cool skylight fills noon shade. Gold follows the existing direct light.
        vec3 noon=mix(vec3(.26,.39,.52),vec3(.012,.095,.099),direct);
        vec3 gold=mix(vec3(.09,.01,.18),vec3(.52,.07,-.37),direct);
        washGain*=1.+(1.-signalRed)*(skyHours.y*noon+skyHours.z*gold);`:``}`:``}

      ${o?`
        vec4 localInk=fieldAt(p);
        ${J.fx.contact?`
        #ifdef TERRAIN
          float poolWeight=max(localInk.r*.94,localInk.g*.81)*smoothstep(.38,.83,N.y);
          washGain*=1.-vec3(.83,.77,.685)*poolWeight*smoothstep(.23,.81,ground.r);
        #endif
        float footPool=0.;
        for(int fId=0;fId<4;fId++){
          vec3 delta=p-soles[fId].xyz;
          vec2 trail=delta.xz+washSun.xz*clamp(-dot(delta.xz,washSun.xz),0.,2.8);
          float shape=max(1.-smoothstep(.16,.71,length(delta.xz)),
            .71*(1.-smoothstep(.06,.5,length(trail)))*(1.-smoothstep(.5,3.,length(delta.xz))));
          footPool=max(footPool,soles[fId].w*shape*(1.-smoothstep(.04,.37,abs(delta.y))));
        }
        washGain*=1.-vec3(.81,.78,.73)*footPool*smoothstep(.35,.87,N.y);`:``}
        ${J.fx.lights?`picked+=hearthGain(p,N,localInk)*(.19+.52*col);`:``}
      `:``}
      ${a?`
        float dampStone=metalLoad;
        ${o?`if(substrateId<1.5 && substrateId>=0. && localInk.b<.002)
          dampStone=max(dampStone,smoothstep(.035,.42,localInk.a));`:``}
        #ifdef TERRAIN
          dampStone=max(dampStone,clamp(finish,0.,1.));
          #ifdef LAKE_ICE
            dampStone=max(dampStone,step(.5,freeze.x)*step(.78,N.y));
          #endif
        #else
          dampStone*=mix(smoothstep(.008,.12,min(col.g,col.b)),1.,metalLoad);
        #endif
        float gleam=dot(reflect(normalize(p-cameraPosition),N),washSun);
        picked+=vec3(.71,.75,.8)*dampStone*smoothstep(.89,.99,gleam+.14*grain)*smoothstep(.01,.23,grain);`:``}
      #ifdef WELDED
        if(masonry){
          washGain=min(washGain,vec3(1.02));
          picked=min(picked,.07*col);
        }
        // Amber paper emits its own light. Finish 5 also carries cold glass.
        if(abs(finish-5.)<.5 && tint.r>tint.g*1.5){
          washGain=vec3(1.);
          picked=${i?`vec3(.12,.035,0.)`:`vec3(0.)`};
        }
      #endif
      }
      float level=clamp`).replace(`vec3 paperInk=loadInk(p*.155,col`,`if(newLook) level=clamp(level+.32*(washGain.g-1.),0.,1.); vec3 paperInk=loadInk(p*.155,col`).replace(`paperInk=tint*(.93+grain);`,i?`paperInk=tint*(.93+grain)*(newLook && tint.r>tint.g*1.5 ? vec3(1.14,1.,.58) : vec3(1.));`:`$&`).replace(`max(col*mix(vec3(1.),shadow`,`max((newLook?litDye(col,washGain)+picked:col)*mix(vec3(1.),shadow`).replace(`#include <fog_fragment>`,`
        #ifdef WELDED
          if(masonry && inkPass && gl_FragColor.a==1.) gl_FragColor.a=251./255.;
        #endif
        #include <fog_fragment>`)):t===`forest`?u=u.replace(`#include <opaque_fragment>`,`
      if(newLook){
      vec3 worldEye=normalize(vViewPosition*mat3(viewMatrix));
      float layerId=-1.;
      #ifdef INK_BARK
        layerId=7.;
      #endif
      vec3 leafGain=washLight(cameraPosition-vViewPosition*mat3(viewMatrix),
        normalize(normal*mat3(viewMatrix)),worldEye,layerId,0.,fract(inkPos.y*.37)-.5);
      ${i?`
      #ifdef INK_BLOOM
        // Read the painted spray before lighting. Its pale tips have both
        // green and blue in the wash, even on a back-facing card.
        float paleTip=smoothstep(.25,.46,min(outgoingLight.g,outgoingLight.b));
        leafGain=mix(leafGain,max(leafGain,vec3(1.035)),paleTip);
      #elif defined(INK_MAPLE)
        float ember=smoothstep(.05,.24,outgoingLight.r-outgoingLight.g);
        leafGain=mix(leafGain,max(leafGain,vec3(1.02)),ember);
        outgoingLight*=mix(vec3(1.),vec3(1.16,.89,.69),ember);
      #endif`:``}
      outgoingLight=litDye(outgoingLight,leafGain);
      ${c?`
      #if defined(INK_SUMMER) || defined(INK_MAPLE) || defined(INK_GROVE)
        float summerLeaf=smoothstep(.005,.12,outgoingLight.g-outgoingLight.b);
        float mapleLeaf=smoothstep(.01,.25,outgoingLight.r-outgoingLight.g);
        outgoingLight*=1.+skyHours.y*summerLeaf*vec3(-.044,.37,-.21);
        outgoingLight+=skyHours.z*mapleLeaf*vec3(.36,.127,.014)*(1.-min(outgoingLight,vec3(1.)));
      #endif`:``}
      ${r?`
      #if defined(INK_BLOOM) || defined(INK_MAPLE) || defined(INK_SUMMER) || defined(INK_NEEDLE) || defined(INK_GROVE)
        // Existing fan coverage and brush density stand in for the
        // thickness of the overlapping petals at the base of a spray.
        #if defined(INK_BLOOM) || defined(INK_MAPLE) || defined(INK_SUMMER) || defined(INK_NEEDLE)
          float thickness=mix(.63,.085,i);
        #else
          float thickness=.09+.31*diffuseColor.a;
        #endif
        float transmitted=throughWash(normalize(normal*mat3(viewMatrix)),worldEye,thickness);
        vec3 dyeLight=vec3(.15,.44,.04);
        #ifdef INK_BLOOM
          dyeLight=vec3(.58,.095,.048);
        #elif defined(INK_MAPLE)
          dyeLight=vec3(.52,.15,.024);
        #elif defined(INK_GROVE)
          if(outgoingLight.r>outgoingLight.g) dyeLight=vec3(.57,.103,.04);
          #ifdef USE_MAP
            transmitted*=step(.15,vMapUv.x);
          #endif
        #endif
        outgoingLight+=transmitted*dyeLight*min(outgoingLight,vec3(1.)-min(outgoingLight,vec3(1.)));
      #endif`:``}
      ${i?`
      outgoingLight+=vec3(.058)*sunRim(normalize(normal*mat3(viewMatrix)),worldEye);
      #if defined(INK_BLOOM) || defined(INK_MAPLE) || defined(INK_SUMMER) || defined(INK_GROVE)
        // Keep pigment in pale petals and bright tips even where the
        // dominant channel is already at the limit of the attachment.
        float tipPeak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
        float gap=tipPeak-min(outgoingLight.r,min(outgoingLight.g,outgoingLight.b));
        outgoingLight*=1.-.17*smoothstep(.045,.21,gap)*(tipPeak-outgoingLight);
      #endif`:``}
      outgoingLight+=.088*${f(`cameraPosition-vViewPosition*mat3(viewMatrix)`,`normalize(normal*mat3(viewMatrix))`)};
      }
      #include <opaque_fragment>`):(e.vertexShader=`varying vec3 castPoint;
`+e.vertexShader.replace(`n=mat3(modelMatrix)*norm;`,`castPoint=(modelMatrix*vec4(p,1.)).xyz; n=mat3(modelMatrix)*norm;`),u=`varying vec3 dye,n,castPoint;
`+u.replace(`varying vec3 dye,n;`,``).replace(`void finishInk(vec3 pigment){`,`
      void finishInk(vec3 pigment){
        // Leave the body wash and saturated dyes alone. The flux gradient
        // points toward the emitter, even when the camera crosses it.
        float peak=max(pigment.r,max(pigment.g,pigment.b));
        ${J.sky?`
        if(newLook && ghost==0. && charge==0. && impact==0. && grazing<.17 &&
           peak<.48 && peak-min(pigment.r,min(pigment.g,pigment.b))<.12){
          pigment+=vec3(.22)*sunRim(normalize(n),normalize(cameraPosition-castPoint))
            *(1.-smoothstep(.045,.17,grazing));
        }`:``}
        ${d?`
        if(newLook && charge==0. && impact==0. && grazing<.15 &&
           peak<.48 && peak-min(pigment.r,min(pigment.g,pigment.b))<.12){
          vec4 lamp=textureLod(localField,(castPoint.xz-fieldBox.xy)*fieldBox.zw,0.);
          if(lamp.b>.01){
            float dy=127.5*lamp.a-10.-castPoint.y;
            vec2 slope=lampSlope(castPoint);
            float facing=smoothstep(.01,.11,dot(normalize(n),vec3(slope.x,.07*dy,slope.y)));
            float rim=1.-smoothstep(.015,.15,grazing);
            pigment+=vec3(.46,.23,.065)*facing*rim*lamp.b*(1.-smoothstep(1.,3.7,abs(dy)));
          }
        }`:``}`));e.fragmentShader=l+u}function sh(e,t){J?.fx.sss&&!e.defines.MANTLE&&(t?up(e):e.uniforms.inkPass={value:!1},e.uniforms.hemLight=J.enabled,e.uniforms.playerHem={value:t},e.uniforms.hemSun={value:J.sun},e.vertexShader=`varying float backlit; uniform vec3 hemSun;
`+e.vertexShader.replace(`st=uv;`,`$&
    vec3 ray=normalize(mvPosition.xyz);
    backlit=smoothstep(.03,.89,dot(ray,mat3(viewMatrix)*hemSun));`),e.fragmentShader=`varying float backlit; uniform bool playerHem,hemLight,inkPass;
`+e.fragmentShader.replace(`finishInk(silk+.082*step(.87,st.y)+.088*(tooth-.5));`,`$&
    if(playerHem && hemLight && st.y>.77 && inkPass && ghost==0. && charge==0. && impact==0.
       && stealth==0. && spectral==0. && presence==1.){
      float fiber=smoothstep(.77,.90,st.y)*backlit*(.72+.28*tooth);
      if(fiber>.12) gl_FragColor.a=(244.-ceil(4.*fiber))/255.;
    }`))}function ch(e,t){let n=document.createElement(`canvas`);return n.width=Math.ceil(e),n.height=Math.ceil(t),n.getContext(`2d`)}function lh(e,t,n,r=1){let i=e.globalAlpha;e.globalAlpha*=r,e.fillStyle=n,e.beginPath();for(let[n,r]of t)e.lineTo(n,r);e.closePath(),e.fill(),e.globalAlpha=i}function uh(e,t,n,r,i,a,o=1,s=0){let c=e.globalAlpha;e.globalAlpha*=o,e.fillStyle=a,e.beginPath(),e.ellipse(t,n,r,i,s,0,Math.PI*2),e.fill(),e.globalAlpha=c}function dh(t,n,r,i,a,o,s,c,l=0,u=0,d=1){let f=o-i,p=s-a,m=Math.hypot(f,p)||1,h=-p/m,g=f/m,_=Math.min(100,Math.ceil(m/4)+2),v=t.globalAlpha;t.globalAlpha*=d,t.fillStyle=r,t.beginPath();for(let r of[1,-1])for(let o=0;o<=_;o++){let s=r>0?o/_:1-o/_,d=e(c,l,s)*n.range(.34,.65),m=4*s*(1-s)*u+d*r;t.lineTo(i+f*s+h*m,a+p*s+g*m)}t.closePath(),t.fill(),t.globalAlpha=v}function fh(e,t,n,r,i,a=1){for(let o=0;o<5;o++){let o=r;for(let e=i;e>.45;e*=.56){let n=[];o.forEach(([r,i],a)=>{let[s,c]=o[(a+1)%o.length];n.push([r,i],[(r+s)/2+t.range(-e,e),(i+c)/2+t.range(-e,e)])}),o=n}lh(e,o,n,a*.28)}}function ph(t){let n=new o(t),r=new Float32Array(262144);for(let t=64;t>=1;t/=2){let i=512/t,a=Float32Array.from({length:i*i},()=>n.range(-1,1)),o=t**.21*.22;for(let n=0;n<512;n++){let s=Math.floor(n/t)*i,c=(s+i)%a.length,l=n%t/t;for(let u=0;u<i;u++){let d=(u+1)%i,f=e(a[s+u],a[c+u],l),p=e(a[s+d],a[c+d],l);for(let i=0;i<t;i++)r[n*512+u*t+i]+=o*e(f,p,i/t)}}}return(e,t)=>r[(e&511)+(t&511)*512]}function mh(e){let t=ch(512,512),n=new o(e),r=ph(e),i=t.createImageData(512,512),a=i.data;for(let e=0;e<a.length;e+=4){let t=e/4%512,i=Math.floor(e/2048),o=n.range(-5,5)+r(t,i)*4+r(t,i*3+t)*3;a[e]=a[e+1]=a[e+2]=o>0?255:0,a[e+3]=Math.abs(o)}t.putImageData(i,0,0);for(let e=0;e<2100;e++){let e=n.next()*512,r=n.next()*512;dh(t,n,n.chance(.45)?`#462e22`:`#ffffff`,e,r,e+n.range(2,12),r+n.range(-5,3),1,0,.5,.06)}return t.canvas}var hh=e=>!e.userData.overview&&!e.userData.cinematic,gh=`
  float groveThreshold() {
    const mat4 ranks = mat4(0.,12.,3.,15., 8.,4.,11.,7., 2.,14.,1.,13., 10.,6.,9.,5.);
    ivec2 pixel = ivec2(gl_FragCoord.xy) & 3;
    return (ranks[pixel.x][pixel.y]+.5)/16.;
  }`,_h=`
  #ifndef INK_BODY_SIGHT
  #define INK_BODY_SIGHT
  bool beforePlayer(vec3 ray, vec3 chest) {
    float along=dot(ray.xz,chest.xz);
    return along>0. && along<dot(chest.xz,chest.xz) && (mat3(viewMatrix)*(ray-chest)).z>0.;
  }
  float roundOpening(vec3 ray, vec3 chest, float fringe) {
    vec3 sampleView=mat3(viewMatrix)*ray, centre=mat3(viewMatrix)*chest;
    if(sampleView.z>=-.0001 || centre.z>=0.) return 0.;
    float radius=length(sampleView.xy*(centre.z/sampleView.z)-centre.xy);
    // Never shrink below a whole standing rig. A sentry may retract the
    // extra fringe, but never notch it or leave only a narrow vertical slot.
    float outer=max(1.52,2.4*fringe);
    return 1.-smoothstep(mix(1.04,1.55,(outer-1.52)/.88),outer,radius);
  }
  #endif`,eg=`
  #ifdef INK_SIGHT
    uniform float sightPass;
    varying float vGhost;
    #if defined(WELDED) && !defined(USE_INSTANCING_COLOR)
      attribute float sightFade;
    #endif
    void selectSurface() {
      vGhost=0.;
      #ifdef USE_INSTANCING_COLOR
        vGhost=max(0.,instanceColor.g); // negative green encodes trunk shape, not a fade
      #elif defined(WELDED)
        vGhost=sightFade;
      #endif
      // A candidate can straddle the player. Retain it in both draws;
      // the fragment selects exactly one, or neither for vanished stone.
      if(sightPass>1.5 && vGhost==0.) gl_Position=vec4(2.,2.,2.,1.);
    }
  #endif`,tg=`
  #ifdef INK_SIGHT
    selectSurface();
  #endif`,ng=`
  #ifdef INK_SIGHT
    ${_h}
    uniform float sightPass;
    uniform vec4 sightBody;
    varying float vGhost;
  #endif`,rg=`
  #ifdef INK_SIGHT
    if(sightPass>0. && vGhost!=0.) {
      #ifdef WELDED
        vec3 sightRay=p-cameraPosition;
      #else
        vec3 sightRay=-vViewPosition*mat3(viewMatrix);
      #endif
      vec3 chest=sightBody.xyz-cameraPosition;
      if((sightPass>1.5)!=beforePlayer(sightRay,chest)) discard;
      if(sightPass>1.5) {
        float cut=max(.82*vGhost,-vGhost)*roundOpening(sightRay,chest,sightBody.w);
        if(cut>=1.) discard;
        gl_FragColor.a=1.-cut;
      }
    }
  #endif`,ig=class{bounds;start;end;vanish;remaining=0;held=!1;amount=0;releaseFrom=0;last=0;constructor(e,t=0,n=0,r=!1){this.bounds=e,this.start=t,this.end=n,this.vanish=r}step(e,t,n,r,i=!1){let a=this.bounds;if(this.amount>0&&r-this.last>n+1e-6&&(this.amount=Math.max(0,this.amount-(r-this.last-n)/.24),this.held=!1),this.last=r,!this.amount&&(e.x<a.min.x-17||e.x>a.max.x+17||e.z<a.min.z-17||e.z>a.max.z+17))return 0;let o=this.held&&!i?.54:.36,s=0,c=1;for(let n=0;n<3;n++){let r=i&&n===2?0:o,l=e.getComponent(n),u=t.getComponent(n),d=a.min.getComponent(n)-r-l,f=a.max.getComponent(n)+r-l;if(Math.abs(u)<1e-6){if(d>0||f<0){c=-1;break}}else s=Math.max(s,(u>0?d:f)/u),c=Math.min(c,(u>0?f:d)/u)}return this.held=s<=c,this.held?(this.amount=Math.min(1,this.amount+n/.09),this.releaseFrom=this.amount):this.amount=Math.max(0,this.amount-this.releaseFrom*n/.24),this.amount*this.amount*(3-2*this.amount)}reset(){this.held=!1,this.amount=this.remaining=0}},ag=new WeakMap;function og(e,t){let n=e.count++;e.setMatrixAt(n,t);let r=ag.get(e);if(!r)return;let i=r.get(t);e.userData.sightSlots[n]=i}var sg=new WeakMap,cg=class{pass={value:0};body={value:new p};surfaces;batches=[];delta=new L;scene;first=!0;now=0;active=0;attach(e){this.scene=e,sg.set(e,this)}staticBatch(e,t,n=`prop`){if(!t.length)return;let r=t.some(e=>e.vanish)?Int8Array:Uint8Array,i=new H(new r(e.geometry.attributes.position.count),1,!0).setUsage(ee);e.geometry.setAttribute(`sightFade`,i);let a=n===`panel`?void 0:this.surfaces;a?.add(e,t),this.batches.push({mesh:e,data:i,rows:t,cover:a,tunnel:n===`tunnel`})}instances(e,t,n){if(!t.length)return;let r=e.material;r instanceof ae&&(r.userData.sight=this.pass,r.userData.sightBody=this.body,r.defines={...r.defines,INK_SIGHT:1});let i=new Map,a=[],o=e.geometry;o.boundingBox||o.computeBoundingBox();for(let e of t){let t=new ig(o.boundingBox.clone().applyMatrix4(e));i.set(e,t),a.push(t)}ag.set(e,i);let s=e.userData.sightSlots=Array(e.instanceMatrix.count),c=e.instanceColor??=new rt(new Float32Array(s.length*3),3).setUsage(ee);this.batches.push({mesh:e,data:c,rows:a,slots:s,strength:n})}update(e,t,n,r=1){let i;if(n){for(let e=0;e<n.length;e++)if(n[e].kind===`player`){i=n[e];break}}let a=e.position,o=this.delta;if(i&&(o.copy(i.pos).sub(a).y+=i.height*.6),!i||!hh(e)||o.lengthSq()>256||o.lengthSq()<.01)this.first||this.clear();else{this.body.value.set(a.x+o.x,a.y+o.y,a.z+o.z,r),t=this.first?.1:Math.min(.025,Math.max(0,t)),this.now+=t,this.first=!1,this.active=0;for(let e=0;e<this.batches.length;e++){let{mesh:n,data:r,rows:i,slots:s,strength:c,cover:l,tunnel:u}=this.batches[e],d=!1,f=!1;if(s){let e=n.count;for(let n=0;n<e;n++){let e=s[n],i=e?Math.fround(e.step(a,o,t,this.now)*(c?.value??1)):0;r.getY(n)!==i&&(r.setY(n,i),f=!0),i&&(d=!0)}}else{let e=r.array instanceof Int8Array?127:255;for(let n=0;n<i.length;n++){let s=i[n],c=Math.round((l?l.amount(s):s.step(a,o,t,this.now))*e),u=s.vanish?-c:c;r.array[s.start]!==u&&(r.array.fill(u,s.start,s.end),f=!0),u&&(d=!0)}}f&&(r.needsUpdate=!0),d&&!u&&n.visible?(n.layers.enable(29),this.active++):n.layers.disable(29)}}}clear(){this.active=0,this.first=!0,this.pass.value=0,this.body.value.w=0;for(let e=0;e<this.batches.length;e++){let{rows:t,mesh:n,data:r,slots:i}=this.batches[e];for(let e=0;e<t.length;e++)t[e].reset();if(n.layers.disable(29),i)for(let e=0;e<r.count;e++)r.setY(e,0);else r.array.fill(0);r.needsUpdate=!0}}dispose(){this.scene&&sg.get(this.scene)===this&&sg.delete(this.scene),this.scene=void 0,this.surfaces=void 0,this.batches.length=0,this.active=0,this.first=!0}},lg=()=>!!J?.fx.shafts,ug=(e,t)=>(J?.daylight.springAt(e,t)??0)>.5,dg={value:0};function fg(){let{enabled:e,daylight:t}=J;return{reedLight:e,reedClock:dg,springRoad:t.road,springBend:t.bend}}var pg=`
uniform bool reedLight;
uniform float reedClock;

uniform vec4 springRoad;
uniform float springBend;
float springAt(vec2 p){
  if(p.y>=springRoad.w || springRoad.z==springRoad.w) return 0.;
  float start=springRoad.z+springBend*smoothstep(springRoad.x,springRoad.y,p.x);
  return 1.-smoothstep(start,springRoad.w,p.y);
}
float bower(vec3 q){return reedLight ? springAt(q.xz) : 0.;}
float gust(vec3 q){return .5+.5*sin(.48*q.z+.26*q.x-.09*q.y-reedClock*2.35+.5*sin(q.z*.31-reedClock));}
`;function mg(e,t,n){for(let r of e.paths??[]){if(r.leg!==1&&r.id!==`grove`&&r.id!==`toll-road`||r.surface!==`earth`)continue;let e=0;for(let i=1;i<r.points.length;i++){let a=r.points[i-1],o=r.points[i],s=o.x-a.x,c=o.z-a.z,l=Math.hypot(s,c);for(;e<l;e+=t)n(a.x+s*e/l,a.z+c*e/l,c/l,-s/l,r.width*.5,r.id);e-=l}}}function hg(e,t,n,r,i){let a=new Map;for(let e=0;e<r.length;e+=4){let t=Math.floor(r[e]/24)+4096*Math.floor(r[e+2]/24),n=a.get(t);n||a.set(t,n=[]),n.push(r[e],r[e+1],r[e+2],r[e+3])}let o=Array.from(a.values(),e=>({row:e,x:(Math.floor(e[0]/24)+.5)*24,z:(Math.floor(e[2]/24)+.5)*24})),s=new Float32Array(r.length),c=new rt(s,4).setUsage(ee);e.setAttribute(n,c),e.instanceCount=0;let l=new ar(e,t);l.name=i,l.frustumCulled=!1;let u=new _e,d=new m,f=new mt,p=n===`root`,h=p?35:43;return{mesh:l,update:t=>{let n=t.position;u.setFromProjectionMatrix(d.multiplyMatrices(t.projectionMatrix,t.matrixWorldInverse));let r=0;for(let{row:e,x:t,z:i}of o){let a=Math.max(0,Math.abs(n.x-t)-12),o=Math.max(0,Math.abs(n.z-i)-12);if(!(a*a+o*o>=h*h))for(let t=0;t<e.length;t+=4){let i=e[t],a=e[t+1],o=e[t+2],c=e[t+3];(i-n.x)**2+(o-n.z)**2>=h*h||(f.center.set(i,a+(p?4.5:.5*c),o),f.radius=p?5.5:c+.01,u.intersectsSphere(f)&&(s[r++]=i,s[r++]=a,s[r++]=o,s[r++]=c))}}l.visible=r>0,e.instanceCount=r/4,r&&(c.clearUpdateRanges(),c.addUpdateRange(0,r),c.needsUpdate=!0)}}}function gg(e,t){let n=new o(906),r=[],i=new tt;return i.setAttribute(`position`,new I([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3)),i.setIndex([0,1,2,2,3,0]),mg(t,.092,(t,i,a,o,s,c)=>{if(c===`toll-road`||c===`campfire-way`)return;let l=n.range(-10,10);t+=a*l,i+=o*l,r.push(t,e.height(t,i),i,(c===`grove`?0:1)+n.next())}),hg(i,new O({uniforms:{reedClock:dg},transparent:!0,depthWrite:!1,vertexShader:`uniform float reedClock;
 attribute vec4 root; varying vec2 uvv; varying float dye,alpha;
 void main(){
 float a=fract(root.w), t=reedClock, u=t*(.81+.61*a)+a*115.;
 vec3 p=root.xyz;
 float size=.066+.126*fract(a*13.);
 float tilt=sin(u*2.8)*1.08;
 vec2 scale=vec2(1.,.10+.20*abs(cos(4.*u)));
  p.y+=9.*fract(a*39.-t*(.13+a*.06));p.x+=1.45*sin(u)+.45*cos(u*2.);p.z+=1.3*sin(u*.79);
 vec4 eye=modelViewMatrix*vec4(p,1.);
 vec2 offset=position.xy*scale*size;
 eye.xy+=mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*offset;
 gl_Position=projectionMatrix*eye;
 vec2 ndc=gl_Position.xy/max(.1,gl_Position.w);
 alpha=smoothstep(2.,5.,-eye.z)*(1.-smoothstep(16.,31.,length(eye.xyz)));
 alpha*=root.w>1.?.28:1.;
 alpha*=smoothstep(.16,.32,abs(ndc.x)+max(0.,ndc.y-.18));

 uvv=position.xy;dye=fract(a*17.);
 }`,fragmentShader:`varying vec2 uvv; varying float dye,alpha;
 void main(){
 float y=abs(uvv.y+.25-.55*uvv.x*uvv.x);float e=(1.-uvv.x*uvv.x)*.69-y;
 vec3 ink=mix(vec3(.66,.24,.012),vec3(1.45,1.04,.16),dye);
 ink*=.58+.42*smoothstep(.0,.18,e);ink+=.14*(1.-smoothstep(.01,.1,y));gl_FragColor=vec4(ink,alpha*smoothstep(-.14,.10,e));
 #include <colorspace_fragment>
 }`}),`root`,r,`Paper gust`)}function _g(){let e=new Uint8Array(1048576),t=ph(701),n=new o(9501),r=e=>Math.round(255*i(e,0,1));for(let i=0;i<512;i++){let a=.23*t(16,i)+.22*n.range(-1,1);for(let o=0;o<512;o++){let s=(512*i+o)*4,c=n.range(-1,1),l=t(o>>3,i*3+Math.round(3*Math.sin(o*Math.PI/128)))+c*.21;e[s]=r(.5+t(o,i)*.48),e[s+1]=r(.5+l*.46),e[s+2]=r(.5+(o/512-.5)*2.2+a+.16*t(o,i)),e[s+3]=r(.5+c*.44)}}let a=new me(e,512,512);return a.wrapS=a.wrapT=dr,a.magFilter=_t,a.minFilter=ln,a.generateMipmaps=!0,a.needsUpdate=!0,a}var e_,t_=0;function n_(e,t=1,n=3){e_??=_g(),t_++;let r=()=>{e.removeEventListener(`dispose`,r),--t_===0&&(e_?.dispose(),e_=void 0)};return e.addEventListener(`dispose`,r),{inkMap:{value:e_},inkStrength:{value:t},inkBands:{value:Math.max(2,Math.round(n))}}}var r_=`
  uniform sampler2D inkMap;
  uniform float inkStrength, inkBands;
  vec3 loadInk(vec3 p, vec3 base, vec3 shade, float lit, float rim) {
    vec2 uv=vec2(p.y+.36*p.x-.19*p.z, p.x*.89+p.z*.67-.17*p.y);
    vec4 flow=texture2D(inkMap,uv*.29);
    uv+=vec2(flow.r-.5,flow.b-.5)*.085;
    vec4 marks=texture2D(inkMap,uv);
    vec4 other=texture2D(inkMap,vec2(uv.x*.59+uv.y*.35, p.z-.48*p.x+.11*p.y));
    float wet=(other.r+marks.r-1.)*.53;
    float dry=(marks.g-.5)*.81+(other.g-.5)*.45;
    float tooth=marks.a-.5;
    float pressure=clamp(lit+inkStrength*(wet*.38+dry*.44+tooth*.12),.0,1.);
    float stroke=texture2D(inkMap,vec2(.07+.86*pressure,uv.y+.06*wet)).b;
    float band=stroke*(inkBands-1.);
    float ramp=(floor(band)+smoothstep(.24,.76,fract(band)))/(inkBands-1.);
    float tone=mix(pressure,mix(stroke,ramp,.56),.72);
    vec3 color=mix(shade,base,tone);
    float edge=rim*rim*clamp(.87-dry*1.54+.37*wet,.16,1.);
    color*=max(.12,1.+inkStrength*(wet*.54+dry*.51+tooth*.19-edge*.81));
    float bristles=smoothstep(.27,.55,dry+tooth*.18+wet*.33);
    float flecks=smoothstep(.49,.66,tooth+.43*dry+.28*wet);
    vec3 paper=vec3(.98,.90,.79);
    return mix(color,paper,inkStrength*(bristles*.09+flecks*.15)*(.26+.74*tone));
  }`;function i_({color:e,shadowColor:t,bands:n=3,strength:r=1,scale:i=1.35,vertexColors:a=!1,flatShading:o=!1,side:s=0,foliage:c=!1,nature:l}){let u=new ae({color:e,vertexColors:a,side:s,flatShading:o});c&&(u.defines={...u.defines,INK_GROVE:1}),l&&(u.defines={...u.defines,[`INK_${l.toUpperCase()}`]:1});let d=n_(u,r,n),f=new z(t??0).clone();return u.onBeforeCompile=e=>{Object.assign(e.uniforms,d,{inkShade:{value:f},inkCustom:{value:t!==void 0},inkScale:{value:i}});let n=l===`bloom`||l===`summer`||l===`maple`?`varying float vSpray;`:``,r=c?`varying float vFanWash;`:``;lg()&&Object.assign(e.uniforms,fg()),e.vertexShader=`${lg()?pg:``}${n}
      ${n?`attribute float sprayLight;`:``}
      ${r}
      #ifdef INK_GROVE
        attribute float fanWash;
      #endif
      #ifdef INK_CROWN_END
        attribute vec3 crownTarget;
      #endif
      varying vec3 inkPos;
${e.vertexShader}`.replace(`#include <begin_vertex>`,`
      inkPos = position;
      #ifdef INK_GROVE
        vFanWash=fanWash;
      #endif
      ${n?`vSpray=sprayLight;`:``}
      #include <begin_vertex>
      ${lg()?`#if defined(INK_CANE_TIPS) && defined(USE_INSTANCING)
        vec3 foot=instanceMatrix[3].xyz;
        float stemWind=bower(foot)*smoothstep(4.2,8.5,position.y);
        vec2 breeze=vec2(.18,.25);
        vec2 sway=breeze*stemWind*(gust(foot)*1.85-.66+.28*sin(4.7*reedClock+position.y*4.+foot.x));
        transformed.xz+=(sway*mat2(instanceMatrix[0].xz,instanceMatrix[2].xz));
#endif`:``}
      #if defined(INK_CROWN_END) && defined(USE_INSTANCING)
        // Continuous, camera-relative detail reduction, not alpha dithering.
        // Keep the original rest-space wash and full-sized landmark trees.
        float reach=max(1.,length(instanceMatrix[0].xyz)/float(INK_CROWN_WIDTH));
        float range=distance(cameraPosition,instanceMatrix[3].xyz)/reach;
        transformed=mix(transformed,crownTarget,smoothstep(.55*float(INK_CROWN_END),float(INK_CROWN_END),range));
      #endif`),u.userData.sight&&(e.uniforms.sightPass=u.userData.sight,e.uniforms.sightBody=u.userData.sightBody,e.vertexShader=eg+`
`+e.vertexShader.replace(`#include <color_vertex>`,K.color_vertex.replace(`vColor.rgb *= instanceColor.rgb;`,``)).replace(`#include <project_vertex>`,`#include <project_vertex>
${tg}`)),e.fragmentShader=`${r_}
      ${ng}
      ${r}
      ${n}
      varying vec3 inkPos;
      uniform vec3 inkShade;
      uniform float inkScale;
      uniform bool inkCustom;
      ${lg()?pg:``}${e.fragmentShader}`.replace(`#include <opaque_fragment>`,`
      float facing = abs(dot(normalize(vViewPosition),normal));
      vec3 key = outgoingLight/max(diffuseColor.rgb,vec3(.003));
      float intensity = dot(key,vec3(.29,.59,.12));
      #if NUM_DIR_LIGHTS == 0 && NUM_POINT_LIGHTS == 0 && NUM_HEMI_LIGHTS == 0
        intensity = .68+.55*dot(normal,normalize(vec3(-.42,.82,.4)));
      #endif
      vec3 deep = inkCustom ? inkShade : diffuseColor.rgb*vec3(.29,.34,.43);
      vec3 tint = loadInk(inkPos*inkScale,diffuseColor.rgb,deep,(intensity-.23)*1.16,1.-facing);
      outgoingLight=mix(outgoingLight,tint,.87)+totalEmissiveRadiance*.87;
      #if defined(INK_BLOOM) || defined(INK_NEEDLE) || defined(INK_MAPLE) || defined(INK_SUMMER)
        // One continuous mass of wash across a spray, not a hard crease at
        // every change in the orientation of a leaf card.
        vec2 pos = inkPos.xz * 2.8 + vec2(inkPos.y*1.42,inkPos.y*.46);
        vec4 wet = texture2D(inkMap,pos);
        #ifdef INK_NEEDLE
          float i=clamp(.26 + .42*inkPos.y + (wet.r-.5)*1.36 + (wet.g-.5)*.52,0.,1.);
        #else
          float i=smoothstep(-.12,1.08,vSpray+.59*(wet.r-.5)+.43*(wet.g-.5)+.23*(inkPos.y-.74));
        #endif
        #ifdef INK_SUMMER
          vec3 green=mix(vec3(.013,.048,.039),vec3(.24,.394,.098),i*i);
          outgoingLight=mix(green,outgoingLight,.22)+vec3(.12,.084,.014)*smoothstep(.52,.88,wet.b)*i;
        #elif defined(INK_MAPLE)
          vec3 red = mix(vec3(.16,.009,.008),vec3(1.,.087,.024),i);
          vec3 gold = mix(vec3(.27,.033,.003),vec3(1.,.447,.054),i);
          float tip = smoothstep(.22,.79,wet.b+diffuse.g-.18);
          outgoingLight = mix(mix(red,gold,tip),outgoingLight,.2);
          #ifdef INK_WINTER_VEIL
            float veil=(1.-smoothstep(26.,44.,distance(cameraPosition,vec3(98.,63.,563.))))
              *smoothstep(16.,28.,length(vViewPosition));
            outgoingLight=mix(outgoingLight,vec3(.53,.57,.6)*(.82+.18*i),veil);
          #endif
        #elif defined(INK_BLOOM)
          vec3 rose=mix(vec3(.31,.052,.096),vec3(1.,.48,.47),smoothstep(.02,.68,i));
          vec3 petals=mix(rose,vec3(1.,.917,.826),smoothstep(.54,.97,i));
          outgoingLight=mix(petals,outgoingLight,.15);
        #else
          outgoingLight = mix(vec3(.009,.014,.019),vec3(.098,.147,.14),i*i)*.71 + .42*outgoingLight;
        #endif
      #endif
      #ifdef INK_BARK
        vec2 grainUV = vec2(inkPos.y*1.7, (inkPos.x-inkPos.z)*11.);
        float bristle = texture2D(inkMap,grainUV).g;
        outgoingLight = .004 + (.65 + bristle*1.22)*outgoingLight;
        #ifdef INK_CROWN_END
          outgoingLight+=vec3(.036,.018,.009)*bristle;
        #endif
      #endif
      #if defined(INK_GROVE) && defined(USE_MAP)
        #ifdef INK_CANE_TIPS
          // A dilute, distant stroke rather than a solid fringe over the ridge.
          float haze=smoothstep(12.,76.,length(vViewPosition));
          ${lg()?`            vec3 frond=cameraPosition-vViewPosition*mat3(viewMatrix);
            float tipLight=.42+.38*sin(1.1*frond.z+.59*frond.x-.65*frond.y)+.19*gust(frond);
              vec3 fresh=mix(vec3(.055,.228,.006),vec3(.75,1.06,.077),tipLight*tipLight);
            diffuseColor.rgb=mix(diffuseColor.rgb,fresh,.94*bower(frond));
`:``}
          outgoingLight=mix(mix(outgoingLight,diffuseColor.rgb,.58),vec3(.66,.68,.63),.59*haze);
          ${lg()?`            float vein=.72+.21*facing+.43*(texture2D(inkMap,inkPos.xz*.47+inkPos.y*.77).g-.4);
            outgoingLight=mix(outgoingLight,fresh*vein, .89*bower(frond));
`:``}
        #else
        if(vMapUv.x > .15) {
          // Opposing faces share one wet bloom, not a faceted normal response.
          float bloom = texture2D(inkMap,inkPos.xz*.32+inkPos.y*.19).r;
          vec3 wet = diffuseColor.rgb*(.26+.84*bloom);
          outgoingLight=mix(wet,outgoingLight,.25);
          #ifdef USE_COLOR
          if(vFanWash>.5 && vFanWash<1.5) {
            vec3 rose=mix(vec3(.49,.055,.045),vec3(1.,.71,.61),clamp(diffuseColor.g*1.22+bloom*.48,.0,1.));
            outgoingLight=mix(rose,diffuseColor.rgb,.18);
          } else if(vFanWash>1.5) {
            // Red ochre in the hollow of the spray, gold along sunlit tips.
            vec3 autumn=mix(vec3(.21,.013,.004),vColor.rgb,clamp(.24+diffuseColor.r*.66+bloom*.57,0.,1.));
            outgoingLight=mix(autumn,outgoingLight,.23);
          }
          #endif
          outgoingLight+=vec3(.031,.036,.041)*pow(1.-diffuseColor.a,2.);
        } else {
          vec2 flowUV=vec2(inkPos.y*.12,(inkPos.x+.57*inkPos.z)*.61);
          vec4 hair=texture2D(inkMap,flowUV);
          outgoingLight*=.38+smoothstep(.33,.68,hair.g)*1.25;
          outgoingLight+=vec3(.071,.077,.086)*smoothstep(.67,.88,hair.g)*hair.r;
        }
        #endif
      #endif
      ${lg()?`#if defined(INK_GROUND_COVER)
        vec3 mossPoint=cameraPosition-vViewPosition*mat3(viewMatrix);
        float fern=smoothstep(.01,.56,inkPos.y+vColor.g*.26+.14*sin(inkPos.y*8.+mossPoint.x*4.));
        vec2 fibre=texture2D(inkMap,inkPos.xz*.86+inkPos.y*vec2(.41,1.73)).rg;
        float rib=smoothstep(.16,.85,.56*facing+.74*fibre.g+.21*vColor.g);
        float tip=fern*(.32+.57*rib+.21*gust(mossPoint));
        vec3 olive=mix(vec3(.021,.052,.009),vec3(.405,.514,.044),tip*tip);
        olive*=.52+.7*gust(mossPoint)+.33*(fibre.r-.5);
        outgoingLight=mix(outgoingLight,olive,.84*bower(mossPoint));
#endif`:``}
      #include <opaque_fragment>
      ${lg()?`#if (defined(INK_CANE_TIPS) || defined(INK_GROUND_COVER))
        #ifdef INK_GROUND_COVER
          gl_FragColor.a=mix(gl_FragColor.a,.64-.36*tip,bower(mossPoint));
        #else
          gl_FragColor.a=mix(gl_FragColor.a,.27,bower(cameraPosition-vViewPosition*mat3(viewMatrix)));
        #endif
#endif`:``}
      // Nib pressure only: the depth-writing cutouts stay fully opaque.
      #if defined(INK_BLOOM) || defined(INK_MAPLE) || defined(INK_SUMMER)
        gl_FragColor.a=.17+.18*(1.-i);
      #elif defined(INK_BARK) && defined(INK_CROWN_END)
        gl_FragColor.a=.62;
      #endif
      ${rg}`),oh(e,`forest`,l===`bark`)},u}function a_(e,t=!1){let n=e[0].index!==null,r=new Set(Object.keys(e[0].attributes)),i=new Set(Object.keys(e[0].morphAttributes)),a={},o={},s=e[0].morphTargetsRelative,c=new W;c.morphTargetsRelative=s;let l=0;for(let u=0;u<e.length;++u){let d=e[u],f=0,p=0;if(n!==(d.index!==null))return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index `+u+`. All geometries must have compatible attributes; make sure index attribute exists among all geometries, or in none of them.`),null;for(let e in d.attributes){if(!r.has(e))return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index `+u+`. All geometries must have compatible attributes; make sure "`+e+`" attribute exists among all geometries, or in none of them.`),null;a[e]===void 0&&(a[e]=[]),a[e].push(d.attributes[e]),f++}if(f!==r.size)return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index `+u+`. Make sure all geometries have the same number of attributes.`),null;if(s!==d.morphTargetsRelative)return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index `+u+`. .morphTargetsRelative must be consistent throughout all geometries.`),null;for(let t in d.morphAttributes){if(!i.has(t))return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index `+u+`.  .morphAttributes must be consistent throughout all geometries.`),null;if(d.morphAttributes[t].length!==e[0].morphAttributes[t].length)return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index `+u+`. All geometries must have the same number of morph targets for the "`+t+`" morph attribute.`),null;o[t]===void 0&&(o[t]=[]),o[t].push(d.morphAttributes[t]),p++}if(p!==i.size)return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index `+u+`. Make sure all geometries have the same number of morph attributes.`),null;if(t){let e;if(n)e=d.index.count;else if(d.attributes.position!==void 0)e=d.attributes.position.count;else return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed with geometry at index `+u+`. The geometry must have either an index or a position attribute`),null;c.addGroup(l,e,u),l+=e}}if(n){let t=0,n=[];for(let r=0;r<e.length;++r){let i=e[r].index;for(let e=0;e<i.count;++e)n.push(i.getX(e)+t);t+=e[r].attributes.position.count}c.setIndex(n)}for(let e in a){let t=o_(a[e]);if(!t)return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the `+e+` attribute.`),null;c.setAttribute(e,t)}for(let e in o){let t=o[e][0].length;if(t!==0){c.morphAttributes=c.morphAttributes||{},c.morphAttributes[e]=[];for(let n=0;n<t;++n){let t=[];for(let r=0;r<o[e].length;++r)t.push(o[e][r][n]);let r=o_(t);if(!r)return console.error(`THREE.BufferGeometryUtils: .mergeGeometries() failed while trying to merge the `+e+` morphAttribute.`),null;c.morphAttributes[e].push(r)}}}return c}function o_(e){let t,n,r,i=-1,a=0;for(let o=0;o<e.length;++o){let s=e[o];if(t===void 0&&(t=s.array.constructor),t!==s.array.constructor)return console.error(`THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.array must be of consistent array types across matching attributes.`),null;if(n===void 0&&(n=s.itemSize),n!==s.itemSize)return console.error(`THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.itemSize must be consistent across matching attributes.`),null;if(r===void 0&&(r=s.normalized),r!==s.normalized)return console.error(`THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.normalized must be consistent across matching attributes.`),null;if(i===-1&&(i=s.gpuType),i!==s.gpuType)return console.error(`THREE.BufferGeometryUtils: .mergeAttributes() failed. BufferAttribute.gpuType must be consistent across matching attributes.`),null;a+=s.count*n}let o=new t(a),s=new H(o,n,r),c=0;for(let t=0;t<e.length;++t){let r=e[t];if(r.isInterleavedBufferAttribute){let e=c/n;for(let t=0,i=r.count;t<i;t++)for(let i=0;i<n;i++){let n=r.getComponent(t,i);s.setComponent(t+e,i,n)}}else o.set(r.array,c);c+=r.count*n}return i!==void 0&&(s.gpuType=i),s}function s_(e,t){if(t===0)return console.warn(`THREE.BufferGeometryUtils.toTrianglesDrawMode(): Geometry already defined as triangles.`),e;if(t===2||t===1){let n=e.getIndex();if(n===null){let t=[],r=e.getAttribute(`position`);if(r!==void 0){for(let e=0;e<r.count;e++)t.push(e);e.setIndex(t),n=e.getIndex()}else return console.error(`THREE.BufferGeometryUtils.toTrianglesDrawMode(): Undefined position attribute. Processing not possible.`),e}let r=n.count-2,i=[];if(t===2)for(let e=1;e<=r;e++)i.push(n.getX(0)),i.push(n.getX(e)),i.push(n.getX(e+1));else for(let e=0;e<r;e++)e%2==0?(i.push(n.getX(e)),i.push(n.getX(e+1)),i.push(n.getX(e+2))):(i.push(n.getX(e+2)),i.push(n.getX(e+1)),i.push(n.getX(e)));return i.length/3!==r&&console.error(`THREE.BufferGeometryUtils.toTrianglesDrawMode(): Unable to generate correct amount of triangles.`),e.setIndex(i),e.clearGroups(),e}return console.error(`THREE.BufferGeometryUtils.toTrianglesDrawMode(): Unknown draw mode:`,t),e}function c_(e){if(e){for(let t=0;t<e.length;t++)if(e[t].kind===`player`)return e[t]}}function l_(e){return e===`crate`||e===`barrel`||e===`stable-crates`||e===`stable-hay`}var u_=class{spans=[];add(e,t){this.spans.push(e,t)}write(e,t=!1){if(!t&&!this.spans.length)return;let n=new Uint8Array(e.attributes.position.count);for(let e=0;e<this.spans.length;e+=2)n.fill(1,this.spans[e],this.spans[e+1]);this.spans.length=0,e.setAttribute(`loose`,new H(n,1))}},d_=/void main\s*\(\s*\)\s*\{/;function f_(e){if(e.kind===`shogun`)return!e.boss||e.boss===`shogun`?4.5:3.6;switch(e.ninjaClass){case`phantom`:return 4.15;case void 0:case`blade`:case`archer`:return 3.3;default:return Math.max(e.height,2.45)}}function p_(e,t,n,r,i,a=1){let o=Math.hypot(n,r,i);for(let s=0;a&&s<t.length;s++){let c=t[s];if(c.kind===`player`||c.hp<=0||c.presence===0||c.awareness===`alert`)continue;let l=c.pos.x-e.x,u=c.pos.y+c.height*.5-e.y,d=c.pos.z-e.z,f=(l-n)**2+(d-i)**2;if(f>=1764)continue;let p=f_(c),m=l*l+u*u+d*d,h=(l*n+u*r+d*i)/Math.max(.001,o);if(h<=-p)continue;let g=Math.max(0,m-h*h),_=m<=p*p?0:o*(Math.sqrt(g*(m-p*p))-h*p)/m;a=Math.min(a,Math.max(_/2.4,G.smoothstep(f,1600,1764)))}return a}var m_=gh+_h+`
  uniform bool looseInkPass;
  uniform float looseFringe;
  varying vec4 vLoose;
  uniform vec4 looseChest;
`,h_=class{eye=new L;chest=new p(0,0,0,0);fringe={value:1};phase=0;reset(){this.phase=this.chest.w=0}update(e,t,n,r){if(!r?.on&&!this.phase)return;let i=c_(t);if(!i||!t||i.hp<=0)return this.reset();let a=i.pos,o=r?.on&&(r.at.x-a.x)**2+(r.at.z-a.z)**2<=4.00001&&Math.abs(r.at.y-a.y)<=1.5;this.phase=G.clamp(this.phase+Math.max(0,n)/(o?.095:-.12),0,1),this.eye.copy(e);let s=this.chest.set(a.x-e.x,a.y+.6*i.height-e.y,a.z-e.z,G.smoothstep(this.phase,0,1));this.phase&&(this.fringe.value=p_(e,t,s.x,s.y,s.z))}openAt(e){let t=e.x-this.eye.x,n=e.y-this.eye.y,r=e.z-this.eye.z,i=this.chest,a=t*i.x+r*i.z,o=i.x*i.x+i.z*i.z,s=(a+n*i.y)/(o+i.y*i.y);if(!i.w||a<=0||a>=o||s<=0||s>=1)return 0;let c=Math.hypot(t/s-i.x,n/s-i.y,r/s-i.z),l=Math.max(1.52,2.4*this.fringe.value),u=1.04+.51*(l-1.52)/.88;return i.w*(1-G.smoothstep(c,u,l))}bind(e){let t=lp(e);e.onBeforeCompile=e=>{e.uniforms.looseChest={value:this.chest},e.uniforms.looseFringe=this.fringe,e.uniforms.looseInkPass=t,e.vertexShader=`attribute float loose; varying vec4 vLoose;
`+e.vertexShader.replace(d_,`$&
        vLoose=vec4(position-cameraPosition,loose);`),e.fragmentShader=m_+e.fragmentShader.replace(d_,`$&
        float looseCut=0.;
        if(looseChest.w>0. && vLoose.w>.5 && beforePlayer(vLoose.xyz,looseChest.xyz)) {
          looseCut=looseChest.w*roundOpening(vLoose.xyz,looseChest.xyz,looseFringe);
          if(looseCut>1.-groveThreshold()) discard;
        }`).replace(`#include <colorspace_fragment>`,`if(looseInkPass) gl_FragColor.a*=1.-smoothstep(0.,.5/16.,looseCut);
          $&`)}}};function g_(e,t){return t.kind===`grass`&&t.tag===`shrub`&&t.scale>=2&&e.spawns.enemies.some(e=>e.ambush&&Math.hypot(e.pos.x-t.pos.x,e.pos.z-t.pos.z)<2)}function __(e){let t=e.detail,n=[`#57684e`,`#778250`,`#46604c`,`#849464`,`#668362`];for(let t=0;t<10;t++){let n=t*2.4,r=.05+t*.095,i=new L(.024*Math.sin(n),r,.024*Math.cos(n)-.136);e.pad(i,.372,.277,.385,`#384e3a`,10)}for(let r=0;r<(e.near?57:25);r++){let i=r*2.4,a=t.range(.264,.396),o=t.range(.04,1),s=new L(a*Math.sin(i),o,a*Math.cos(i)-.107);if(e.fan(s,t.range(.112,.21),t.pick(n),-i,t.range(.45,1.52)),e.near)for(let r=-2;r<=2;r++){let a=i+r*.51,o=t.range(.094,.25),c=s.clone().add(new L(o*Math.sin(a),t.range(-.15,.056),o*Math.cos(a)));e.blade(s,c,Math.PI/2-a,t.range(.015,.033),t.pick(n))}}}var e1=L,t1=(e,t,n)=>new e1(t*Math.cos(e),n,t*Math.sin(e)),n1=`#202328`,r1=class{near;detail;xyz=[];get vertexCount(){return this.xyz.length/3}colors=[];index=[];uv=[];color=new z;constructor(e,t){this.near=e,this.detail=t}point(e,t,n=.04,r=.04){this.uv.push(n,r),this.xyz.push(e.x,e.y,e.z),this.colors.push(this.color.r*t,this.color.g*t,this.color.b*t)}stem(e,t,n,r,i=n1,a=this.near?6:3){let o=t.clone().sub(e).normalize(),s=o.clone().cross(Math.abs(o.y)>.96?new e1(1,0,0):new e1(0,1,0)).normalize(),c=o.clone().cross(s),l=this.xyz.length/3;this.color.set(i);for(let i=0;i<a;i++){let u=2*Math.PI*i/a,d=s.clone().multiplyScalar(Math.cos(u)).addScaledVector(c,Math.sin(u)),f=this.detail.range(.6,1.65);this.point(e.clone().addScaledVector(d,n).addScaledVector(o,-.47*n),f),this.point(t.clone().addScaledVector(d,r).addScaledVector(o,.47*r),f);let p=l+i*2,m=l+(i+1)%a*2;this.index.push(p,m,p+1,m,m+1,p+1),i>0&&i<a-1&&this.index.push(l+1,p+1,m+1)}}fan(e,t,n,r,i){let a=t1(r,t*1.48,0),o=t1(r+1.57,t*Math.cos(i),t*Math.sin(i));this.color.set(n);let s=this.xyz.length/3;this.point(e.clone().add(new e1(0,t*.17,0)),.71,.594,.5);for(let t=0;t<4;t++){let n=t===0||t===3?-1:1,r=t<2?-1:1;this.point(e.clone().addScaledVector(a,n).addScaledVector(o,r),1.46+r*.61,.594+n*.4,.5+r*.49),this.index.push(s,s+(t+1)%4+1,s+t+1)}}pad(e,t,n,r,i,a){let o=this.detail,s=this.xyz.length/3;this.color.set(i),this.point(e.clone().add(new e1(0,n,0)),1.95),this.point(e.clone().add(new e1(0,-n*.7,0)),.44);for(let i=0;i<a;i++){let c=2*Math.PI*i/a,l=o.range(.74,1.2);this.point(e.clone().add(new e1(Math.cos(c)*t*l,n*o.range(-.43,.45),Math.sin(c)*r*l)),o.range(.59,1.41));let u=s+2+i,d=s+2+(i+1)%a;this.index.push(s,d,u,s+1,u,d)}}ivy(e,t,n,r,i){let a=this.detail,o=this.xyz.length/3,s=t1(n+Math.PI/2,r,0),c=a.range(-.49,.49),l=a.range(-.28,.28);this.color.set(i),this.point(e,.47);let u=this.near?5:2,d=o;for(let[n,i]of[[.12,.66],[.29,1],[.51,.93],[.72,.54],[.89,.24]]){let f=Math.sin(n*Math.PI),p=e.clone().lerp(t,n).addScaledVector(s,c*f);p.y+=r*.41*f;let m=this.xyz.length/3,h=this.near||n===.29||n===.72;for(let e of[-1,1]){let t=p.clone().addScaledVector(s,e*i*a.range(.84,1.1));t.y-=r*i*(.32+l*e+a.range(-.06,.09));let o=(e<0?.53:.96)*a.range(.67,1.36)+.24*n;h&&(e<0&&this.point(t,o),this.near&&(this.point(p.clone().lerp(t,.069),e<0?1.12:2.13),e<0&&this.point(p,.21+.14*f)),e>0&&this.point(t,o))}if(h){for(let e=0;e<u-1;e++){let t=m+e,n=d+e;d===o?this.index.push(o,t,t+1):this.index.push(n,t,n+1,n+1,t,t+1)}d=m}}let f=this.xyz.length/3;this.point(t,1.58);for(let e=0;e<u-1;e++)this.index.push(d+e,f,d+e+1)}blade(e,t,n,r,i){let a=this.xyz.length/3,o=e.clone().lerp(t,.46);o.y+=e.distanceTo(t)*.21;let s=t1(n+1.57,r,0);this.color.set(i),this.point(e,.48),this.point(o.clone().sub(s),.88),this.point(o.clone().add(s),1.12),this.point(t,1.8),this.index.push(a,a+1,a+2,a+1,a+3,a+2)}nib(e,t,n){let r=this.xyz.length/3,i=t1(n+1.57,.024,0);i.y=.009,this.color.set(`#405745`),this.point(e.clone().add(i),this.detail.range(.6,1.65)),this.point(e.clone().sub(i),this.detail.range(.6,1.65)),this.point(t,this.detail.range(.6,1.65)),this.index.push(r,r+1,r+2)}finish(){let e=new W;return e.setAttribute(`position`,new I(this.xyz,3)),e.setAttribute(`color`,new I(this.colors,3)),e.setAttribute(`uv`,new I(this.uv,2)),e.setIndex(this.index),e.computeVertexNormals(),e}},i1=3,a1=.83,o1=i1*a1;function s1(e,t,n,r,i){let a=e.detail,o=t.range(0,6.28),s=t.range(.6,2.1),c=[`#32393c`,`#566365`,`#616c72`,`#414747`],l=i===`summer`?[`#6c923f`,`#9db853`,`#597d3e`,`#38573b`]:i===`maple`?[`#ed6927`,`#c1361f`,`#f79522`,`#932918`]:[`#faaca0`,`#ee807b`,`#ffd2bd`,`#ed968e`],u=(t,r)=>{let i=()=>a.pick(n?l:c);if(n)for(let n=0;n<(e.near?4:2);n++){let o=n*2.4+t.x,s=t.clone().add(t1(o,r*a.range(.36,.81),r*a.range(.03,.54)));e.near&&e.stem(t,s,.026,.005,`#291e21`,3);let c=r*(e.near?a.range(.45,.81):.97);e.fan(s,c,i(),o,a.range(.46,1.4)),e.near&&e.fan(s,c*.86,i(),o+1.48,a.range(.1,1.24))}else{e.near&&e.pad(t,r*.27,r*.15,r*.24,i(),7);for(let n=0;n<(e.near?13:3);n++){let o=n*2.4,s=n<4?.1:a.range(.36,.92),c=t.clone().add(t1(o,r*s,r*a.range(-.11,.21)));e.fan(c,r*(n<4?.93:a.range(.44,.76)),i(),o,n===0?.03:a.range(.43,1.22))}}},d=new e1(0,-.48,0);for(let n=0;n<6;n++){let i=t1(n*1.047,t.range(.55,1.3),-.34);!r&&e.near&&e.stem(new e1(0,.42,0),i,.19,.019)}for(let i=1;i<=8;i++){let a=t1(o+t.range(-.16,.16),r?0:s*i/8+.28*Math.sin(i*1.76),i*a1),c=r?.315-i*.013:.288-i*.029;if(!r&&n&&a.add(t1(o+i*1.19,.29,0)),r?i>i1&&e.stem(d,a,.072,.055):e.stem(d,a,c+.055,c,n1,e.near?9:5),d=a,i<i1)continue;let l=i===8?1:2;for(let s=0;s<l;s++){let l=o+i*2.38+s*2.79+t.range(-.31,.31),d=(4.6-.45*i)*t.range(.71,1.21),f=a.clone().add(t1(l,d*.54,t.range(-.14,.55)));r&&n&&i===i1&&(f.y+=.66);let p=f.clone().add(t1(l+t.range(-.47,.47),d*.46,t.range(.34,.79))),m=c*(n?.65:1);e.near?(e.stem(a,f,m*.74,m*.45),e.stem(f,p,m*.51,.027)):e.stem(a,p,m*.7,.03),u(p,t.range(.72,1.23));let h=f.clone().add(t1(l+1.3,d*.34,t.range(.45,1.1)));e.stem(e.near?f:a.clone().lerp(p,.54),h,m*.44,.022),u(h,t.range(.45,.85))}}u(d.add(new e1(0,.32,0)),1.09)}function c1(e,t){let n=[`#284842`,`#315646`,`#51774a`,`#193938`];e.stem(new e1(0,2.9,0),new e1(0,10.24,0),.082,.015,`#422722`);for(let r=0;r<37;r++){let i=r/37,a=2.4*r+t.range(-.2,.2),o=3.8+6.25*i,s=(1-i)**.68,c=(.17+1.88*s)*t.range(.81,1.22),l=t.pick(n),u=new e1(0,o,0),d=t1(a,c,o-.33*s);e.near&&e.stem(u,d,.046*s+.013,.009,`#3b2d29`,3);let f=u.clone().lerp(d,.59);if(e.fan(f,.72*c,l,a,-.16),e.fan(f,.62*c,l,a+1.57,1.1),e.near)for(let t=0;t<5;t++){let r=a+(t%2?1:-1)*.94,i=u.clone().lerp(d,.29+.16*t),o=i.clone().add(t1(r,.37*c,-.4*c));e.blade(i,o,r,.079,l),e.fan(o,.31*c,e.detail.pick(n),r+.92,.96)}}}function l1(e,t,n,r,i){e.stem(new e1(0,n?4.1:-.45,0),new e1(0,8,0),.064,.014,`#485a43`);for(let n=0;n<12;n++){let a=n*2.4+t.range(-.3,.3),o=4.24+n*.312,s=1-.68*G.smoothstep(n,4,12),c=t.range(.68,1.22)*s,l=new e1(0,o,0),u=t1(a,c,o+t.range(.16,.48)),d=t.pick([`#859958`,`#5b8063`,`#98a45e`,`#517568`]),f=r&&n%3!=1;f&&(u.y-=(n%4==0?.55:.2)*s),i&&!e.near?e.nib(l,u,a):e.stem(l,u,.016,.004,`#405745`,3);for(let t=0;t<(e.near?7:3);t++){let n=l.clone().lerp(u,1-t*.105),r=a+(t%2?1:-1)*e.detail.range(.21,1.41),o=e.detail.range(.31,.72)*Math.sqrt(s)*(i?1.26:1),c=n.clone().add(t1(r,o,-o*e.detail.range(.16,.91)));if(f&&t<2){let n=Math.sqrt(s),r=l.clone().lerp(u,.07+t*.43),i=u.clone().add(t1(a+.41*t,(.12+t*.28)*n,-.13*t*n));e.blade(r,i,a+t*.37,(.35-t*.09)*n,t?`#cfdeee`:`#f3f9ff`)}else e.blade(n,c,r,i?e.near?.106:.151:e.near?.041:.064,d)}}}function u1(e){let t=new r1(!1,new o(218));if(e===`cedar`){for(let e=0;e<3;e++)for(let n of[0,1.57])t.fan(new e1(0,4.62+2.22*e,0),1.93-.39*e,`#315646`,n,1.49);return t.finish()}let n=e===`bamboo`,r=n?`#809478`:e===`summer`?`#698e44`:e===`maple`?`#da602b`:e===`blossom`?`#faa397`:`#424e51`;for(let e=0;e<3;e++){let i=t1(e*2.4,n?.12:.44,n?4.76+e*1.17:3.65+e*1.34),a=n?.84-.18*e:3.06-e*.44;for(let o of[0,Math.PI/2])t.fan(i,a,r,o+e,n?1.47:.96)}return t.finish()}function d1(e,t,n,r=!1,i=!1,a=!1){let s=new r1(n,new o(432+t)),c=new o(782+t*761);if(e===`pine`||e===`blossom`||e===`maple`||e===`summer`)s1(s,c,e!==`pine`,t===3,e);else if(e===`cedar`)c1(s,c);else if(e===`bamboo`)l1(s,c,t===3,r,a);else if(e===`sasa`)for(let e=0;e<5;e++){let t=e*2.4,r=t1(t,.077,-.09),i=t1(t,c.range(.14,.32),c.range(.39,.74)),a=r.clone().lerp(i,.59),o=c.pick([`#568069`,`#82934a`,`#6f8a65`,`#355849`]);n?s.stem(r,i,.014,.007,`#435540`,3):s.blade(r,i,t,.024,`#435540`);for(let e=0;e<(n?6:3);e++){let r=e%2?a:i,l=t+(e%3-1)*1.23,u=r.clone().add(t1(l,c.range(.26,.41),c.range(-.16,.09)));s.blade(r,u,l,n?.056:.087,o)}}else if(e===`scrub`)for(let e=0;e<7;e++){let t=e*2.4,r=new e1(0,-.2,0),a=t1(t+.27,.48,c.range(.48,.86)),o=t1(t,c.range(.66,1.16),c.range(.92,1.77)),l=c.pick([`#f36017`,`#cc3413`,`#ff9219`,`#ac2414`]);if(i&&!n?(s.blade(r,a,t,.054,n1),s.blade(a,o,t,.035,n1)):!i&&n&&(s.stem(r,a,.054,.035,n1,3),s.stem(a,o,.036,.012,n1,3)),n){let e=a.clone().lerp(o,.56).add(t1(t+1.46,.51,.27));s.stem(a,e,.028,.012,n1,3),s.fan(e,.53,`#dd4914`,t+.7,.84)}else i||s.blade(r,o,t,.064,n1);i&&n||s.fan(o,n||i?.67:.84,l,t,1.14),n&&s.fan(o,.59,l,t+1.53,.37)}else if(e===`fern`)for(let e=0;e<9;e++){let t=e*2.4,r=c.range(.36,.88),i=c.range(.27,.58),a=c.pick([`#40623c`,`#798750`,`#385543`,`#74804d`]),o=e=>t1(t,r*e,i*(e+Math.sin(e*2.92)*.66)-.035);if(!n)s.blade(o(0),o(1),t,.122,a);else for(let e=1;e<=8;e++){let n=e/8,r=o(n),i=.16*Math.sin(n*2.86);s.blade(o(n-.125),r,t,.009,`#596039`);for(let e of[-1,1]){let o=t+e*1.14;s.blade(r,r.clone().add(t1(o,i,.037-n*.068)),o,.024,a)}}}else if(e===`thicket`)__(s);else if(e===`bush`)for(let e=0;e<(n?12:5);e++){let t=c.range(.25,.49),n=e*2.4,r=t1(n,c.range(.09,.55),c.range(.19,.55));s.stem(new e1,r,.035,.018,n1,3),s.pad(r,t*.54,t*.54,t*.54,`#262c32`,5),s.fan(r,t*1.39,c.pick([`#46584b`,`#383e43`,`#747b54`]),n,1.04)}else for(let r=0;r<(n?29:9);r++){let n=r*2.4,i=t1(n,c.range(0,.19),-.068),a=c.range(.02,.49),o=i.clone().add(t1(n,a,c.range(.56,.91)-a*.74));if(e===`reeds`&&r%5==0)o.y+=.61,s.stem(i,o,.018,.009,`#544d39`,3),s.stem(o,o.clone().add(t1(n,.044,.23)),.04,.021,`#5e4938`,4);else{let r=e===`cover`&&t===1?[`#c9b254`,`#98aa58`,`#f4d679`]:[`#323638`,`#282a2f`,`#68645b`];s.blade(i,o,n,c.range(.016,.048),c.pick(r))}}let l=s.finish();return e===`cover`&&(l.computeBoundingBox(),l.scale(1.3,1/l.boundingBox.max.y,1.3)),l}function f1(e){let t=[];for(let n of e.points){let r=t.at(-1),i=new L(n.x,0,n.z);if(!r?.equals(i)){if(r&&(e.surface===`earth`||e.surface===`stone`)){let e=Math.ceil(r.distanceTo(i)/3.5);for(let n=1;n<e;n++)t.push(r.clone().lerp(i,n/e))}t.push(i)}}if(t.length<2||e.surface===`boards`||e.surface===`stairs`)return t;let n=new fn(t,!1,`centripetal`),r=[t[0]];for(let e=1;e<t.length;e++){let i=Math.ceil(t[e-1].distanceTo(t[e])/.38);for(let a=1;a<=i;a++){let o=a===i?t[e]:n.getPoint((e-1+a/i)/(t.length-1)),s=r.at(-1),c=Math.ceil(s.distanceTo(o)/.5);for(let e=1;e<=c;e++)r.push(e===c?o:s.clone().lerp(o,e/c))}}return r}var p1=class{path;i;start;total;joinStart;joinEnd;dx;dz;length;radius;minX;minZ;maxX;maxZ;turn;constructor(e,t,n,r,i,a=1,o=!1,s=!1){this.path=e,this.i=t,this.start=n,this.total=r,this.joinStart=o,this.joinEnd=s;let c=e.points[t-1],l=e.points[t];this.length=Math.hypot(l.x-c.x,l.z-c.z),this.dx=(l.x-c.x)/this.length,this.dz=(l.z-c.z)/this.length,this.radius=i;let u=e.points[Math.max(0,t-4)],d=e.points[Math.min(e.points.length-1,t+3)],f=l.x-u.x,p=l.z-u.z,m=d.x-c.x,h=d.z-c.z;this.turn=e.surface===`earth`?a*(f*h-p*m)/(Math.hypot(f,p)*Math.hypot(m,h)||1):0;let g=i*(1+.33*Math.abs(this.turn));this.minX=Math.min(c.x,l.x)-g,this.minZ=Math.min(c.z,l.z)-g,this.maxX=Math.max(c.x,l.x)+g,this.maxZ=Math.max(c.z,l.z)+g}inset(e,t){let n=this.path.points[this.i-1],r=(e-n.x)*this.dx+(t-n.z)*this.dz,i=(e-n.x)*this.dz-(t-n.z)*this.dx,a=Math.max(0,-this.turn*i)*.245,o=Math.max(0,-r,r-this.length),s=this.start+r;return Math.min(this.radius+a-Math.sqrt(o*o+i*i),this.joinStart?1/0:s+.18,this.joinEnd?1/0:this.total-s+.18)}};function m1(e,t,n){return e<=-n||t<=-n?Math.max(e,t):Math.max(e,t,Math.hypot(n+e,n+t)-n)}var h1=class{hunt;strokes=[];forks=[];constructor(e,t=[],n){if(this.hunt=n,!e)return;n&&(e=e.map(e=>e.surface===`boards`&&n.trails.includes(e.id)?{...e,surface:`earth`}:e));let r=e.find(e=>e.leg===2&&e.id===`court-approach`&&e.points.length>1&&e.points.every(t=>t.x===e.points[0].x)),i=e=>`${e.x},${e.z}`,a=new Map;if(n){for(let{id:t,surface:r,width:o,points:s}of e)if(r===`earth`&&o>0&&s.length>1)for(let e of[s[0],s.at(-1)]){let r=a.get(i(e));a.set(i(e),{ends:(r?.ends??0)+1,trail:!!r?.trail||n.trails.includes(t)})}}for(let[e,t]of a)if(t.trail&&t.ends>2){let[t,n]=e.split(`,`).map(Number);this.forks.push({x:t,z:n})}let o=e=>{let t=a.get(i(e));return!!t&&t.trail&&t.ends>1},s=t.filter(e=>e.tag===`bridge`||e.tag===`bridge-span`||e.tag===`ford-paving`||e.tag===`stepping-stone`||e.tag===`temple-step`);for(let n of e){if(!(n.width>0))continue;let e=f1(n);if(r&&n.id===`A2-floor`&&e.length>1&&e[0].x===r.points[0].x){let n=e[0],r=t.find(({tag:e,box:{min:t,max:r}})=>e===`gatehouse-lintel`&&Math.abs((t.x+r.x)*.5-n.x)<.001&&n.z<=t.z&&t.z-n.z<2);if(r)for(let t of e){let e=G.smoothstep(t.z-r.box.max.z,1,5);if(e===1)break;t.x=n.x+(t.x-n.x)*e}}let i={...n,points:e},a=[0];for(let t=1;t<e.length;t++){let n=e[t-1],r=e[t];a.push(a[t-1]+Math.hypot(r.x-n.x,r.z-n.z))}let c=a.at(-1),l=n.surface===`earth`,u=l&&o(n.points[0]),d=l&&o(n.points.at(-1)),f=e.at(-1),p=n.id===`spur-top`&&f&&r&&r.points[0].x===f.x&&r.points[0].z===f.z,m=n.id===`thousand-gates`&&t.find(({tag:t,box:n})=>t===`seal-lintel`&&e.some(({x:e,z:t})=>e>=n.min.x&&e<=n.max.x&&t>=n.min.z&&t<=n.max.z))?.box;for(let t=1;t<e.length;t++){let o=(a[t-1]+a[t])*.5,l=0,f=1;if(n.surface===`earth`){let{x:n,z:r}=e[t],i=1/0;for(let{box:{min:e,max:t}}of s){let a=Math.max(0,e.x-n,n-t.x),o=Math.max(0,e.z-r,r-t.z);i=Math.min(i,Math.max(a,o))}let a=G.smoothstep(Math.min(o,c-o),1.5,4.8)*G.smoothstep(i,2,8),u=.5+.5*Math.sin(.316*o+.68*Math.sin(.14*o));m&&(f=G.smoothstep(Math.max(m.min.z-r,r-m.max.z),3,6)),l=a*.15*u*u*f}let h=p?G.lerp(r.width,n.width,G.smoothstep(c-o,1,5)):n.width;this.strokes.push(new p1(i,t,a[t-1],c,h*.5*(1+l),f,u,d))}}}localMask(e){let t=new Map;for(let n of this.strokes)for(let r=Math.floor((n.minZ-e)/4);r<=Math.floor((n.maxZ+e)/4);r++)for(let i=Math.floor((n.minX-e)/4);i<=Math.floor((n.maxX+e)/4);i++){let e=i+r*65536,a=t.get(e);a?a.push(n):t.set(e,[n])}return(n,r)=>{let i=t.get(Math.floor(n/4)+Math.floor(r/4)*65536);return!!i&&this.overlaps(n,r,e,i)}}squares;near(e,t,n){if(!(n<=4))return this.strokes;if(!this.squares){this.squares=new Map;for(let e of this.strokes)for(let t=Math.floor((e.minZ-4)/8);t<=Math.floor((e.maxZ+4)/8);t++)for(let n=Math.floor((e.minX-4)/8);n<=Math.floor((e.maxX+4)/8);n++){let r=n+t*65536,i=this.squares.get(r);i?i.push(e):this.squares.set(r,[e])}}return this.squares.get(Math.floor(e/8)+Math.floor(t/8)*65536)??[]}overlaps(e,t,n,r=this.near(e,t,n)){for(let i of r)if(!(e<i.minX-n||e>i.maxX+n||t<i.minZ-n||t>i.maxZ+n)&&i.inset(e,t)>=-n)return!0;return!1}stoneFits(e,t,n){let r=n*.5+.01;for(let n of this.strokes)if(!(e<n.minX-r||e>n.maxX+r||t<n.minZ-r||t>n.maxZ+r)&&n.inset(e,t)>=-r*(1+.245*Math.abs(n.turn)))return!1;return!0}edging(e,t){let n=new o(e.seed^396506),{x:r,z:i}=e.pos,a=e.pos.y<t.height(r,i)-.03,s,c=-1/0;for(let e of this.strokes){if(e.path.surface!==`earth`||r<e.minX-2||r>e.maxX+2||i<e.minZ-2||i>e.maxZ+2)continue;let t=e.inset(r,i);t>c&&(s=e,c=t)}if(!s||c<-1.4||c>.9)return;let l=s.path.points[s.i-1],u=Math.sign((r-l.x)*s.dz-(i-l.z)*s.dx),d=a?G.clamp(e.scale*1.85,.39,.72):e.scale,f=c+d*.5+n.range(.035,.22);for(let n=0;n<4;n++,f+=.09){let n=r+u*f*s.dz,a=i-u*f*s.dx;if(this.stoneFits(n,a,d))return{...e,scale:d,pos:{x:n,z:a,y:t.height(n,a)}}}}stones(e,t){let n=[];for(let r of e.decor)if(r.kind===`rock`&&r.tag===`path-edge`){let e=this.edging(r,t);e&&n.push(e)}if(!n.length)return n;let r=e.spawns.player,i=new o(e.backdrop.seed^18785),a=n.filter(e=>Math.hypot(e.pos.x-r.x,e.pos.z-r.z)<34);if(!a.length)return n;let s=e.decor.filter(e=>e.kind===`bamboo`&&Math.hypot(e.pos.x-r.x,e.pos.z-r.z)<34);for(let o of this.strokes){let c=o.path.points[o.i-1];if(!(o.path.id!==`grove`||Math.hypot(c.x-r.x,c.z-r.z)>30))for(let r of[-1,1]){let l=r*(o.radius+i.range(.35,.54)),u=c.x+o.dz*l,d=c.z-o.dx*l;if(a.some(e=>Math.hypot(e.pos.x-u,e.pos.z-d)<1.51)||t.normal(u,d).y<.94||s.some(e=>Math.hypot(e.pos.x-u,e.pos.z-d)<.47)||e.solids.some(({box:{min:e,max:t}})=>u>e.x-.4&&u<t.x+.4&&d>e.z-.4&&d<t.z+.4)||e.rivers.some(e=>{let t=hr(e,u,d);return t&&t.dist<t.halfWidth+.42}))continue;let f={kind:`rock`,tag:`path-edge`,id:-1-n.length,seed:i.int(1,1e5),pos:{x:u,z:d,y:t.height(u,d)},yaw:i.range(0,6.28),scale:i.range(.5,.65)};this.stoneFits(u,d,f.scale)&&(n.push(f),a.push(f))}}return n}texture(e,t=[],n=[],r,i){let a=(e.cols-1)*e.cellSize,o=(e.rows-1)*e.cellSize,s=Math.min(2048,Math.ceil(a*6)),c=Math.min(2048,Math.ceil(o*6)),l=s/a,u=c/o;if(!this.strokes.some(e=>e.path.surface===`earth`||e.path.surface===`stone`))return;let d=this.hunt?4:2,f=new Uint8Array(d*s*c),p=new Set(this.hunt?.trails);for(let t of[!1,!0])for(let n of this.strokes){let{surface:r,main:a}=n.path;if(t!==(r===`stairs`||r===`boards`))continue;let o=Math.max(0,Math.floor((n.minX-e.originX-.35)*l)),m=Math.min(s,Math.ceil((n.maxX-e.originX+.35)*l)),h=Math.max(0,Math.floor((n.minZ-e.originZ-.35)*u)),g=Math.min(c,Math.ceil((n.maxZ-e.originZ+.35)*u)),_=r===`earth`?p.has(n.path.id)?2:0:1,v=a||_===2,y=_===2&&i?.(n.path.id),b=Math.min(.34,n.radius*.24);for(let r=h;r<g;r++)for(let i=o;i<m;i++){let a=e.originX+(i+.5)/l,o=e.originZ+(r+.5)/u;if(t){let e=n.path.points[n.i-1],t=(a-e.x)*n.dx+(o-e.z)*n.dz;if(t>=0&&t<=n.length&&Math.abs((a-e.x)*n.dz-(o-e.z)*n.dx)<=n.radius){let e=d*(i+r*s);f.fill(0,e,e+d)}continue}let c=n.inset(a,o);if(c<=-b)continue;let p=G.smoothstep(c,-b,b),m=G.smoothstep(c/n.radius,.35,.93),h=d*(i+r*s)+_,g=Math.round(p*((v?186:133)+m*69));f[h]=Math.max(f[h],g),y&&(f[h-2]=Math.max(f[h-2],g))}}for(let t of this.forks){let n=new Map;for(let e of this.strokes)if(e.path.surface===`earth`&&p.has(e.path.id)&&e.maxX>t.x-9&&e.minX<t.x+9&&e.maxZ>t.z-9&&e.minZ<t.z+9){let t=n.get(e.path.id);t?t.push(e):n.set(e.path.id,[e])}let r=i&&[...n.keys()].some(i),a=Math.max(0,Math.floor((t.z-9-e.originZ)*u)),o=Math.min(c,Math.ceil((t.z+9-e.originZ)*u)),m=Math.max(0,Math.floor((t.x-9-e.originX)*l)),h=Math.min(s,Math.ceil((t.x+9-e.originX)*l));for(let i=a;i<o;i++)for(let a=m;a<h;a++){let o=e.originX+(a+.5)/l,c=e.originZ+(i+.5)/u,p=Math.hypot(o-t.x,c-t.z);if(p>9)continue;let m=-1/0,h=-1/0,g=1;for(let e of n.values()){let t=-1/0,n=1;for(let r of e){let e=r.inset(o,c);e>t&&(t=e,n=r.radius)}t>m?(h=m,m=t,g=n):t>h&&(h=t)}let _=2.4*(1-G.smoothstep(p,6,9));if(_<=0||h<=-_)continue;let v=m1(m,h,_),y=Math.min(.34,g*.24);if(v<=m+1e-6||v<=-y)continue;let b=G.smoothstep(v,-y,y),x=G.smoothstep(v/g,.35,.93),S=d*(a+i*s)+2;f[S]=Math.max(f[S],Math.round(b*(186+x*69))),r&&(f[S-2]=Math.max(f[S-2],f[S]))}}for(let{tag:n,leg:r,group:i,box:{min:a,max:o}}of t){if(n!==`bridge`&&n!==`bridge-span`&&n!==`temple-step`)continue;let t=this.hunt&&n===`bridge`&&r===4&&i===9632?Math.max(.5,1/u):0,p=Math.max(0,Math.ceil((a.x-e.originX)*l-.5)),m=Math.min(s,Math.ceil((o.x-e.originX)*l-.5)),h=Math.max(0,Math.ceil((a.z+t-e.originZ)*u-.5)),g=Math.min(c,Math.ceil((o.z-t-e.originZ)*u-.5));if(!(m<=p))for(let e=h;e<g;e++)f.fill(0,d*(e*s+p),d*(e*s+m))}let m=new pr(e),h={dist:0,halfWidth:0,surfaceY:0,along:0};for(let t of n)for(let n=1;n<t.points.length;n++){let r=t.points[n-1],i=t.points[n],a=Math.max(t.widths[n-1],t.widths[n])/2,o=Math.max(0,Math.floor((Math.min(r.x,i.x)-a-e.originX)*l)),p=Math.min(s,Math.ceil((Math.max(r.x,i.x)+a-e.originX)*l)),g=Math.max(0,Math.floor((Math.min(r.y,i.y)-a-e.originZ)*u)),_=Math.min(c,Math.ceil((Math.max(r.y,i.y)+a-e.originZ)*u));for(let n=g;n<_;n++)for(let r=o;r<p;r++){let i=d*(n*s+r);if(!f[i]&&!f[i+1]&&(d===2||!f[i+2]))continue;let a=e.originX+(r+.5)/l,o=e.originZ+(n+.5)/u,c=_r(t,a,o,h);c&&c.dist<=c.halfWidth&&m.height(a,o)<c.surfaceY&&f.fill(0,i,i+d)}}for(let{pos:t,island:n}of this.hunt?.clearings??[])if(n){let r=t.x-e.originX,i=t.z-e.originZ;for(let e=Math.max(0,Math.floor((i-n)*u));e<Math.min(c,(i+n)*u);e++)for(let t=Math.max(0,Math.floor((r-n)*l));t<Math.min(s,(r+n)*l);t++)((t+.5)/l-r)**2+((e+.5)/u-i)**2<=n**2&&(f[d*(t+e*s)+2]=0)}if(this.hunt&&r)for(let t=0;t<r.length;t+=4){let n=r[t]-e.originX,i=r[t+2]-e.originZ,a=.67+.54*r[t+3];for(let e=Math.max(0,Math.floor((i-.56)*u));e<Math.min(c,(i+.56)*u);e++)for(let t=Math.max(0,Math.floor((n-.4)*l));t<Math.min(s,(n+a)*l);t++){let r=(t+.5)/l-n,o=(e+.5)/u-i+.17*r,c=Math.exp(-((r<0?12:2/(a*a))*r*r+9*o*o)),d=4*(t+e*s)+3;f[d]=Math.max(f[d],Math.round(255*c))}}let g=new me(f,s,c,this.hunt?un:P);return g.magFilter=_t,g.minFilter=ln,g.generateMipmaps=!0,g.needsUpdate=!0,g}};function g1(e,t,n){let r=[],i=[],a=[],s=new o(n*377+91).range(-.75,.75),c=Math.max(24,Math.ceil(Math.PI/Math.acos(1-45e-5/e))),l=Math.min(.11,e*.15,t*.064),u=Math.min(.06,t*.04);for(let n=0;n<c;n++){let o=2*Math.PI*n/c,d=Math.cos(o),f=Math.sin(o),p=Math.sin(o+.52+s),m=Math.cos(o-s-1.12),h=Math.sin(3*o+s)+.41*Math.cos(7*o),g=h>0?.94:-.84,_=Math.sin(o*2+s),v=G.clamp(.695+.13*h,.59,.85),y=Math.max(0,1-Math.abs(m)*4),b=t-u*G.clamp(.5-.8*p-.18*g+.42*y,0,1),x=t-u*(.16-.1*p-.05*g),S=[0,t*(.26+.08*_),t*(.44+.06*_),t*(.52+.05*_),t*v,t*(.89+.02*p),b,x],C=[1,g,.22*g-.75,1,.83*g,-.96,0],w=[.08,.14,.13,.39,.19+.13*g,.29+.16*p,.47+.26*p,.63];for(let o=0;o<8;o++){let s=o===7?e*.63:e+l*C[o];r.push(s*d,S[o],s*f),i.push(.5+.36*m*s/e,w[o],S[o]/t);let u=8*n+o,p=8*((n+1)%c)+o;o&&a.push(u-1,u,p-1,p-1,u,p),o===7&&a.push(u,8*c,p),o||a.push(u,p,8*c+1)}}r.push(0,t-.25*u,0,0,0,0),i.push(.5,.31,.97,.5,.05,0);let d=new W;return d.setAttribute(`position`,new I(r,3)),d.setAttribute(`patina`,new I(i,3)),d.setIndex(a)}function _1(e,t,n,r=e,i=!1){let a=new o(n),s=a.range(0,Math.PI*2),c=Math.max(10,2*Math.ceil(Math.PI*.63/Math.acos(1-Math.min(.028/e,.4)))),l=e*(1-Math.cos(1.26*Math.PI/c)),u=.098-l,d=[],f=[],p=[],m=5*c,h=Math.min(.028,t*.09),g=n%3,_=e=>s+2*Math.PI*(e+e%2*.26)/c,v=e=>f.push(.69*e,.72*e,.76*e);for(let n=0;n<c;n++){let r=_(n),o=Math.cos(r),f=Math.sin(r),y=Math.sin(3*r+s),b=Math.sin(2*r-s),x=a.next(),S=Math.cos(r-2*s),C=G.clamp(.5+.44*S+.18*b-.13*y,0,1),w=g===0?C:g===1?C>.6?1:.16:1-(1-C)**2,T=G.clamp(-1.76*S+.55*y+.42*b,-1,1),E=u*(.69+.22*w+.09*x),D=Math.min(1.28*e,t*.68)*(.52+.39*w+.09*x),O=t-Math.max(D,1.2*h),k=[0,O*(.47+.21*b+.16*x),O,t+h*T,t+h*(.81*T+.17*y)],A=Math.min(e*.4,t*.21,.119-l),j=G.smoothstep(Math.cos(r-s)+.26*y,-.81,.55),ee=A*j,M=A*G.smoothstep(j+.25*b+.2*x,.21,.87),N=[-ee,-A*(.5+.5*y),-M,-E],P=[.04,.23+.14*b,.47+.29*y,.87+.1*y,.99];if(i){let e=Math.sin(5*r+s)+.53*b;N[1]=-A*(e>0?.09:.98),N[2]=-A*(e>.28?.99:.05),P[1]=.16+.21*x,P[2]=.24+.34*j+.21*e,P[3]=.39+.19*T+.23*j,P[4]=.71+.22*S-.14*b}for(let t=0;t<k.length;t++){let r=t===4,i=r?.55*(e-E):e+Math.min(0,N[t]);d.push(i*o,k[t],i*f),v(P[t]*(.76+.24*x+.19*S));let a=n*k.length+t,s=(n+1)%c*k.length+t;t&&t!==3&&p.push(a-1,a,s-1,s-1,a,s),r&&p.push(a,m,s),t||p.push(a,s,m+1)}}d.push(-e*.12*Math.cos(s*2),t+h,-e*.12*Math.sin(s*2),0,0,0),v(1),v(.035);let y=r>128?18e-6:32e-6,b=m+2,x=2*Math.acos(1-y/e);for(let n=0;n<c;n++){let r=n*5+5-2,a=(n+1)%c*5+5-2,o=_(n),l=_(n+1)-o,u=Math.ceil(l/x);for(let f=0;f<u;f++){let m=f/u,g=Math.cos(o+l*m),_=Math.sin(o+l*m),y=d.length/3,x=n===c-1&&f===u-1?b:y+1,S=Math.max(0,Math.cos(4*(o+l*m)-s))**2,C=G.lerp(d[3*r+1],d[3*a+1],m)*(1-S)+S*(t-h);d.push(e*g,C,e*_),v((i?.35:.59)+.26*Math.cos(l*m+o+s)-.14*S);let w=f<u/2?r:a;p.push(w-1,y,x,y,w,x),f===Math.ceil(u/2)-1&&p.push(r-1,x,a-1,x,r,a)}}let S=new W;return S.setAttribute(`position`,new I(d,3)),S.setAttribute(`patina`,new I(f,3)),S.setIndex(p)}function e0(e,t,n){let r=new o(n).range(0,Math.PI*2),i=Math.max(32,Math.ceil(Math.PI/Math.acos(e/(e+.003)))),a=[],s=[],c=[],l=e/Math.cos(Math.PI/i),u=Math.min(.035,e*.12),d=[0,.24,.45,.61,.72,.93,1],f=[-.9,-.25,.64,.93,.52,-.46,0];for(let n=0;n<d.length;n++)for(let o=0;o<i;o++){let p=d[n],m=o*2*Math.PI/i,h=.5+.25*Math.cos(5*m+r)+.25*Math.sin(m*11-r),g=t*(p+Math.sin(Math.PI*p)*(.068*Math.sin(3*m+r)+.043*h)),_=m+f[n]*.9/i,v=(_+r+.62*p)*12/(2*Math.PI),y=Math.sin(Math.floor(v)*47.31+r),b=1-(v-Math.floor(v)),x=.14+.43*f[n]*Math.cos(m+r)+.19*y+.34*Math.sin(5*m+r-7*p)+b**3,S=p===1?l:e-u*G.clamp(x,0,1),C=Math.cos(_)*S,w=Math.sin(_)*S;a.push(C,g,w),s.push((.64+.26*y+.2*(h-.5))*(1-b**2),.5+C/(2*l),.5+w/(2*l));let T=n*i+o,E=n*i+(o+1)%i;n&&c.push(T-i,T,E,T-i,E,E-i),p===1&&c.push(T,i*d.length,E),n||c.push(T,E,i*d.length+1)}a.push(0,t,0,0,0,0),s.push(.51,.5,.5,.16,.5,.5);let p=new W;return p.setAttribute(`position`,new I(a,3)),p.setAttribute(`patina`,new I(s,3)),p.setIndex(c)}function t0(e,t,n){let r=new o(n),i=n%2*Math.PI-.32+.74*Math.sin(n*2.4),a=e/Math.cos(Math.PI/16),s=[],c=[],l=[],u=[.96,.04,.52,.28][n%4],d=r.range(.018,.027),f=r.range(.009,.036),p=r.int(3,5);for(let n=0;n<16;n++){let o=n*Math.PI*2/16,m=o+i,h=Math.cos(m),g=Math.sin(m),_=Math.cos(o),v=.5+.5*Math.cos(p*o+i),y=r.next(),b=y>.78?.115:.023*y,x=2*_*_-1,S=.098*_+.141*x+.195*u-.024+.067*v-b,C=G.clamp(S,-.146,.277),w=.093+.062*v+.029*y,T=.5+.5*Math.cos(o+.4*Math.sin(i)),E=a+.022*y*v,D=-d*_,O=t+D-.01*y,k=G.clamp(.25*C,-.024,.037),A=[0,t-.36,t-.24,t-w,t-.04,O,t+.82*D+.009*(v-.5),t+.46*D+f*.56],j=[e*.94,e+.91*C,e+C,e+G.lerp(k,C,(w-.04)/.2)-.045*(1-T)*y,e+k,E,e*(.92-.29*T-.075*y),e*(.39+.1*v)],ee=[.12,.06,.14+.33*v,.2+.5*v-.16*y,.13+.54*v,.16+.59*v,.81-.5*y,.86+.14*v];for(let e=0;e<8;e++){let t=n*8+e,r=(n+1)%16*8+e;s.push(h*j[e],A[e],g*j[e]),c.push(ee[e],.5+.5*h*j[e]/a,.5+.5*g*j[e]/a),e&&l.push(t-1,t,r-1,r-1,t,r),e===7&&l.push(t,128,r),e||l.push(t,r,129)}}s.push(-e*.13*Math.cos(i),t+f,-e*.13*Math.sin(i),0,0,0),c.push(1,.5,.5,.12,.5,.5);let m=new W;return m.setAttribute(`position`,new I(s,3)),m.setAttribute(`patina`,new I(c,3)),m.setIndex(l)}function n0(e){let t=new o(e),n=t.range(.67,.96),r=t.range(-.14,.14),i=new z(t.pick([`#e3d7be`,`#c5cbd0`,`#d9cfbc`,`#c5c1b6`])),a=[],s=[],c=[],l=(e,t,n,r)=>{a.push(e,t,n),s.push(r*i.r,r*i.g,r*i.b)};for(let e=0;e<8;e++){let i=e*Math.PI/4+(e%4?t.range(-.13,.13):0),a=e%4?t.range(.43,.5):.5,o=a*Math.cos(i),s=a*n*Math.sin(i),u=.17*o+r*s;l(.77*o,-.42,.77*s,.035),l(o,.15+u,s,.075),l(.89*o,.55+u+t.range(-.08,.08),.89*s,t.range(.29,.56)),l(.55*o+r,.85+u,.55*s,t.range(.73,1.08));let d=e*4,f=(e+1)%8*4;for(let e=0;e<3;e++)c.push(d+e,d+e+1,f+e,f+e,d+e+1,f+e+1);c.push(d+3,32,f+3,d,f,33)}l(r,1,0,1.11),l(0,-.48,0,.035);let u=new W;return u.setAttribute(`position`,new I(a,3)),u.setAttribute(`patina`,new I(s,3)),u.setIndex(c)}function r0(e,t,n,r){let i=new o(r),a=[],s=[],c=[],l=(e,t,n,r,i,o)=>{a.push(e,t,n),s.push(r,i,o)};for(let r=0;r<4;r++){let a=r%2?n:e,o=r<2?1:-1,s=Math.max(2,Math.min(12,Math.ceil(a/i.range(.95,1.86)))),c=i.range(-.62,.62);for(let a=0;a<s;a++){let u=i.range(.11,.79),d=i.range(.27,.87),f=i.range(.25,.77);for(let p of[0,i.range(.04,.21),f,i.range(.82,.96)]){let f=2*(a+p)/s-1,m=a===0&&p===0,h=Math.min(.27*t,u*i.range(.35,2.1)),g=m?i.range(.48,.65):i.range(.63,.98),_=i.range(.16,.9),v=p===0?i.range(.61,1):0,y=[0,0,0,.09,.14+.41*_,.04+.95*_,.72+.21*_,1],b=[0,t*.27,t*.61,t-h,t-h*.23,t,t,t],x=m?[.12,.22,.69,.08,.34,.22,.12,.79]:[.16,.5,.53,d,i.range(.11,.72),_,i.range(.11,.58),i.range(.53,.9)];for(let i=0;i<8;i++){let a=o*(f+c*Math.max(0,1-b[i]/(t*.61))*(1-Math.abs(f))),s=i===7?g*.85:i===6?g:1,u=r%2?o:a,d=r%2?a:-o,p=m?0:i===7?.12:i===1||i===2?.28:1;l(u*e*.5*s,b[i],d*n*.5*s,x[i],v*p,y[i])}}}}let u=a.length/3;l(0,0,0,.25,0,0),l(0,t,0,.53,0,1);for(let e=0;e<u;e+=8){let t=(e+8)%u;for(let n=1;n<8;n++)c.push(e+n-1,e+n,t+n-1,t+n-1,e+n,t+n);c.push(e,t,u,e+8-1,u+1,t+8-1)}let d=new W;return d.setAttribute(`position`,new I(a,3)),d.setAttribute(`patina`,new I(s,3)),d.setIndex(c)}function i0(e,t,n,r,i){let a=new o(r),s=[],c=[],l=[],u=(e,t,n,r=0)=>{s.push(e,t,n),l.push(r)},d=(e,t,n)=>c.push(e-n,e,t,e-n,t,t-n);if(i===`loose`){let r=a.range(-.37,.37),i=a.range(-.18,.18),o=Array.from({length:8},()=>a.range(.76,1.06));for(let s=0;s<4;s++)for(let l=0;l<8;l++){let f=l*Math.PI/4,p=Math.cos(f),m=Math.sin(f),h=[0,.36,.82,1][s],g=[1,1.1,.94,.62][s]*o[l]*a.range(.87,1.08)/Math.sqrt(Math.max(Math.abs(p),Math.abs(m)));u((p*g+r*h)*e*.5,(h+i*p+a.range(-.043,.043))*t,m*g*n*.5);let _=s*8+l,v=s*8+(l+1)%8;s&&d(_,v,8),s===3&&c.push(_,32,v),s||c.push(_,v,33)}u(0,1.13*t,0),u(0,0,0)}else{let r=[];for(let t=0;t<4;t++){let i=Math.min(24,Math.max(2,Math.ceil((t%2?n:e)/a.range(.58,1.04)))),o=a.range(.21,.54)*a.pick([-1,1]);for(let e=0;e<i;e++){let n=a.range(.28,.74),s=a.range(.07,.43),c=a.range(.28,1);for(let l of[0,.1,n,.93]){let n=(2*(e+l)/i-1)*(t<2?1:-1),u=t<2?-1:1,d=t%2?-u:n,f=t%2?n:u,p=l===0;r.push({x:d,z:f,lip:p?.001:a.range(.013,.032),drop:s*a.range(.65,1.22),lean:o*Math.min(1,1.6/i),shade:p?.018:c*a.range(.68,1)})}}}let i=r.length,o=[];for(let s=0;s<6;s++)for(let l=0;l<i;l++){let{x:f,z:p,lip:m,drop:h,shade:g,lean:_}=r[l],v=[0,.22+.095*f,1-h-.075,1-h,1-h*.12,1][s],y=[.001,a.range(.001,.022),.001,m,m,m>.012?m*1.14:3e-4][s],b=_*[1,.78,.55,.26,.12,0][s],x=Math.min(.014,e*.03,n*.03)*[.49,1,.83,.41,.19,0][s],S=r[(l+1)%i],C=r[(l+i-1)%i],w=s<5&&Math.abs(f*p)===1,T=s<5&&(Math.abs(S.x*S.z)===1||Math.abs(C.x*C.z)===1),E=(e,t)=>{let n=e+b*(1-Math.abs(e));return w?e*(t-x):T?Math.abs(e)===1?e*(t+.036):Math.sign(e)*Math.max(Math.abs(n)*t,t-.055):n*(t+y)},D=E(f,e*.5),O=E(p,n*.5);s===5&&o.push(new sr(D,O)),u(D,t*v,O,g*[.55,.99,.16,.9,.51,.49][s]);let k=s*i+l,A=s*i+(l+1)%i;s?d(k,A,i):c.push(k,A,6*i)}for(let[e,t,n]of nt.triangulateShape(o,[]))c.push(5*i+e,5*i+n,5*i+t);u(0,0,0);for(let r=0;r<4;r++){let i=(r%2?n:e)/2,o=(r%2?e:n)/2,s=r<2?1:-1,d=(e,t,n,i)=>{let a=s*e,c=s*(o+n);r%2?u(c,t,a,i):u(a,t,-c,i)};for(let e=-i;e<i;){let n=Math.min(a.range(.42,1.17)*Math.max(1,i/9),i-e),r=e,o=e+n,s=e+a.range(.16,.87)*n,u=t-a.range(.002,Math.min(.042,t*.15)),f=u*a.range(.18,.76),p=u-Math.min(.06,t*.14),m=a.range(.54,1),h=l.length;d(r,f,-.017,.09),d(s,f+(p-f)*.32,.037,.23),d(o,f*.87,-.016,.12),d(r,p-t*.07,-.015,.31),d(s,p,.035,m),d(o,p-t*.17,-.017,.29),d(s,u,-.024,.48);for(let e of[0,3,1,1,3,4,1,4,2,2,4,5,3,6,4,4,6,5])c.push(h+e);if(e+=n*a.range(.59,.86),i-e<.18)break}}}let f=new W;if(f.setAttribute(`position`,new I(s,3)),i!==`loose`){let t=[];for(let r=0;r<l.length;r++)t.push(l[r],.5+s[3*r]/e,.5+s[3*r+2]/n);f.setAttribute(`patina`,new I(t,3))}return f.setIndex(c)}var a0=.5,o0=e=>Math.ceil(e/a0-.5),s0=e=>Math.floor(e/a0-.5),c0=e=>(e+.5)*a0,l0=class{parts=[];place(e,t){for(let n of this.parts)n(e,t)}};function u0(e,t,n,r,i,a){let o=0;for(let s=0;s<n;s++){let c=e[s],l=e[(s+1)%n],u=c[r]-i,d=l[r]-i;u*a>=0&&t[o++].copy(c),u*d<0&&t[o++].lerpVectors(c,l,u/(u-d))}return o}function d0(e,t,n,r,i,a,o){if(r===i)return;let s=new L,c=new L,l=new L,u=(e,r)=>{e.fromArray(t,n[r]*3),e.set(Math.fround(e.x),Math.fround(e.y),Math.fround(e.z)),o&&e.applyMatrix4(o)},d=new gn,f=new gn;o&&(a+=Math.atan2(o.elements[8],o.elements[0]));let p=Math.cos(a),m=Math.sin(a),h=Math.abs(m*p)>1e-6,g=(e,t)=>c.set(e*p-t*m,0,e*m+t*p);for(let e=r;e<i;e++)u(s,e),d.expandByPoint(s),h&&f.expandByPoint(g(s.x,s.z));let{min:_,max:v}=d,y=o0(_.x),b=o0(_.z),x=s0(v.x)-y+1,S=s0(v.z)-b+1;if(!x||!S)return;let C=new Float64Array(x*S).fill(1/0),w=new Float64Array(x*S).fill(-1/0),T=new Uint8Array(x*S),E=()=>Array.from({length:8},()=>new L),D=E(),O=E(),k=e=>G.clamp(Math.floor(e/a0),y,y+x-1),A=e=>G.clamp(Math.floor(e/a0),b,b+S-1);for(let e=r;e<i;e+=3){u(s,e),u(c,e+1),u(l,e+2);let t=c.x-s.x,n=c.z-s.z,r=l.x-s.x,i=l.z-s.z,a=t*i-n*r;if(Math.abs(a)<1e-12)continue;let o=k(Math.min(s.x,c.x,l.x)),d=k(Math.max(s.x,c.x,l.x)),f=A(Math.min(s.z,c.z,l.z)),p=A(Math.max(s.z,c.z,l.z));for(let e=f;e<=p;e++)for(let u=o;u<=d;u++){let o=(e-b)*x+u-y,d=c0(u)-s.x,f=c0(e)-s.z,p=(d*i-f*r)/a,m=(f*t-d*n)/a;p>=-1e-8&&m>=-1e-8&&p+m<=1.00000001&&(T[o]=1),D[0].copy(s),D[1].copy(c),D[2].copy(l);let h=u0(D,O,3,`x`,u===y?_.x:u*a0,1);h=u0(O,D,h,`x`,u===y+x-1?v.x:(u+1)*a0,-1),h=u0(D,O,h,`z`,e===b?_.z:e*a0,1),h=u0(O,D,h,`z`,e===b+S-1?v.z:(e+1)*a0,-1);for(let e=0;e<h;e++)C[o]=Math.min(C[o],D[e].y),w[o]=Math.max(w[o],D[e].y)}}for(let e=0;e<C.length;e++)T[e]||(C[e]=1/0);for(let t=0;t<S;t++)for(let n=0;n<x;){let r=t*x+n;if(C[r]===1/0){n++;continue}let i=Math.floor(C[r]*20),a=n+1,o=t+1;for(;a<x&&Math.floor(C[t*x+a]*20)===i;)a++;e:for(;o<S;o++)for(let e=n;e<a;e++)if(Math.floor(C[o*x+e]*20)!==i)break e;let s=1/0,c=-1/0;for(let e=t;e<o;e++)for(let t=n;t<a;t++){let n=e*x+t;s=Math.min(s,C[n]),c=Math.max(c,w[n]),C[n]=1/0}let l=new gn(new L(n===0?_.x:(y+n)*a0,s,t===0?_.z:(b+t)*a0),new L(a===x?v.x:(y+a)*a0,c,o===S?v.z:(b+o)*a0));if(h){let e=c0(y+n),r=c0(y+a-1),i=c0(b+t),u=c0(b+o-1),d=a0/2;for(let t of[e,r])for(let e of[i,u]){let n=g(t,e),r=Math.min(n.x-f.min.x,f.max.x-n.x,n.z-f.min.z,f.max.z-n.z);d=Math.min(d,Math.max(0,r-1e-5)/(Math.abs(p)+Math.abs(m)))}l.min.set(e-d,s,i-d),l.max.set(r+d,c,u+d)}e.push(l),n=a}}var f0=`#242431`,p0=`#3f5066`,m0=`#b32f22`,h0=`#dfa044`,g0=class{xyz=[];indices=[];rgb=[];color=new z;face=0;point(e,t,n){switch(this.face){case 1:return[n,t,-e];case 2:return[-e,t,-n];case 3:return[-n,t,e];default:return[e,t,n]}}quad(e,t,n,r,i){let a=this.xyz.length/3;this.xyz.push(...t,...n,...r,...i),this.indices.push(a,a+1,a+2,a,a+2,a+3);let{r:o,g:s,b:c}=this.color.set(e);for(let e=0;e<4;e++)this.rgb.push(o,s,c)}lid(e,t,n,r,i=!1){let a=t/2,o=i?-n/2:n/2;this.quad(e,[-a,r,o],[a,r,o],[a,r,-o],[-a,r,-o])}geometry(){let e=new W;return e.setAttribute(`position`,new I(this.xyz,3)),e.setAttribute(`patina`,new I(this.rgb,3)),e.setIndex(this.indices),e}};function _0(e,t,n,r){let i=new g0,a=r===`shrine`,o=r===`lantern`,s=a?`#293849`:m0,c=a?`#687e93`:`#faf0d6`,l=o?.27:.76,u=o?t-3.32:Math.min(t*.33,5.6);for(let r=0;r<4;r++){i.face=r;let d=r%2?n:e,f=(r%2?e:n)*.5,p=(e,t,n,r=1,a=f0,o=.025)=>{let s=d/r,c=Math.min(o,s*.3)/2,l=(n,r,a)=>i.quad(a,i.point(n,e,f),i.point(r,e,f),i.point(r,t,f),i.point(n,t,f));for(let e=0;e<r;e++){let t=e*s-d/2;l(t,t+c,a),l(t+c,t+s-c,n),l(t+s-c,t+s,a)}},m=Math.ceil(d/4.7);if(p(0,u,`#505c68`,Math.ceil(d/1.12)),p(u,u+.19,f0),o?(p(u+.19,u+.32,h0),p(u+.32,t-1.96,s,3,`#64242a`,.085),p(t-1.96,t-1.81,f0),p(t-1.81,t-.77,`#ffc67e`,Math.ceil(d/.265),f0,.072),p(t-.77,t-.53,f0),p(t-.53,t-l,m0)):(p(u+.19,t-1.27,c,m,s,.24),p(t-1.27,t-1.04,f0),p(t-1.04,t-l,a?`#435974`:`#7b2321`,Math.ceil(d/.64),f0,.11)),p(t-l,t-l+.062,a?`#90a6b6`:h0),o)p(t-l+.062,t,p0,Math.ceil(d/.35),f0,.048);else{let e=Math.ceil(d/.44),n=d/e;p(t-.698,t-.54,f0);for(let r=0;r<e;r++){let e=r*n-d*.5;for(let r=0;r<4;r++){let a=r*.25,o=a+.25,s=(r,a)=>i.point(e+n*r,t+a,f),c=e=>-.45+.19*Math.sin(e*Math.PI);i.quad(r<2?`#78899d`:`#485a71`,s(a,-.54),s(o,-.54),s(o,c(o)),s(a,c(a))),i.quad(f0,s(a,c(a)),s(o,c(o)),s(o,-.21),s(a,-.21))}}p(t-.21,t,p0,e,f0,.044)}}return i.lid(f0,e,n,0,!0),i.lid(o?`#b4a694`:p0,e,n,t),i.geometry()}function ev(e,t,n,r,i=.092,a=1,o=!1){let s=new g0,c=Math.ceil(t/(.78*a)),l=[`#747780`,`#82827d`,`#757979`,`#666e79`,`#59646e`,`#848882`];for(let u=0;u<4;u++){s.face=u;let d=u%2?n:e,f=(u%2?e:n)/2,p=(e,n,r=0)=>{let a=i*(1-n/t);return o===`curtain`?u%2?s.point(e*(d/2+a),n,f):s.point(e*d/2,n,f+a+r):s.point(e*(d/2+a),n,f+a+r)};for(let e=0;e<c;e++){let n=t*e/c,i=t*(e+1)/c,u=Math.max(2,Math.ceil(d/(1.55*a)))+e%2,f=-1;for(let t=1;t<=u;t++){let a=t===u?1:2*t/u-1+r.range(-.33,.33)/u,c=o===!0?0:r.range(.008,.027),d=[p(f,n),p(a,n),p(a,i),p(f,i)],m=.098/u,h=o===`curtain`?[p(f+m*r.range(.45,1.9),n+r.range(.02,.12),c),p(a-m*r.range(.5,2),n+r.range(.02,.09),c),p(a-m*r.range(.5,2.4),i-r.range(.03,.12),c),p(f+m*r.range(.6,2.3),i-r.range(.02,.12),c)]:[p(f+m,n+.039,c),p(a-m,n+.03,c),p(a-m,i-.04,c),p(f+m,i-.03,c)],g=e<4?r.pick([`#596143`,`#70744a`,`#474e39`,`#4c554a`]):r.pick(l);s.quad(g,h[0],h[1],h[2],h[3]);for(let e=0;e<4;e++)s.quad(e===2?`#929591`:`#383e49`,d[e],d[(e+1)%4],h[(e+1)%4],h[e]);f=a}}}return s.lid(f0,o===`curtain`?e:e+2*i,n+2*i,0,!0),s.lid(p0,e,n,t),s.geometry()}var tv=`#fff1d9`,nv=`#1d202b`,rv=`#bb2d20`,iv=`#3a292c`,av=`#efa741`;function ov(e,t,n,r=!1,i=0){let a=new g0;for(let o=0;o<4;o++){a.face=o;let s=o%2?n:e,c=(o%2?e:n)/2,l=(e,t,n,r,i)=>{let o=(e,t)=>a.point(e,t,c);a.quad(i,o(e,n),o(t,n),o(t,r),o(e,r))},u=(e,t,n)=>l(-s/2,s/2,e,t,n),d=r?rv:iv,f=r?`#721e23`:tv,p=.09*t,m=.83*t;u(0,p,d),u(m,t*.89,d);let h=o%2?0:i,g=s-h,_=Math.max(1,Math.round(g/(r?2.32:2.74)));for(let e=h?-1:0;e<_;e++){let n=e<0?h:g/_,i=e<0?(o===0?-1:1)*g/2:(e+.5-_/2)*n+(o===0?1:-1)*h/2,a=i-n/2,s=i+n/2,c=n*(r?.425:.459);l(a,i-c,p,m,d),l(i+c,s,p,m,d);let u=c*(r?.87:.54),v=t*(r?.135:.31),y=t*(r?.77:.68);l(i-c,i+c,p,v,f),l(i-c,i+c,y,m,f),l(i-c,i-u,v,y,f),l(i+u,i+c,v,y,f),l(i-u,i+u,v,v+.074,nv),l(i-u,i+u,y-.074,y,nv);let b=r?12:8;for(let e=0;e<=b;e++){let t=e=>i+u*(2*e/(b+1)-1);l(t(e),t(e+1),v+.074,y-.074,e%2?r?`#d4ab78`:`#65493f`:nv)}for(let e=0;e<2;e++){let r=a+e*n/2;l(r,r+n*.14,t*.89,t*.98,rv),l(r+n*.14,r+n*.5,t*.89,t*.98,nv)}}u(t*.98,t,av)}return a.lid(nv,e,n,0,!0),a.lid(nv,e,n,t),a.geometry()}function sv(e,t,n,r){let i=Math.max(t,n),a=Math.min(t,n)/2;e.face=+(n>t);let o=cv(i,2*a),s=i/o,c=a*.84,l=a*.125;for(let t=0;t<o;t++){let n=t*s-i/2,o=(t+1)*s-i/2,u=(t,n)=>e.point(t,r,n);for(let t of[-1,1]){let r=(e,r)=>u((n+o)/2+t*(e-.5)*(s-2*c*r),t*(a+(l-a)*r)),i=(t,n,i,a,o)=>e.quad(o,r(t,i),r(n,i),r(n,a),r(t,a));i(0,1,0,.105,nv);let d=Math.ceil(s/.37);for(let e=0;e<d;e++){let n=e/d,r=(e+.21)/d;i(n,r,.105,.91,t>0?`#8193a0`:`#586879`),i(r,(e+1)/d,.105,.91,t>0?`#4e5e75`:`#2c384f`)}i(0,1,.91,1,nv);let f=(e,r)=>u((n+o)/2+t*(s/2-c*r),t*(1-2*e)*(a+(l-a)*r));for(let[t,n,r]of[[0,.095,nv],[.095,.18,`#9c8b69`],[.18,.88,`#39465a`],[.88,1,nv]])for(let[i,a]of[[0,.105],[.105,.91],[.91,1]])e.quad(r,f(t,i),f(n,i),f(n,a),f(t,a))}let d=n+c,f=o-c,p=(t,n,r)=>e.quad(r,u(t,l),u(n,l),u(n,-l),u(t,-l));p(d,d+.19,av),p(d+.19,f-.19,`#8593a0`),p(f-.19,f,av)}}function cv(e,t){return Math.max(1,Math.min(Math.floor(e/t),Math.round(e/6)))}function lv(e,t,n,r,i=!1){let a=new g0;for(let o=0;o<4;o++){a.face=o;let s=(o%2?t:e)/2,c=(o%2?e:t)/2,l=r===0?cv(2*s,2*c):1,u=Math.max(4,Math.ceil((s+r)*(r===0?4:5)/l)),d=l*u;for(let e=0;e<d;e++){let t=e*2/d-1,o=(e+1)*2/d-1,l=e%u*2/u-1,f=l**4,p=(l+2/u)**4,m=(e,l)=>{let u=f+(p-f)*(e-t)/(o-t),d=i&&l<.875?.06:r,m=r===0&&l===0?0:n*(l+(1-l)*(r===0?.76:.55)*u);return a.point((s+d)*e,m,c+d)},h=e=>a.point(s*e,0,c);r>0&&a.quad(nv,m(o,0),m(t,0),h(t),h(o));let g=(e,t,n,r,i)=>a.quad(i,m(e,n),m(t,n),m(t,r),m(e,r));if(r===0){let n=t+.36*(o-t);g(t,n,0,.16,e%2?iv:rv),g(n,o,0,.16,nv)}else g(t,o,0,.16,nv);g(t,o,.16,.205,av);let _=t+(o-t)*.23,v=i?.82:.875;g(t,_,.205,v,`#617185`),g(_,o,.205,v,e%2?`#3c4d62`:`#344459`),i&&g(t,o,v,.875,nv),g(t,o,.875,1,nv)}}return r===0?sv(a,e,t,n):a.lid(`#414e5e`,e+2*r,t+2*r,n),a.lid(nv,e,t,0,!0),a.geometry()}function uv(){let e=document.createElement(`canvas`);e.width=e.height=1024;let t=e.getContext(`2d`);t.translate(512,512),t.scale(2,2);let n=`#33404b`,r=`#adb3ac`,i=`#b9a278`,a=`#616d71`;t.lineJoin=`round`,t.lineCap=`round`;let o=(e,n,r)=>{t.lineWidth=r,t.strokeStyle=n,t.stroke(new Path2D(e))},s=(e,r=n)=>{t.fillStyle=r,t.fill(new Path2D(e))},c=(e,n,r,i)=>{t.beginPath(),t.arc(e,n,r,0,2*Math.PI),t.fillStyle=i,t.fill()};c(0,0,245,n),c(0,0,241,i),c(0,0,238,a),c(0,0,218,n),c(0,0,213,r),c(0,0,210,`#929c9d`),t.save();for(let e=0;e<48;e++)e%12==0?(s(`M0 -252 L16 -229 0 -196 -16 -229Z`),s(`M0 -244 L10 -229 0 -208 -10 -229Z`,i)):o(`M-14 -233 H9 V-224 H-5 V-228 H3 M10 -224 H15`,i,2.8),t.rotate(Math.PI/24);t.restore();for(let[e,n,r]of[[-93,-100,.85],[91,93,.82],[42,-143,.67],[-33,146,.69]])t.save(),t.translate(e,n),t.scale(r,r),o(`M-77 13 H28 C58 13 50 -20 32 -11 C21 -48 -23 -30 -20 -9 Q-34 -20 -45 -3 H-65 M8 -9 C19 -17 27 4 12 4 H-27`,a,5),t.restore();s(`M76 -55 C113 -179 -90 -228 -170 -93 C-293 121 103 250 159 66 Q174 33 164 1 Q197 45 161 106 Q184 93 187 70 C162 198 -74 231 -160 113 C-255 -7 -173 -176 -67 -184 Q-29 -199 16 -192 L2 -201 Q74 -202 114 -151 L100 -176 Q157 -144 160 -88 L170 -109 Q193 -50 150 -6 Z`);let l=`M109 -49 C166 -185 -95 -227 -159 -62 C-210 75 -45 194 79 145 Q161 115 166 45`;o(l,n,52),o(l,i,40),o(l,n,34),o(`M126 -51 C167 -169 -55 -190 -124 -77 C-200 53 -27 171 86 121`,a,7);for(let e=0;e<24;e++){let n=-.33-e*.198,r=153+7*Math.sin(n*2);t.save(),t.translate(r*Math.cos(n),r*Math.sin(n)),t.rotate(n),o(`M-8 7 Q4 -6 17 4 M-7 -2 Q4 -15 16 -5`,i,2.5),t.restore()}s(`M87 152 Q154 144 193 56 L176 71 Q205 36 180 -25 Q184 26 140 58 L149 39 Q128 99 94 104Z`),o(`M116 127 Q165 97 172 60`,i,4),o(`M56 -49 Q27 -107 -25 -115 L-62 -142 M16 -100 L-46 -99 M93 -57 Q88 -123 52 -143 L42 -161 M78 -109 L77 -146`,n,9),s(`M116 -76 Q155 -60 166 -16 L144 -33 Q158 -2 144 36 L130 5 Q130 44 96 65 L104 31 Q88 74 38 79 L55 61 Q20 82 -6 69 Q60 38 40 11 L5 15 L-29 -1 L-49 4 L-72 -20 L-65 -37 L-18 -43 L6 -64 L37 -70 L5 -82 Q67 -99 93 -64 L124 -89 Z`),s(`M65 -50 Q30 -76 -12 -37 L-43 -29 L-21 -26 L8 -32 Q21 -3 65 -50`,i),s(`M2 -36 Q22 -21 40 -45 Z`),c(19,-37,4,r),s(`M-47 -13 L-33 18 -26 -15 M-14 -7 L-6 10 2 -12 M48 -6 Q98 -31 113 -56 Q111 -16 73 -7 Q106 -6 117 -18 Q97 13 63 19 Q80 21 93 13 Q65 45 44 42Z`,r),s(`M-43 45 Q-32 62 25 27 L34 -18 L55 1 L43 41 Q7 86 -40 62 L-69 72 L-51 52 L-74 49Z`),s(`M-29 57 L-22 30 L-12 48 L2 27 L7 39Z`,i),o(`M-52 -23 Q-85 -82 -114 -38 C-130 -5 -85 -7 -94 -33 M-37 -21 C-110 -76 -158 53 -92 71 Q-61 83 -75 108`,n,4),c(-58,-26,5,i),c(-75,25,24,n),c(-75,25,18,i),c(-81,20,7,r);let u=new ht(e);return u.colorSpace=w,u.anisotropy=4,u}function dv(e,t,n){let r=new g0,i=new g0,a=`#1e2534`,o=`#ae2922`,s=`#dea849`,c=`#ffcf7e`,l=new Set([s,c,`#f9a447`,`#efa449`]);for(let u=0;u<4;u++){r.face=i.face=u;let d=u%2?n:e,f=(u%2?e:n)/2,p=(e,t,n,a,o)=>{(l.has(o)?i:r).quad(o,r.point(e,n,f),r.point(t,n,f),r.point(t,a,f),r.point(e,a,f))},m=(e,n,r)=>p(-d/2,d/2,t+e,t+n,r),h=Math.round(d/.84);for(let e=0;e<3;e++)for(let n=0;n<h;n++){let r=d*(n/h-.5),i=r+d/h,o=(t-2.97)*e/3,s=(t-2.97)*(e+1)/3;p(r,i,o,o+.033,a),p(r,r+.028,o+.033,s,a),p(r+.028,i,o+.033,s,(n+e)%2?`#59606a`:`#636970`)}m(-2.97,-2.75,a),m(-2.75,-2.67,s),m(-2.67,-2.46,o),m(-2.46,-2.33,a);let g=u%2?3:2;for(let e=0;e<g;e++){let n=d*((e+.5)/g-.5),r=d/(2*g);for(let e of[-1,1]){let i=(r,i,a)=>p(n+(e<0?-i:r),n+(e<0?-r:i),t-2.33,t-.83,a);i(r-.15,r,o),i(r-.225,r-.15,a),i(r-.26,r-.225,s)}let i=r-.26;for(let e=0;e<5;e++){let r=n-i+e*(2*i+.038)/5,o=r+(2*i+.038)/5-.038;e&&p(r-.038,r,t-2.33,t-.83,a);for(let[e,n,i]of[[-2.33,-2.11,`#f9a447`],[-2.11,-2.05,a],[-2.05,-1.09,c],[-1.09,-1.03,a],[-1.03,-.83,`#efa449`]])p(r,o,t+e,t+n,i)}}m(-.83,-.72,a),m(-.72,-.55,o),m(-.55,-.49,s);let _=Math.ceil(d/.19);for(let e=0;e<_;e++){let n=(e,n)=>r.point(d*(e-.5),t+n,f),i=e/_,o=(e+1)/_,s=e=>-.2+.14*(e*2-1)**4;r.quad(e%2?`#495668`:`#34404d`,n(i,-.49),n(o,-.49),n(o,s(o)),n(i,s(i))),r.quad(a,n(i,s(i)),n(o,s(o)),n(o,0),n(i,0))}}r.lid(a,e,n,0,!0);let u=(e,n,i,a,o)=>r.quad(o,[e,t,a],[i,t,a],[i,t,n],[e,t,n]);for(let[t,r,i]of[[0,.12,a],[.12,.17,s],[.17,.26,`#454855`]]){let a=e/2-t,o=n/2-t,s=e/2-r,c=n/2-r;u(-a,-o,a,-c,i),u(-a,c,a,o,i),u(-a,-c,-s,c,i),u(s,-c,a,c,i)}return sv(r,e-.52,n-.52,t),{stone:r.geometry(),screen:i.geometry()}}var fv=class{Ctor;data;length=0;constructor(e,t=1024){this.Ctor=e,this.data=new e(t)}grow(e){let t=Math.max(1,this.data.length);for(;t<e;)t*=2;let n=new this.Ctor(t);n.set(this.data.subarray(0,this.length)),this.data=n}extend(e){let t=this.length,n=t+e;return n>this.data.length&&this.grow(n),this.length=n,t}push(e){let t=this.extend(1),n=this.data;n[t]=e}push2(e,t){let n=this.extend(2),r=this.data;r[n]=e,r[n+1]=t}push3(e,t,n){let r=this.extend(3),i=this.data;i[r]=e,i[r+1]=t,i[r+2]=n}push4(e,t,n,r){let i=this.extend(4),a=this.data;a[i]=e,a[i+1]=t,a[i+2]=n,a[i+3]=r}push6(e,t,n,r,i,a){let o=this.extend(6),s=this.data;s[o]=e,s[o+1]=t,s[o+2]=n,s[o+3]=r,s[o+4]=i,s[o+5]=a}append(e){let t=this.extend(e.length);this.data.set(e,t)}view(e=0){return this.data.subarray(e,this.length)}finish(){return this.data.slice(0,this.length)}},Y=`#23232b`,X=`#e29f42`,pv=`#c43522`,mv=`#414e5e`,hv=`#ffac52`,gv=`#dfc9aa`,_v=`#80888c`,ey=`#562625`,ty=new pe(.5,.5,1,16),ny=new pe(.5,.5,1,8),ry=new pe(.016,.5,1,7),iy=new mn(.5,0),ay=new tr(.5,8,4),oy=new pe(.5,.5,1,8,1,!0),sy=new _n(.43,.07,6,16);function cy(e,t=0){let n=e.attributes.position,r=new Uint8Array(n.count);for(let e=0;e<n.count;e++)n.getY(e)>t&&(r[e]=1);return e.setAttribute(`rim`,new H(r,1)),e}function ly(e,t,n,r,i){let a=[],o=[],s=Math.max(0,(e-t)*.49),c=Math.ceil((i-r)*7);for(let l=0;l<4;l++){let u=a.length/3,d=l%2,f=l<2?1:-1;for(let l=0;l<=c;l++)for(let p=0;p<=12;p++){let m=p*2/12-1,h=r+(i-r)*l/c,g=(d?1:m)*(e*.5*(1-h)+s*h),_=(d?-m:1)*t*.5*(1-h),v=n*(h*(.34+.66*h)+.23*m**4*(1-h)**2);if(a.push(f*g,v,f*_),p&&l){let e=u+l*13+p;o.push(e-12-2,e,e-1,e-12-2,e-12-1,e)}}}let l=new W;return l.setAttribute(`position`,new I(a,3)),l.setIndex(o),l}var uy=class{winter;cover;constructor(e=!1,t){this.winter=e,this.cover=t}paperRanges;points=new fv(Float64Array);indices=new fv(Uint32Array);hallEaves;recordRoof(e,t){let{cover:n,points:r,indices:i,yaw:a}=this,o=i.length;if(t)for(let n=e;n<o;n++){let e=i.data[n]*3;t.x=Math.max(t.x,Math.abs(r.data[e]-this.origin.x)),t.y=Math.max(t.y,Math.abs(r.data[e+2]-this.origin.z))}n instanceof l0?n.parts.push((t,n)=>d0(t,r.data,i.data,e,o,a,n)):n&&d0(n,r.data,i.data,e,o,a)}origin=new L;yaw=0;sweep(e,t,n,r,i,a,o,s=4){let c=new ft(r,i,a,12),l=c.attributes.position;this.winter&&(e===Y||e===ey)&&cy(c);for(let e=0;e<l.count;e++)l.setY(e,l.getY(e)+o*(l.getX(e)*2/r)**s);this.add(c,e,0,t,n,1,1,1),c.dispose()}roof(e,t,n,r,i,a=!1,o){let s=this.indices.length,c=Math.min(.21,r*.125),l=ly(t,n,r,0,1);this.add(l,mv,0,e,0,1,1,1),l.index.array.reverse(),this.add(l,Y,0,e-c,0,1,1,1),l.dispose(),this.recordRoof(s);let u=this.yaw;for(let a=0;a<4;a++){this.yaw=u+a*Math.PI/2;let s=a%2?n:t,l=(a%2?t:n)*.5,d=Math.min(24,Math.max(8,Math.ceil(s/.78))),f=this.indices.length;this.sweep(Y,e-c*.5,l,s+.05,c+.02,.14,r*.23),this.sweep(i,e-c*.38,l+.0825,s+.05,c*.21,.025,r*.23),this.recordRoof(f,a%2?o?.sides:o?.ends);for(let t=0;t<d;t+=2){let n=(t+.5)*2/d-1,i=r*.23*n**4,a=Math.atan(r*1.84*n**3/s);this.box(`#764737`,n*s*.5,e+i-c*1.22,l-.19,.14,c*.63,.49,a)}}if(this.yaw=u,a)return;let d=Math.max(.24,(t-n)*.98);this.capBox(Y,0,e+r,0,d+.57,c*1.55,.39),this.box(i,0,e+r+c*.8,0,d+.71,c*.26,.24);for(let t of[-1,1]){let n=t*(d/2+.31);this.box(Y,n,e+r+.14,0,.68,.23,.41,t*.52),this.add(ry,i,n+t*.19,e+r+.42,0,.27,.54,.31,-t*.39)}}gateRoof(e,t,n,r){let i=this.indices.length;this.box(Y,0,e+r*.092,0,t*.99,r*.184,n*.83);let a=ly(t,n,r*.69,0,1);this.add(a,mv,0,e+r*.16,0,1,1,1),a.index.array.reverse(),this.add(a,Y,0,e+r*.045,0,1,1,1),a.dispose(),this.capBox(`#516276`,0,e+r*.9,0,t-.92*n,r*.2,n*.13);let o=Math.max(4,Math.floor(t/.31));for(let i of[-1,1]){this.sweep(ey,e+r*.091,i*n*.463,t,r*.18,n*.073,r*.159),this.sweep(X,e+r*.12,i*n*.493,t-.036,r*.045,n*.014,r*.159);for(let a=0;a<o;a++){let s=(a+.5)*2/o-1;this.add(iy,`#516276`,t*.5*s,e+r*(.215+.159*s**4),i*n*.461,t*.56/o,r*.29,n*.076)}}this.recordRoof(i)}barredDoor(e,t,n,r){this.box(Y,0,t*.5,0,e,t,n*.86);let i=Math.ceil(e/.86),a=e*.5/i;for(let o of[-1,1]){for(let e=0;e<i;e++)this.box(r.pick([`#823e28`,`#83604a`,`#91462c`]),o*(e+.5)*a,t*.5,0,a*.96,t*.994,n*.9);for(let r of[.026,.469])this.box(ey,o*e*r,t*.5,0,e*.041,t*.996,n*.92);for(let r of[.065,.3,.74,.935]){this.box(Y,o*e*.25,t*r,0,e*.492,t*.046,n*.937);for(let e=0;e<i;e+=2)for(let i of[-1,1])this.add(iy,X,o*(e+.5)*a,t*r,i*n*.468,.11,.11,.064*n)}for(let r of[-1,1]){let i=Math.min(e/10,t/6,n),a=o*e*.064;this.box(Y,a,t*.59,r*n*.46,.44*i,.44*i,.039*n,Math.PI/4),this.add(iy,X,a,t*.59,r*n*.48,.21*i,.21*i,.04*n),this.add(sy,X,a,t*.59-.225*i,r*n*.47,.57*i,.57*i,.33*n)}}this.box(`#83604a`,0,t*.43,0,e*.925,t*.071,n*.968);for(let r of[-.397,-.122,.122,.397])this.box(Y,r*e,.43*t,0,.033*e,.105*t,n)}pendant(e,t,n,r,i=hv){this.add(ay,i,e,t-.6*r,n,.61*r,.83*r,.61*r);for(let i of[.24,.96])this.add(oy,Y,e,t-i*r,n,.4*r,.088*r,.4*r);this.box(X,e,t-.11*r,n,.04*r,.28*r,.04*r),this.box(pv,e,t-1.13*r,n,.068*r,.33*r,.068*r)}facade(e,t,n,r,i,a){let o=a?`#344660`:i?`#982621`:Y,s=a?`#546275`:i?pv:ey;this.box(o,0,e+n*.5,0,t,n,r);let c=this.yaw;for(let i=0;i<4;i++){this.yaw=c+i*Math.PI/2;let l=i%2?r:t,u=(i%2?t:r)*.5,d=Math.max(3,2*Math.floor(l/5.8)+1);if(l<1.5)continue;let f=(l-.26)/d,p=e+n;for(let t=0;t<=d;t++){let r=(t-d/2)*f;this.add(oy,s,r,e+n*.49,u-.086,.36,n*.98,.36);for(let t of[.085,.78])this.add(oy,X,r,e+n*t,u-.086,.38,.084,.38);for(let e=0;e<3;e++)this.box(e===1?s:o,r,p-.59+.192*e,u+.18*e,.66+e*.38,.19,.49+.28*e);if(t===d)continue;let c=r+f/2,l=t===(d-1)/2;if(this.box(l?s:gv,c,e+n*.45,u,f-.31,n*(l?.89:.52),.071),this.box(o,c,e+n*.42,u+.05,.072,n*.73,.08),l)for(let t of[-1,1])this.add(iy,X,c+t*.18,e+n*.39,u+.11,.19,.19,.09);else i%2==0&&t%2==0&&this.pendant(c,p-.35,u+.66,Math.min(n*.37,1.37),a?`#93cbed`:hv)}for(let t of[.1,.73,.91])this.box(s,0,e+n*t,u+.022,l-.17,.14,.13);this.box(a?`#a1bfd3`:X,0,p-.14,u+.18,l+.33,.066,.38)}this.yaw=c}porch(e,t,n,r,i){let a=n*.27;for(let o of[-1,1]){let s=e=>a*(.8*Math.exp(-5*e*e)+.18*e**6);for(let a=0;a<12;a++){let c=(a+.5)/12,l=s(c),u=o*Math.atan(24*(s((a+1)/12)-s(a/12))/n),d=n/24/Math.cos(u)+.014;this.box(r?`#ae3222`:Y,o*c*n*.5,e+l*.5,t,n/24+.01,l+.14,.37);let f=this.indices.length;this.box(mv,o*c*n*.5,e+l+.13,t-.42,d,.24,1.46,u),this.recordRoof(f,i?.porch);let p=this.indices.length;this.box(X,o*c*n*.5,e+l+.06,t+.335,d,.055,.07,u),this.recordRoof(p,i?.gilt)}}this.box(r?pv:ey,0,e-.079,t,n+.15,.18,.55);for(let r of[-1,1])this.pendant(r*n*.38,e,t,1.14);for(let n=0;n<12;n++){let r=n*Math.PI/6,i=a*.126;this.add(iy,X,i*Math.cos(r),e+a*.33+i*Math.sin(r),t+.21,i*1.43,i*.58,.088,r)}this.add(iy,X,0,e+a*.33,t+.22,a*.19,a*.19,.11)}hall(e,t,n,r,i,a=!1,o=!1){let s=a?`#a1bbcb`:X;if(!o)this.facade(0,e,t,n,r,a);else{this.box(Y,0,t*.5,0,e,t,n);for(let t=-e*.5+.43;t<e*.5;t+=1.06)this.box(`#744032`,t,0,0,.18,.13,n+.35);for(let t=-n*.5+.29;t<n*.5;t+=2.12)this.box(`#9a5931`,0,-.07,t,e-.046,.16,.22);for(let t of[-1,1])for(let r=-2;r<=2;r++)this.pendant(r*e*.173,-.15,t*(n*.5-1.33),1.24)}let c=o?Math.min(9,e*.3):t,l=Math.min(n*.34,c*.82),u=Math.min(2.3,c*.36),d=o&&!i?this.hallEaves:void 0;if(this.roof(t,e+u*2,n+u*2,l,s,!1,d),e>10&&!a){let i=this.yaw;for(let a of[0,Math.PI])this.yaw=i+a,this.porch(t-.36,n*.5+u,Math.min(e*.45,8.8),r,d);this.yaw=i}if(i)return;let f=t+l*.29,p=e*.67,m=n*.62;this.facade(f,p,c*.68,m,r,a),this.roof(f+c*.68,p+u*1.86,m+u*1.86,l*1.16,s);let h=f+c*.68+l*1.16;this.add(ny,Y,0,h+.96,0,.11,2.18,.11);for(let e=0;e<7;e++)this.add(ny,s,0,h+.38+.21*e,0,.81-.084*e,.072,.81-.084*e);this.add(ry,X,0,h+2,0,.26,.84,.26)}wing(e,t,n,r){let i=Math.ceil(e/.37),a=e/i;this.box(Y,0,(t-.36)/2,0,e,t-.4,n*.76);for(let o=0;o<i;o++){let i=(o+.5)*a-e/2;this.box(r.pick([`#83604a`,`#4e3832`,`#823e28`,`#4e3832`]),i,(t-.36)/2,0,a-.012,t-.36,n*.9)}this.capBox(Y,0,t-.18,0,e,.36,n),this.box(ey,0,t-.44,0,e-.04,.15,n*.97),this.box(ey,-e/2+.13,(t-.36)/2,0,.24,t-.43,n*.96);for(let r=t-.77;r>.2;r-=2.85){this.box(Y,0,r,0,e,.235,n);for(let t of[-1,1])for(let i of[-e/2+.13,.17])this.add(iy,X,i,r,t*n/2,.108,.108,.036)}}sealPost(e,t,n){this.box(`#773b2f`,0,t*.5,0,e-.046,t-.22,n-.046);for(let r of[-1,1])this.box(ey,r*(e/2-.094),t*.5,0,.14,t-.16,n-.037),this.box(ey,0,t*.5,r*(n/2-.094),e-.037,t-.16,.14);this.box(mv,0,.44,0,e,.88,n),this.box(ey,0,t-.46,0,e-.02,.54,n-.02);for(let r of[1,t*.36,t*.68,t-1.05,t-.29]){this.box(Y,0,r,0,e-.012,.26,n-.012),r<t-.5&&this.box(Y,0,r+.23,0,e,.068,n);for(let t=0;t<4;t++){let i=t%2?n:e,a=t%2?e:n;for(let e of[-1,1])this.add(iy,X,e*(i*.5-.16),r,a/2-.01,.11,.11,.02);this.yaw+=Math.PI/2}}this.box(X,0,t-.1,0,e,.05,n),this.capBox(Y,0,t-.035,0,e,.07,n)}sealRoof(e,t,n){let r=this.indices.length;n>e&&(this.yaw=Math.PI/2);let i=Math.max(e,n),a=Math.min(e,n);this.box(ey,0,t*.48,0,i-.05,t*.96,a-.16),this.box(Y,0,t*.9,0,i,.048*t,a);let o=Math.ceil(i/.32),s=i/o;for(let e=0;e<o;e++){let n=(e+.5)*s-i/2,r=.25*(n*2/i)**4;this.capBox(e%3==0?`#36414a`:mv,n,t*.962,0,s,.076*t,a);let o=(.57-r)*t;this.box(e%2?`#455362`:`#586473`,n,.876*t-o/2,0,s-.008,o,a-.06),this.box(`#283341`,n,.876*t-o/2,0,.08,o-.022,a-.012);for(let i of[-1,1])this.box(Y,n,.124*t,i*(a*.5-.08),s*.56,.24*t,.12),this.add(iy,e%4==0?X:mv,n,(.305+r)*t,i*(a*.5-.012),.126,.126,.024)}for(let e of[-1,1])this.sweep(Y,.307*t,e*(a/2-.046),i,.168*t,.077,.25*t),this.sweep(`#aa773c`,.212*t,e*(a/2-.036),i-.028,.036*t,.068,.25*t);this.recordRoof(r)}tiledHip(e,t,n,r,i,a=!1){this.roof(e,t,n,r,i,a);let o=this.yaw,s=(t-n)*.49,c=[],l=[];for(let i=0;i<4;i++){this.yaw=o+i*Math.PI/2;let a=i%2,u=(a?n:t)/2,d=(a?t:n)/2,f=Math.ceil(u/.32);c.length=l.length=0;for(let t=-f;t<=f;t++){let n=t*u/f,i=Math.min(1,(u-Math.abs(n))/(u-(a?0:s)));if(i<.05)continue;let o=c.length/3;for(let t=0;t<=7;t++){let f=i*t/7,p=u*(1-f)+(a?0:s*f),m=p>0?n/p:0,h=d*(1-f)+(a?s*f:0),g=e+r*(f*(.34+.66*f)+.23*m**4*(1-f)**2);if(c.push(n-.055,g-.014,h,n,g+.061,h,n+.055,g-.014,h),t)for(let e=0;e<2;e++){let n=o+t*3+e;l.push(n-3,n-2,n,n,n-2,n+1)}}this.add(iy,`#708696`,n,e+r*.23*(n/u)**4-.014,d+.035,.15,.15,.115)}let p=new W;p.setAttribute(`position`,new I(c,3)),p.setIndex(l),this.add(p,`#516276`,0,0,0,1,1,1),p.dispose()}if(this.yaw=o,!a)for(let t of[-1,1]){let n=(s+.52)*t;this.add(iy,mv,n,e+r+.19,0,.49,.85,.78),this.add(iy,i,n+t*.21,e+r+.18,0,.12,.32,.32);for(let i of[-1,1])this.add(ry,Y,n+t*.09,e+r+.59,i*.2,.28,.48,.28,-t*.37)}}entrance(e,t,n,r,i){let a=this.palaceCourt&&e.group===102,o=a&&this.palaceCrowned?.028:0,s=a?`#a42a23`:`#2e3746`,c=a?`#682024`:`#495766`,l=a?X:`#a1bbcb`,u=a?`#f4eadd`:`#cad3cf`,d=a?X:`#557778`,f=r/2;if(e.tag===`gatehouse`){let a=n*.24;this.box(Y,0,a*.5,0,t,a,r-.03);let c=Math.ceil(a/.58),p=a/c;for(let e=0;e<c;e++){let n=(e%2?.22:-.22)*t;for(let a of[-1,1]){let o=t/2-a*n;this.box(i.pick([_v,`#747879`,`#737876`]),a*(t-o)/2,(e+.5)*p,0,o-.012,p-.016,r+.034)}for(let t of[-1,1])if(i.next()<.7)for(let r=0;r<4;r++)this.add(iy,`#738051`,n+i.range(-.24,.24),(e+1)*p+i.range(-.06,.03),t*(f+.024),i.range(.18,.44),i.range(.09,.21),.089,i.range(-.4,.4))}this.box(mv,0,a,0,t-.022,.19,r+.08),this.box(u,0,(n+a)/2,0,t-.7,n-a-.06,r-.09);let m=e.group===void 0?.01:0,h=n-o+m;for(let e of[-1,1]){let n=e*(t/2-.19);this.box(s,n+e*m/2,(h+a)/2,0,.38+m,h-a,r+.07);for(let t of[a+.25,a+1.04]){this.box(Y,n,t,0,.368,.18,r+.125);for(let r of[-1,1])this.add(iy,l,n,t,r*(f+.069),.087,.087,.066),this.add(ny,d,n+e*.102,t,r*(f+.079),.109,.317,.109)}}return}let p=t+4,m=n-Math.min(2.55,n*.32);this.box(s,0,(n-o)/2+.1,0,t,n-.2-o,r-.042),this.box(Y,0,.22,0,p+.32,.44,r+.26),this.box(`#626e75`,0,-4.035,-f+.116,t-.024,.094,.22);for(let e of[-1,1]){let n=e*f;this.box(c,0,.31,n+e*.17,p+.68,.24,.24),this.box(l,0,.19,n+e*.28,p+.71,.041,.056),this.box(u,0,m/2+.5,n+e*.063,p-.16,m-1,.086);for(let t=-2;t<=2;t++)this.box(s,t*(p-.35)/4,m/2+.46,n+e*.17,.23,m-.63,.28);for(let r=-1;r<=1;r+=2){let i=r*p*.12;this.box(Y,i,m*.62,n+e*.114,p*.2,m*.39,.072);for(let t=-3;t<=3;t++)this.box(c,i+t*.207,m*.62,n+e*.162,.067,m*.4,.081);this.pendant(r*(t/2+.83),.82,e*(f+.82),1.12,a?hv:`#93cbed`);for(let t of[1.82,3.55])this.box(s,r*t,m-.32,e*(f+.54),.33,.27,1.43),this.box(c,r*t,m+.18,e*(f+1.01),.215,.79,.24),this.box(c,r*t,m-.52,e*(f+.59),.72,.16,.57),this.box(l,r*t,m-.36,e*(f+1.27),.19,.17,.078)}for(let t of[m*.42,m*.831,m-.2])this.box(s,0,t,e*(f+.218),p+.16,.14,.19);this.box(Y,0,.45,e*(f+.35),.61,.61,.11,Math.PI/4),this.add(sy,l,0,.45,e*(f+.408),.56,.56,.26),this.add(iy,d,0,.45,e*(f+.425),.28,.28,.082)}if(o){this.roof(.94,p+.37,r+2.85,1.19,l,!0),this.roof(m,p+5.77,r+4.54,n-m-.08,l,!0),this.box(Y,0,n-.083,0,p+.08,.166,r+.13),this.yaw=Math.PI;for(let e of[-1,1])this.standard(e*3.17,3.04,f+.423,.94,3.87);this.yaw=0}else this.tiledHip(.94,p+3.16,r+2.85,1.19,l,!0),this.tiledHip(m,p+5.77,r+4.54,n-m+.99,l)}palaceCourt=!1;palaceCrowned=!1;panel(e,t=0,n=Y){this.add(e,n,0,t,0,1,1,1),e.dispose()}palace(e,t,n,r,i){let a=e.tag===`palace-crown`;if(e.tag===`palace-gallery`){let e=1.12,a=Math.max(.5,n-10.32),o=(n-a-e)/2,s=ev(t,a,r,i,.061,1.64);if(r>t){let e=s.attributes.position;for(let t=0;t<e.count;t++)e.getZ(t)>r/2&&e.setZ(t,r/2)}this.panel(s);for(let e=0;e<2;e++)this.panel(ov(t,o,r),a+e*o);let c=this.indices.length;this.panel(lv(t,r,e,0),n-e),this.recordRoof(c);return}let o=a?1:2,s=a?0:Math.max(.5,n-o*4.12);s&&this.panel(ev(t,s,r,i,.135));let c=(n-s)/o;for(let e=0;e<o;e++){let i=s+c*e,l=e===o-1,u=a?1.35:l?.97:.78;this.panel(ov(t,c-u,r,a),i);let d=this.indices.length,f=a&&r>1?.175:l?.275:.19;if(this.panel(lv(t,r,u,f,a),i+c-u),this.recordRoof(d),l){for(let e of[-1,1])for(let i of[-1,1])this.pendant(e*(t/2-.54),n-u+(a?.34:.21),i*(r/2+(a?.04:.076)),.66);a&&(this.yaw=Math.PI,this.gable(0,n-u-.67,r/2+.084,4.75,1.49),this.dragons(t*.36,n-1.04,.37,r/2+.099),this.yaw=0)}}}gable(e,t,n,r,i){let a=new W;a.setAttribute(`position`,new I([-r/2,0,0,r/2,0,0,0,i,0],3)),this.add(a,`#f4eadd`,e,t,n,1,1,1),a.dispose(),this.box(Y,e,t,n,r+.2,.18,.19);let o=Math.atan2(i,r/2),s=Math.hypot(i,r/2);for(let a of[-1,1]){let c=e+a*r/4;this.box(mv,c,t+i/2,n-.022,s+.32,.26,.29,-a*o),this.box(X,c,t+i/2,n+.134,s+.26,.052,.028,-a*o)}this.add(iy,Y,e,t+i*.39,n+.046,i*.69,i*.69,.17),this.add(sy,X,e,t+i*.39,n+.127,i*.45,i*.45,.24),this.add(iy,X,e,t+i*.39,n+.142,i*.19,i*.19,.064)}dragons(e,t,n=1,r=0){for(let i of[-1,1]){for(let a=0;a<6;a++){let o=a/5,s=(.78-.46*o)*n;this.add(iy,a%2?X:`#ffd476`,i*(e+.53*n*Math.sin(o*3)),t+n*(.29+1.15*o),r,s,.55*n,s,-i*.39)}this.add(iy,X,i*(e-.31*n),t+.28*n,r,.92*n,.29*n,.44*n,i*.12),this.add(iy,Y,i*(e-.37*n),t+.19*n,r,.76*n,.074*n,.39*n);for(let a of[-1,1])this.add(ry,X,i*(e+.09*n),t+.79*n,r+a*.19*n,.18*n,.89*n,.19*n,-i*.39),this.add(iy,pv,i*(e-.124*n),t+.41*n,r+a*.29*n,.15*n,.17*n,.14*n);for(let a of[-1,1])this.add(ry,X,i*(e+.04*n)+a*.13*n,t+1.69*n,r,.28*n,.87*n,.23*n,-a*.52)}}standard(e,t,n,r,i){this.box(`#aa201e`,e,t,n,r,i,.063),this.box(ey,e,t+i/2-.03,n,r+.21,.14,.119);for(let a of[-1,1])this.box(X,e+r*.43*a,t,n+.042,.036,i-.17,.025),this.box(Y,e+r*.36*a,t+i/2-.03,n-.23,.085,.11,.46);this.add(sy,X,e,t+i*.18,n+.036,.71*r,.71*r,.25);for(let a=0;a<3;a++)this.add(iy,X,e+.11*r*Math.sin(a*2.094),t+i*.18+.11*r*Math.cos(a*2.094),n+.047,.15,.23,.079,.6-a*2.094);this.box(X,e,t-i*.18,n+.038,.081,i*.31,.027)}keep(e,t,n,r){let i=this.origin.x,a=(34-e)/2,o=1.5,s=a*2-o;this.origin.x=i-(e-s)/2,this.box(Y,0,.019,0,s,.038,n-.048),this.rampart(s,t,n,r,.038),this.origin.x=i+s/2;let c=e-s,l=t-14.2,u=l+6.2;this.panel(ev(c,l,n,r,0,1,!0)),this.panel(ov(c,6.2,n,!0,o),l),this.panel(ov(c,t-u,n,!1,o),u),this.origin.x=i+a,this.roof(u,c+o+2.4,n+2.8,3.4,X,!0),this.roof(t-1.5,c+o+3.3,n+3,4.1,X,!0),this.yaw=Math.PI,this.porch(u-.21,n/2+1.02,8.1,!0);for(let e of[-1,1])this.gable(e*4.16,t-1.5,n/2+1.22,4.8,1.86),this.box(X,3.44*e,u-.58,n/2+.09,.191,.193,.245),this.pendant(e*4.53,u+.17,n/2+.62,1.24),this.standard(e*4.25,u-2.86,n/2+.137,1.1,5.38);let d=e=>u-.58-.69*(1-e*e);for(let e=0;e<16;e++){let t=e/8-1,r=d(t+.125)-d(t),i=.43;if(this.box(`#c69145`,(t+.0625)*i*8,d(t)+r/2,n/2+.134,Math.hypot(i,r)+.012,.121,.128,Math.atan2(r,i)),e%2)for(let e=0;e<3;e++)this.box(gv,t*i*8+e%2*.068,d(t)-.135-e*.2,n/2+.158+e*.007,.185,.246,.046,e%2?.57:-.57)}let f=t;for(let[e,t,n,r]of[[13,10,3.8,3.8],[11.4,8.7,4.26,3.74],[9.7,7,4.15,3],[8,5.8,4.1,3.4]]){let i=e===8;if(this.panel(ov(e,n,t,i),f),f+=n,this.roof(f-.06,e+3.8,t+3.7,r,X,!i),e===11.4&&this.gable(0,f-.06,t/2+1.54,8,2.51),i){this.box(ey,0,f-n+.56,t/2+.51,e+.86,.28,1.05);for(let r of[1.03,1.47])this.box(pv,0,f-n+r,t/2+.97,e+.86,.116,.165);for(let r=-7;r<=7;r++)this.box(pv,r*e/14,f-n+1.12,t/2+.97,.119,1.16,.118);this.dragons((e-t+.1)*.49+.36,f+r-.06)}}this.yaw=0,this.origin.x=i}rampart(e,t,n,r,i=0){let a=t-5.28;this.panel(ev(e,a-i,n,r,0,1.64,!0),i),this.panel(ov(e,4.16,n),a);let o=this.indices.length;this.panel(lv(e,n,1.12,0),t-1.12),this.recordRoof(o)}parapet(e,t,n,r){let i=r?.58:.32,a=r?.23:.14,o=t-i;this.box(`#f4eadd`,0,o/2,0,e,o,n);let s=Math.ceil(e/(r?4.3:3.3));for(let t=0;t<=s;t++)this.box(`#4e3832`,(t/s-.5)*(e-.2),o/2,0,.16,o,n+.046);for(let t of[.08,o-.11])this.box(Y,0,t,0,e-.024,.16,n+.065);let c=new ft(e,a,n+.25,1,1,2),l=c.attributes.position;for(let e=0;e<l.count;e++)l.getY(e)>0&&l.getZ(e)===0&&l.setY(e,i-a*.73);this.panel(c,o+a/2,mv),this.capBox(Y,0,t-a*.27,0,e,a*.54,.21)}waterGate(e,t,n){let r=Math.ceil(e/.61),i=e/r;for(let a of[-1,1]){this.box(`#4e3832`,a*(e/2-.089),t/2,0,.178,t,n);let o=a*(n/2-.021);for(let n=1;n<r;n++)this.box(Y,n*i-e/2,t/2,o,.072,t,.042);for(let n=t-.68;n>0;n-=2.12){this.box(`#4e3832`,0,n,o-a*.08,e-.34,.15,.12);for(let t=2;t<r;t+=3){let r=t*i-e/2;this.box(Y,r,n,o-a*.05,.2,.25,.15),this.add(iy,`#b28c56`,r,n,o+a*.03,.077,.077,.046)}}}this.box(Y,0,t-.22,0,e-.35,.44,n+.036)}fortress(e,t,n,r,i){let a=`#823e28`;if(e===`g0-gatehouse`){let e=n*.12;this.panel(ev(t,e,r,i,0,1,!0)),this.box(`#4e3832`,0,(n+e)/2,0,t-.92,n-e,r);for(let i of[-1,1]){let o=i*(t/2-.23);this.box(a,o,(n+e)/2,0,.46,n-e,r+.084);for(let t of[e+.14,e+.88,n-4.1]){this.box(Y,o,t,0,.45,.23,r+.12);for(let e of[-1,1])this.add(iy,`#b68842`,o,t,e*(r/2+.064),.106,.106,.06)}}return}if(e===`g0-gatehouse-lintel`){let e=t+4;this.box(Y,0,n/2,0,t,n,r);for(let i of[0,Math.PI]){this.yaw=i;let o=r/2,s=.01;this.box(a,0,.39,o+.07,e+2*s,.78,.14),this.box(X,0,.15,o+.151,e,.063,.026),this.box(`#f4eadd`,0,(n+s+.78)/2,o+.05,e+2*s,n+s-.78,.1);for(let t=-2;t<=2;t++)this.box(ey,t*(e-.29)/4,n*.5+.39,o+.114,.29,n-.78,.11);for(let t of[n-4.6,n-1.1])this.box(ey,0,t,o+.127,e-2*s,.18,.088);for(let t of[-1,1]){let r=t*(e-.29)/8;this.box(Y,r,n-2.86,o+.12,1.27,1.91,.06);for(let e=-2;e<=2;e++)this.box(`#83604a`,r+e*.213,n-2.86,o+.16,.078,1.72,.05)}for(let e of[-1,1])this.standard(e*(t/2+1),.77,o+.245,1.16,9.02),this.pendant(e*(t/2+.35),.62,o+.32,.87);this.box(Y,0,.78,o+.189,1.02,1.02,.09,Math.PI/4),this.add(sy,X,0,.78,o+.25,.91,.91,.26),this.add(iy,X,0,.78,o+.26,.41,.41,.13)}this.yaw=0,this.panel(ov(e,3.1,r,!0),n),this.tiledHip(n+3.1,e+3.3,r+3.6,2.65,X);return}if(e===`curtain-tower`){this.origin.z+=.09,this.panel(ev(t,n-1.5,r+.18,i,.065,1.42)),this.panel(ov(t,3.3,r+.18),n-1.5),this.yaw=Math.PI/2,this.tiledHip(n+1.8,r+2.75,t+2.5,2.1,X),this.origin.z-=.09,this.yaw=0;return}let o=e===`curtain`||e===`water-gate`,s=Math.min(o?3:1.72,n*.42),c=n-s;r>t&&(this.yaw=Math.PI/2);let l=Math.max(t,r),u=Math.min(t,r);e===`water-gate`?this.waterGate(l,c,u):this.panel(ev(l,c,u,i,o?.086:.028,o?1.69:1.02,`curtain`)),this.origin.y+=c,this.parapet(l,s,u,o),this.origin.y-=c,this.yaw=0}landmark(e,t,n,r){let i=new o(e.id);switch(e.tag){case`curtain`:case`curtain-tower`:case`water-gate`:case`g0-gatehouse`:case`g0-gatehouse-lintel`:case`barbican-wall`:case`yard-wall`:return this.fortress(e.tag,t,n,r,i),!0}if(e.material===`stone`&&(e.tag===`gatehouse`||e.tag===`gatehouse-lintel`))return r>t&&(this.yaw=Math.PI/2),this.entrance(e,Math.max(t,r),n,Math.min(t,r),i),!0;if(this.palaceCourt&&e.group===102&&e.tag===`crimson-pavilion`)return this.keep(t,n,r,i),!0;if(this.palaceCourt&&e.group===102&&e.tag===`plinth`){let e=dv(t,n,r);return this.panel(e.stone,0,ey),this.panel(e.screen,0,hv),!0}switch(e.tag){case`palace-gallery`:case`palace-tower`:case`palace-crown`:this.palace(e,t,n,r,i);break;case`palace-wall`:this.palaceCourt&&e.group===102&&r>t&&t===1.5&&n>11.2?(this.panel(ev(t,n-11.1,r,i,0,1,!0)),this.panel(ov(t,6.2,r,!0),n-11.1),this.panel(ov(t,4.9,r),n-4.9)):this.palaceCourt&&e.group===102&&n>6?this.rampart(t,n,r,i):this.panel(_0(t,n,r,`palace`),0,`#4e3832`);break;case`palace-terrace`:{let e=Math.min(n*.4,.165);this.box(`#64606a`,0,(n-e)/2,0,t,n-e,r);for(let i=0;i<4;i++)this.box(i%2?`#c0b6a3`:`#b6ad9f`,(i-1.5)*t/4,n-e/2,0,t/4,e,r);break}case`seal-post`:this.sealPost(t,n,r);break;case`seal-lintel`:this.sealRoof(t,n,r);break;case`grate`:{let e=Math.min(3.5,n*.47),i=Math.ceil(t/.25);this.box(`#4e3832`,0,n-e/2,0,t-.026,e,r*.93);for(let a=0;a<i;a++)this.box(Y,t*((a+.5)/i-.5),(n-e)/2,0,.092,n-e,r*.79);for(let i=n-e;i>.12;i-=1.54)this.box(Y,0,i,0,t,.215,r);for(let i of[-1,1]){this.box(`#823e28`,0,n-e*.22,i*r*.477,t,.28,r*.046),this.box(ey,0,n-e*.91,i*r*.477,t,.23,r*.046);for(let a=-2;a<=2;a++)this.box(Y,a*t*.19,n-e*.56,i*r*.468,.092,e*.64,r*.046)}break}case`gatepost`:this.box(ey,0,n*.51,0,t,n*.98,r*.98),this.box(_v,0,n*.047,0,t+.014,n*.094,r);for(let e of[.107,.568,.692,.927])this.box(Y,0,n*e,0,t*.99,n*.026,r*.99),this.box(X,0,n*e,0,t+.008,n*.006,r);break;case`gate-door`:case`seal`:case`gatehouse`:case`gatehouse-roof`:{r>t&&(this.yaw=Math.PI/2);let a=Math.max(t,r),o=Math.min(t,r);if(e.tag===`gate-door`||e.tag===`seal`)this.barredDoor(a,n,o,i);else if(e.tag===`gatehouse-roof`)this.gateRoof(0,a,o,n);else{this.box(Y,0,n*.5,0,a,n,o*.88);for(let e=-2;e<=2;e++){let t=e*a*.2;this.box(gv,t,n*.5,0,a*.166,n*.55,o*.895);for(let e of[-1,1])this.box(ey,t+e*.09*a,n*.52,0,.018*a,n*.94,o*.949)}for(let e of[.11,.86])this.box(`#823e28`,0,n*e,0,a-.032,n*.13,o*.966);for(let e of[.176,.93])this.box(X,0,n*e,0,a-.058,n*.015,o*.98);this.box(Y,0,n*.5,0,a*.27,n*.47,o),this.box(`#a73621`,0,n*.5,0,a*.245,n*.41,o*1.009);for(let e of[-1,1]){this.add(sy,X,0,n*.5,e*o*.51,n*.33,n*.33,.22),this.box(X,0,n*.5,e*o*.51,n*.114,n*.114,.06,Math.PI/4);for(let t of[-1,1])this.pendant(t*a*.392,0,e*o*.425,.91)}}break}case`temple-hall`:case`shrine`:case`crimson-pavilion`:case`ronin-shrine`:r>t&&(this.yaw=Math.PI/2),this.hall(Math.max(t,r),n,Math.min(t,r),e.tag===`crimson-pavilion`,e.tag!==`temple-hall`,e.tag===`ronin-shrine`,e.material===`roof`);break;case`temple-gate-post`:case`torii-post`:case`ronin-post`:{let i=e.tag===`temple-gate-post`,a=Math.min(t,r),o=i?ey:e.tag===`ronin-post`?`#455568`:pv,s=Math.min(n,a*(i?4.16/.85:3.98/.46));s<n&&this.add(ty,Y,0,(n-s)/2,0,a,n-s,a),this.add(ty,o,0,n-s/2,0,a,s,a);break}case`temple-pillar`:case`crimson-pillar`:{let i=e.shape===`cylinder`,a=i?ty:null,o=i?Math.min(t,r):t,s=i?o:r,c=e.tag===`temple-pillar`?ey:pv,l=(e,t,n,r)=>{a?this.add(a,e,0,t,0,o+r,n,s+r):this.box(e,0,t,0,o+r,n,s+r)};if(e.tag===`crimson-pillar`){l(`#554848`,n*.06,n*.12,0),l(c,n*.4,n*.56,0),l(hv,n*.79,n*.22,0),l(mv,n*.95,n*.1,0);let e=this.yaw;for(let t=0;t<4;t++){this.yaw=e+t*Math.PI/2;let r=t%2?s:o,a=t%2?o:s;for(let e of[-.36,0,.36]){let t=i?a*.5*Math.sqrt(1-4*e*e):a*.5;this.box(Y,r*e,n*.79,t,.071,n*.224,.054)}}this.yaw=e;for(let e of[.15,.65,.9,.974])l(e===.9?Y:X,n*e,.066,.045)}else{l(c,n*.5,n,i?0:.024),l(Y,n*.056,n*.111,.055);for(let e of[.125,.15,.805,.853])l(X,n*e,.08,.045);if(n>4)for(let e of[-1,1])this.box(Y,0,n*.924,0,t*1.45,.18,r*1.05,e*.29)}break}case`temple-beam`:{r>t&&(this.yaw=Math.PI/2);let e=Math.max(t,r),i=Math.min(t,r);this.box(ey,0,n*.42,0,e,n*.84,i),this.box(`#c68c51`,0,n*.92,0,e,n*.16,i);for(let t of[-1,1]){this.box(X,0,n*.8,t*i/2,Math.max(e*.9,e-.04),.041,.018);for(let r=1.25;r<e;r+=3.25)this.box(Y,r-e/2,n*.42,t*i/2,.16,n*.82,.022)}break}case`temple-screen`:r>t&&(this.yaw=Math.PI/2),this.facade(0,Math.max(t,r),n,Math.min(t,r),!1,!1);break;case`temple-floor`:{this.box(`#4e3832`,0,n*.45,0,t,n*.9,r);let e=Math.ceil(r/.5);for(let a=0;a<e;a++)this.box(i.pick([`#976f55`,`#83604a`,`#9e775e`]),0,n*.95,(a+.5)*r/e-r/2,t,n*.1,r/e-.012);break}case`temple-wall`:case`palisade`:case`temple-step`:{r>t&&(this.yaw=Math.PI/2);let a=Math.max(t,r),o=Math.min(t,r);if(e.tag===`temple-wall`){let e=Math.min(.006,n*.01)*(r>t?1:-1),i=a+.024;this.box(`#6e7478`,0,n*.22-e/2,0,i,n*.44-e,o+.012),this.box(`#f4eadd`,0,n*.69-e,0,i,n*.5,o+.012);let s=r>t?.006:.012;this.capBox(mv,0,n*.97+(s-e)/2,0,i,n*.06+e+s,o+.16);for(let e=.21;e<a-.09;e+=3.2)this.box(Y,e-a/2,n*.68,0,.16,n*.48,o+.046)}else if(e.tag===`palisade`&&e.group===1300)this.wing(a,n,o,i);else if(e.tag===`palisade`){let e=Math.max(1,Math.round(a/.46)),t=a/e;this.box(`#342b29`,0,n*.39,0,a,n*.78,o*.86);for(let r=0;r<e;r++){let e=(r+.5)*t-a/2,s=Math.min(.56,n*.21)*i.range(.53,1);this.add(ny,i.pick([`#593f30`,`#79604c`,`#4e3832`]),e,(n-s)/2,0,t*1.07,n-s,o),this.add(ry,`#b28758`,e,n-s/2,0,t,s,o*.97)}for(let e of[.27,.71])this.box(`#352c2b`,0,n*e,0,a,.14,o+.064)}else{let t=Math.ceil(a/1.7),r=(a-(e.group===2003?.04:0))/t;for(let e=0;e<t;e++)this.box(i.pick([`#a3a49e`,`#b0ada3`,`#919899`]),(e+.5-t/2)*r,n/2,0,r-.009,n,o)}break}case`grave`:this.box(`#465665`,0,n*.13,0,t,n*.26,r),this.box(`#6d8390`,0,n*.63,0,t*.93,n*.74,r*.91);for(let e of[-1,1])for(let a=0;a<6;a++)this.box(Y,i.range(-.08,.08)*t,n*(.44+a*.078),e*r*.46,t*i.range(.18,.41),.028,.032,i.range(-.41,.34));break;default:return!1}return!0}toro(e,t){let n=`#4d5956`,r=`#929789`,i=`#7b8b46`,a=new o(e),s=new lt([[.33,t],[.33,.09],[.29,.14],[.24,.22],[.22,.34],[.22,.49],[.216,.93],[.22,.97],[.22,1.04],[.21,1.08],[.22,1.16],[.24,1.23],[.24,1.33]].map(([e,t])=>new sr(e,t)),20);this.add(s,_v,0,0,0,1,1,1),s.dispose();for(let[e,t]of[[.09,.67],[.36,.46],[.99,.46],[1.26,.49],[1.86,.86]])this.add(ny,n,0,e,0,t,.056,t);for(let e=0;e<12;e++){let t=e*Math.PI/6,n=Math.cos(t),o=Math.sin(t);this.add(iy,r,.233*n,.175,.233*o,.115,.135,.115),a.chance(.5)&&this.add(iy,i,.29*n,.106,.29*o,.14,.083,.14)}this.box(`#ffac52`,0,1.59,0,.305,.51,.305);let c=this.yaw;for(let e=0;e<4;e++){this.yaw=c+e*Math.PI/2,this.box(_v,.15,1.59,.15,.054,.57,.054);for(let e of[-1,1])this.box(n,0,1.59,.16,.026,.49,.026,e*.56),this.box(r,0,1.59+.236*e,.156,.3,.063,.04);this.box(n,0,1.59,.17,.12,.12,.032,Math.PI/4),this.add(iy,X,0,1.59,.195,.073,.073,.05)}this.yaw=c;let l=new lt([[.06,1.84],[.64,1.912],[.67,2.025],[.48,2.08],[.28,2.107],[.12,2.116],[0,2.116]].map(([e,t])=>new sr(e,t)),24);this.winter&&cy(l,2);let u=l.attributes.position;for(let e=0;e<u.count;e++){let t=u.getX(e),n=u.getZ(e),r=.072*Math.cos(3*Math.atan2(t,n))**6*(Math.hypot(t,n)/.67)**3;u.setY(e,u.getY(e)+r)}this.add(l,_v,0,0,0,1,1,1),l.dispose(),this.add(ny,n,0,2.113,0,.29,.026,.29),this.add(ay,r,0,2.122,0,.14,.056,.14);for(let t=0;t<19;t++){let t=a.range(-.84,1.44)+e,n=a.range(.29,.55);this.add(iy,i,Math.sin(t)*n,2.062+.108*(.52-n)+.023*Math.cos(3*t)**6,Math.cos(t)*n,.17,.064,.14)}}ornament(e){if(e.kind===`campfire`&&e.tag===`brazier`)this.add(ny,Y,0,-.78,0,.98,.21,.98),this.add(ny,ey,0,-.46,0,.52,.58,.52),this.add(ny,X,0,-.22,0,.71,.053,.71),this.add(ay,Y,0,-.07,0,1.36,.43,1.36),this.add(ny,X,0,.01,0,1.31,.09,1.31);else if(e.kind===`house`&&e.tag===`bandit-tent`){let e=this.indices.length;for(let e of[-1,1])this.box(`#705645`,e*1.15,1.25,0,3.51,.11,4.7,-e*.811);this.recordRoof(e);for(let e of[-1,1])for(let t of[-2.21,2.21])this.box(Y,e*1.22,1.32,t,3.83,.141,.18,-e*.811);this.box(`#4e3832`,0,2.53,0,.14,.16,5.37)}else if(e.kind===`pagoda`&&e.tag===`temple-gate`){for(let e of[-1,1])for(let t of[-1,1]){let n=e*3.45;this.box(X,n,4.38,t,1.46,.17,1.35),this.pendant(e*2.44,4.34,t*1.4,1.32)}this.box(Y,0,4.65,0,9.3,.64,3.5),this.facade(4.84,8,2.33,3.1,!1,!1),this.roof(4.9,12,6,1.77,X),this.roof(7.27,10.4,5.4,2.09,X)}else if(e.kind===`stoneLantern`){for(let[e,t,n]of[[.09,.8,.18],[.26,.55,.17],[.73,.31,.83],[1.17,.69,.17],[1.29,.78,.1],[1.91,.8,.12]])this.add(ny,_v,0,e,0,t,n,t);this.box(e.tag===`ronin`?`#90cafa`:e.tag===`forest-lantern-dark`?Y:hv,0,1.59,0,.41,.53,.41);for(let e of[-.2,.2])for(let t of[-.2,.2])this.box(Y,e,1.59,t,.085,.56,.085);this.add(ry,_v,0,2.04,0,1.19,.41,1.19),this.add(iy,Y,0,2.29,0,.25,.28,.25)}else if(e.kind===`torii`){let t=e.tag===`ronin`?`#455568`:pv;for(let e of[-1,1])this.box(Y,e*2.09,4.51,0,.64,.13,.63);this.box(t,0,3.74,0,5.63,.24,.26),this.box(Y,0,4.16,0,.68,1.02,.46);for(let e of[-1,1])this.add(iy,X,0,4.17,e*.23,.32,.32,.038);let n=this.indices.length;this.sweep(Y,4.97,0,7.24,.22,.69,.48),this.sweep(t,4.75,0,7.04,.27,.43,.43),this.recordRoof(n),this.sweep(`#bd9961`,3.31,0,3.88,.05,.067,.363,2);let r=this.paperRanges?.get(e),i=e.tag===`tunnel`,a=i?[-3.24,-2.88,2.88,3.24]:[-3,-2,-1,0,1,2,3].map(e=>e/3*1.79);for(let e of a){r?.push(this.points.length);let t=i?4.51+.43*(e/3.52)**4:3.15+.31*(e/1.79)**2;for(let n of[-1,1])this.box(`#f4eadd`,e,t+.068*n,0,.088,.163,.027,.57*n)}r?.push(this.points.length)}else return!1;return!0}};function dy(e,t,n,r){let i=e>n,a=Math.max(e,n),s=Math.min(e,n)/2,c=Math.max(2,Math.ceil(a/.85)),l=new o(r),u=[],d=[];for(let e=0;e<=c;e++){let n=a*((e===0||e===c?e:e+l.range(-.21,.21))/c-.5),o=l.range(-.31,.31)*s,f=e%2?l.range(.05,.34):0,p=t-(e===c?Math.min(t*.2,.56+.25*Math.sin(r*3.7)):f),m=[[-s,0],[-s,p-l.range(.9,1.4)],[-s*l.range(.73,.96),p-l.range(.39,.74)],[o,p],[s*l.range(.7,.95),p-l.range(.43,.85)],[s,p-l.range(1,1.58)],[s,0]],h=u.length/3;for(let[e,t]of m)u.push(i?n:-e,t,i?e:n);if(e)for(let e=0;e<6;e++){let t=h+e,n=t-7;d.push(n,n+1,t,t,n+1,t+1)}if(e===0||e===c)for(let t=1;t<=5;t++)e===c?d.push(h,h+t,h+t+1):d.push(h,h+t+1,h+t)}let f=new W;return f.setAttribute(`position`,new I(u,3)),f.setIndex(d),f}function fy(e){let t=e.filter(e=>e.leg===4&&e.group===9640&&e.material===`stone`),n=t.filter(e=>e.tag===`bridge-span`).sort((e,t)=>e.box.min.x-t.box.min.x),r=t.find(e=>e.tag===`bridge-pillar`);if(n.length!==3||!r)return;let[i,a,o]=n,s=new Map([[i,1],[a,0],[o,-1],[r,0]]);for(let e of t)e.tag===`bridge-crumble`&&(n.some(t=>Math.abs(t.box.max.x-e.box.min.x)<.002)?s.set(e,1):n.some(t=>Math.abs(t.box.min.x-e.box.max.x)<.002)&&s.set(e,-1));return{west:i,island:a,east:o,pillar:r,faces:s}}var py=[`#495361`,`#5d6870`,`#6a7070`,`#525863`,`#757b7b`],my=[`#84919c`,`#9fa6a6`,`#737f89`,`#a0acae`],hy=`#24303d`;function gy(e,t){let{min:n,max:r}=e.box,i=r.x-n.x,a=r.y-n.y,s=r.z-n.z,c=e.tag===`bridge-pillar`,l=new o(c?117:516+t),u=[],d=[],f=[],p=[],m=new z;function h(e,t,n,r,i,a,o,s,c=0){let h=u.length/3,g=()=>Math.min(t-e,r-n)*s*l.range(.37,1),_=[[e+g(),n],[t-g(),n],[t,n+g()],[t,r-g()],[t-g(),r],[e+g(),r],[e,r-g()],[e,n+g()]];m.set(o);for(let o=0;o<8;o++){let[g,v]=_[o],y=l.range(.84,1.07),b=l.range(.015,.14)*s;u.push(g+(e+t-2*g)*b,i+l.range(-c,0),v+(n+r-2*v)*b,g,a,v),d.push(m.r*.54,m.g*.54,m.b*.54,m.r*y,m.g*y,m.b*y),p.push(0,0);let x=h+2*o,S=h+2*((o+1)%8);f.push(x,x+1,S,S,x+1,S+1),o>0&&o<7&&f.push(h,x,S,h+1,S+1,x+1)}}if(e.tag===`bridge-crumble`){let e=Math.ceil(s/.46),n=s/e;for(let r=0;r<e;r++){let e=u.length,o=r*n-s/2,c=l.range(.55,1)*i,d=-t*(i/2+.13),f=t*(c-i/2);h(Math.min(d,f),Math.max(d,f),o+.012,o+n-.012,0,a,l.pick(py),.33);let p=l.range(.56,.92)*a;for(let t=e;t<u.length;t+=6){let e=(u[t+3]-d)/(f-d);u[t+4]-=p*e,u[t]+=(f-u[t])*.15}}p.fill(1)}else if(c){h(-i*.48,i*.48,-s*.48,s*.48,0,a,hy,0);let e=Math.ceil(a/.72),t=a/e;for(let n=0;n<e;n++){let r=n*t,a=(n+1)*t-.019,o=l.range(-.21,.21),c=i*.5,u=s*.5;for(let t of[-1,1]){let d=t<0?-c:o+.012,f=t<0?o-.012:c,p=n<e*.35?`#394754`:l.pick(py);n%2?h(d,f,-u,u,r,a,p,.22):h(-c,c,d*s/i,f*s/i,r,a,p,.22)}}}else{let e=i/2,n=s/2;h(-e+(t<=0?.086:0),e-(t>=0?.086:0),-n+.018,n-.018,a-.17,a-.002,`#43505b`,.002),p.fill(1);let r=Math.max(3,Math.round(i/.88)),o=i/r;for(let i=0;i<r;i++){let c=i*o-e,d=!i&&t<=0||i===r-1&&t>=0,f=d?7:4+i%2,p=-n;for(let m=0;m<f;m++){let g=m===f-1?n:-n+s*(m+1+l.range(-.21,.21))/f,_=d?.43:.14,v=d&&((m+t+3)%3==0||!t&&m===f-1),y=v?o*.64:d?l.range(.006,.085):.008,b=c+(i===0?y:.008),x=c+o-(i===r-1?y:.008),S=u.length;if(h(b,x,p+.006,g-.006,d?-.09:.015,a-.052,l.pick(py),_,d?.52:.045),d){let t=v?.16:l.range(.25,.88);for(let n=S;n<u.length;n+=6){let r=i===0?-1:1;u[n+1]-=t*Math.max(0,1-(e-r*u[n])/o),u[n]-=r*l.range(.02,.24)}}let C=!t&&(!m||m===f-1)?l.range(.03,.31):.006;h(b,x,p+(m?.006:C),g-(m===f-1?C:.006),a-.065,a,l.pick(my),_),p=g}}for(let r of t?[t]:[-1,1]){for(let t of[-.57,.34]){let i=t*n,o=u.length/3,s=l.range(1.24,2.27);for(let t=0;t<=8;t++){let c=.064*(1-t/9),m=r*(e-.093-s*t/8);if(t&&(i+=l.range(-.18,.16)+(t%2?.15:-.16)),i=G.clamp(i,-n+.1,n-.1),u.push(m,a+.003,i-c,m,a+.003,i+c),d.push(.015,.02,.029,.021,.033,.047),p.push(1,1),t){let e=o;r>0?f.push(e,e+2,e+1,e+1,e+2,e+3):f.push(e,e+1,e+2,e+1,e+3,e+2),o+=2}}}for(let t of[-1,1]){let i=r*(e-.69),a=t*(n-.6),o=u.length;h(i-.58,i+.58,a-.39,a+.39,-.92,-.02,l.pick(py),.26,.26);for(let e=o;e<u.length;e+=3)u[e+1]-=.48*(u[e]-i)*r+.26}}if(t){for(let r=0;r<10;r++){let a=r/10,o=(r+1)/10,s=e=>.47+.41*(1-Math.sqrt(e)),c=i*s(o),d=i*s(a),p=u.length,m=f.length;h(-e,-e+c,-n+.13,n-.13,-o*i*.75,-a*i*.75+.012,l.pick(py),.045);for(let n=p;n<u.length;n+=3)u[n+1]>-o*i*.75+.02&&(u[n]=(u[n]+e)*d/c-e),t<0&&(u[n]=-u[n]);if(t<0)for(let e=m;e<f.length;e+=3)[f[e],f[e+1]]=[f[e+1],f[e]]}for(let r of[-1,1])for(let i=0;i<3;i++){let o=t*(-e+.63+i*.94),s=r*(n+.15),c=u.length;if(h(o-.44,o+.44,s-.15,s+.15,a-.56,a+.26-i*.09,l.pick(py),.27,.12),i===2)for(let e=c;e<u.length;e+=3)u[e+1]-=.09+.65*(.44+t*(u[e]-o))}}else for(let t=0;t<4;t++){let r=1-t*.145;h(-(e-.19)*r,(e-.19)*r,-(n-.15)*r,(n-.15)*r,-.28*(t+1),.05-.28*t,t===0?`#394450`:l.pick(py),.16,.045)}}let g=new W;return g.setAttribute(`position`,new I(u,3)),g.setAttribute(`patina`,new I(d,3)),c||g.setAttribute(`rim`,new pt(p,1)),g.setIndex(f),g}var _y=e=>e.material===`rock`&&(e.tag===`snow-crag`||e.tag===`snow-crag-top`);function e2(e){let t=t=>{let n=[...new Set(e.flatMap(({box:e})=>[e.min[t],e.max[t]]))].sort((e,t)=>e-t),r=[n[0]];for(let e=1;e<n.length;e++){let t=n[e-1],i=n[e]-t,a=Math.ceil(i/.61);for(let e=1;e<a;e++)r.push(t+i*e/a);r.push(n[e])}return r},n=t(`x`),r=t(`y`),i=t(`z`),a=n.length,o=r.length,s=a*o,c=new Uint8Array(s*i.length);for(let{box:{min:t,max:o}}of e){let e=n.indexOf(o.x),l=r.indexOf(o.y),u=i.indexOf(o.z);for(let o=i.indexOf(t.z);o<u;o++)for(let i=n.indexOf(t.x);i<e;i++){let e=o*s+i;for(let n=r.indexOf(t.y);n<l;n++)c[e+a*n]=1}}let l=e.filter(e=>e.tag===`snow-crag-top`),u=[],d=[],f=[],p=new Map;function m(e){let t=p.get(e);if(t!==void 0)return t;let c=p.size;p.set(e,c);let f=n[e%a],m=r[Math.floor(e/a)%o],h=i[Math.floor(e/s)],g=Math.sin(2.6*f+1.7*h-.92*m),_=Math.sin(3.1*h-2.4*f+2*m),v=(m-r[0])/(r[o-1]-r[0]),y=Math.min(1,(m-r[0])*1.25);for(let{box:{min:e,max:t}}of l){let n=Math.hypot(Math.max(0,e.x-f,f-t.x),t.y-m,Math.max(0,e.z-h,h-t.z));y=Math.min(y,1.25*n)}return u.push(f+y*.105*_,m-y*(.21+.12*g+.085*_),h+y*.115*g),d.push(.45+.18*_+.1*g,.43+.24*g,v),c}let h=(e,t,n)=>{let r=m(e),i=m(e+t),a=m(e+t+n),o=m(e+n);f.push(r,i,a,r,a,o)};for(let e=0;e<c.length;e++)c[e]&&(c[e-1]||h(e,s,a),c[e+1]||h(e+1,a,s),c[e-a]||h(e,1,s),c[e+a]||h(e+a,s,1),c[e-s]||h(e,a,1),c[e+s]||h(e+s,1,a));let g=new W;return g.setAttribute(`position`,new I(u,3)),g.setAttribute(`patina`,new I(d,3)),g.setIndex(f),g}function t2({box:{min:e,max:t},id:n,tag:r}){let i=new o(n),a=t.x-e.x,s=t.z-e.z,c=t.y-e.y,l=r===`winter-find-wall`,u=[],d=[],f=[],p=new z;function m(e,t,n,r,i=1){return p.setHex(r).multiplyScalar(i),d.push(p.r,p.g,p.b),u.push(e,t,n)/3-1}let h=[];for(let n=0;n<4;n++){let r=n%2?s:a,o=Math.ceil(r/.44);for(let r=0;r<o;r++){let c=r?(r+i.range(-.32,.32))/o:0,l=[e.x+c*a,t.x,t.x-c*a,e.x][n],u=[e.z,e.z+c*s,t.z,t.z-c*s][n],d=l===e.x?-1:+(l===t.x),f=u===e.z?-1:+(u===t.z),p=d&&f,m=.19*(u-e.z-s*.5)-.13*(l-e.x-a*.5)+.135*Math.sin(4*l+u*2.8),g=i.chance(.16),_=(n===1?1.15:.82)*(g?.32:i.range(.62,1.34));h.push({x:l,z:u,nx:d,nz:f,dip:m,tone:_,split:g,corner:p})}}let g=m((e.x+t.x)/2,t.y+.025,(e.z+t.z)/2,0xfffdfa),_=Math.max(2,Math.round((c-.3)/1.13)),v=h.map(({x:r,z:a,nx:o,nz:s,dip:u,tone:d,split:f,corner:p})=>{let h=[];function g(e,t,n,i=1){let c=l&&o===1?t*.45:p?t*.75-.045:t,u=p?0:.108*Math.sin(1.9*e+r*.8+a*.5);h.push(m(r+o*c+s*u,e,a+s*c-o*u,n,i))}g(e.y,.02,4212564);for(let t=1;t<_;t++){let o=(t+.135*Math.sin(t*3.51+n))/_,s=e.y+(c-.31)*o+u*Math.sin(o*Math.PI)+i.range(-.09,.09),l=f?-.07:i.range(-.075,.091),p=!f&&Math.sin(a*2.41+t*4+r)+i.range(-.5,.5)>.27,m=p?.094:.012;g(s-.21,l,7765125,d*i.range(.66,1.18)),g(s-m-.014,l+.018,5396061,d),g(s-m,l+.028,p?0xb6cbe2:7764099,p?1:d),g(s,l+.023,p?0xfffcf9:9278361,p?1:d),g(s+.03,p?-.074:l,p?0xf3f5fc:3356485),g(s+.059,p?-.036:l-.01,3750466,d)}let v=t.y-i.range(.115,f?.39:.235);return g(v-.17,i.range(-.07,.06),7107713,d),g(v-.04,-.015,2369331),g(v,.086,8558513),g(v+.035,.112,0xc0cfe1),g(t.y-.018,.094,0xf6faff),g(t.y+i.range(.026,.068),-.03,0xfffffc),h});function y(e,t,n,r){let a=(t,r)=>{let i=r=>u[3*e+r]*(1-t)+u[3*n+r]*t;return m(i(0),i(1),i(2),7369850,r)},o=e=>m(u[3*t],u[3*t+1],u[3*t+2],7369850,e);if(i.chance(.32)){let e=i.range(.14,.74);f.push(a(0,r),o(r*.78),a(e,r*.64),a(e,.08),o(.18),a(e+.078,.14),a(e+.078,r*1.52),o(r),a(1,r))}else f.push(a(0,r),o(r*1.15),a(1,r*.77))}for(let e=0;e<v.length;e++){let t=v[e],n=v[(e+1)%v.length],r=t.length-1;for(let a=0;a<r;a++)if(a%6==0){let r=h[e].tone*i.range(.49,1.56);y(t[a],t[a+1],n[a],r),y(n[a],t[a+1],n[a+1],r*i.range(.54,1.67))}else f.push(t[a],t[a+1],n[a],n[a],t[a+1],n[a+1]);f.push(g,n[r],t[r])}let b=new W;return b.setAttribute(`position`,new I(u,3)),b.setAttribute(`color`,new I(d,3)),b.setIndex(f),b}var n2=[`#a99f8d`,`#87897e`,`#8c928c`,`#b4ae9f`,`#808583`,`#989a8d`],r2=[`#7a804f`,`#657047`,`#86865b`,`#515e3b`],i2=[`#d5bb8e`,`#b9946f`,`#c8a681`,`#8a7a64`,`#c9b28c`],a2=[`#dad2bd`,`#bcb7a4`,`#a79d88`,`#ddd8cb`,`#bfb99e`],o2=[`#626b68`,`#5e6662`,`#4a5154`,`#718170`,`#83785d`],s2=[`#60686b`,`#787d76`,`#697379`,`#545d63`,`#878477`,`#676f5a`],c2=`#3d423e`;function l2(e,t,n){return e.tag!==`fort-wall`&&e.tag!==`fort-parapet`||n>2||t<8||e.box.max.z<=-121?0:e.box.min.x<0?1:-1}function u2(e,t,n,r,i=0,a=!1,s){let{min:c,max:l}=e.box,u=new o(Math.round(419*c.x+257*c.z+113*l.y)+i*127),d=e.tag===`merlons`,f=e.tag===`rubble`,p=e.tag===`fallen-section`,m=e.tag?.startsWith(`hall-`),h=e.tag===`fort-tower`,g=!!s||f||p||m||e.tag===`gatehouse`||e.tag===`arch-springer`||e.tag===`fort-tower`&&n<6||e.tag===`fort-wall`,_=[],v=[],y=[],b=new z;function x(e,t,n=1){return b.set(t).multiplyScalar(n),_.push(...e),v.push(b.r,b.g,b.b),_.length/3-1}let S=a?n:n-.031,C=p||f,w=Math.max(1,Math.round(S/(a?.52:m?.8:.95))),T=Array.from({length:w},(e,t)=>t+1===w?S:S*(t+1+u.range(-.17,.17))/w);function E(e,t,r,i=!1){let o=i?d?2:Math.max(1,Math.round(r/(a?1.26:C||h?.64:1.02))):w,l=0;for(let f=0;f<o;f++){let p=i?r*(f+1)/o:T[f],v=Math.max(1,Math.round(t/(d?.49:m||i&&h?.93:C?1.25:1.67)+u.range(-.41,.41))),b=0;for(let S=0;S<v;S++){let w=S+1===v?t:t*(S+1+u.range(-.31,.31))/v,T=w-b,E=p-l,D=S===0||S===v-1||f===o-1,O=d||a||g&&(D||C||u.chance(.14)),k=Math.min(T,E)*u.range(a?.006:.04,a?.059:O?.25:.085),A=Math.min(.034,T*.07,E*.07),j=Math.sin(b*1.5+p*.6+c.z)+Math.cos(l*.83+c.x)+u.range(-.55,.55)>(s?.76:i?1.04:1.34);i&&s&&S>0&&s(...e(b,l+.5*E,.031));let ee=!i&&n>2&&c.y+l<u.range(6.36,7.93)&&u.chance(.8),M=!i&&l>r-1.65&&u.chance(.84),N=a?u.pick(i?a2:j?r2:f===o-1?n2:o2):u.pick(d?s2:ee?o2:j?r2:m?i2:M?a2:n2),P=a?0:i?.031:d?.013:u.range(.018,O?.083:.048),te=i?h?u.range(.48,1.06):1.03:.53+.64*p/r,ne=_.length/3;for(let[t,n]of[[b,l],[w,l],[w,p],[b,p]])x(e(t,n,0),c2);for(let t=0;t<4;t++){let n=t===0||t===3?1:-1,r=t<2?1:-1,o=u.range(A,k+A),c=n===1?b:w,d=r===1?l:p,f=u.chance(.5),m=i?C?u.range(.008,.065):P:P*u.range(.6,1.12),h=a||s&&O;x(e(c+n*(f||h?o:A),d+r*(!f||h?o:A),m),N,te*u.range(.78,1.16)*(r>0?.79:1));let g=ne+(t+1)%4;y.push(ne+t,g,ne+4+t,g,g+4,ne+4+t)}y.push(ne+4,ne+5,ne+6,ne+4,ne+6,ne+7),b=w}l=p}}for(let e of[-1,1])E((n,i,a)=>[e*(n-t/2),i,e*(r/2+a)],t,S),E((n,i,a)=>[e*(t/2+a),i,e*(r/2-n)],r,S);a||E((e,n,i)=>[e-t/2,S+i,r/2-n],t,r,!0);let D=_.length/3;for(let[e,n]of[[-1,-1],[1,-1],[1,1],[-1,1]])x([e*t/2,0,n*r/2],c2);y.push(D,D+1,D+2,D,D+2,D+3);let O=l2(e,t,r),k=e.tag===`arch-springer`;if(O||C||k||m||e.tag===`gatehouse`&&l.z>-145)for(let e=0;e<_.length;e+=3){let n=_[e],i=_[e+1],a=_[e+2],o=Math.min(1,Math.max(0,(S-i)*2.9)),s=o*(Math.sin(4.13*i+c.z)+.35*Math.sin(7.9*i+c.x));if(O)_[e]-=O*(.5+O*n/t)*(.16*o+.32*s);else if(m)_[e]+=s*n/t*.24,_[e+2]+=s*a/r*.14;else if(k){let t=.5+(l.z<-145?a:-a)/r;_[e+1]+=Math.max(0,1-i/S)*(.55*t-.14)}else if(C)_[e+2]+=.054*s,_[e]+=.038*s;else{let c=Math.min(1,Math.max(0,(S-i-2.45)*2));_[e]-=n/t*c*(.077*o+.14*s),_[e+2]-=a/r*c*(.05*o+.12*s)}}let A=new W;return A.setAttribute(`position`,new I(_,3)),A.setAttribute(`patina`,new I(v,3)),A.setIndex(y),A}var d2=`#23232b`,f2=`#4e3832`,p2=`#b78c57`,m2=`#526178`,h2=`#cdd6d9`,g2=[`#a69e97`,`#c1bbad`,`#a69e97`,`#d4d0c7`,`#c1bbad`];function _2(e,t,n,r){let i=e.tag===`ronin-stair`,a=n-(i?.13:Math.min(.54,n*.41)),s=u2(e,t,a,r,0,!0),c=[],l=[],u=[],d=new z,f=new o(Math.round(757*t+137*r)),p=new r1(!1,f);function m(e,t,n,r,i){let a=c.length/3;d.set(e),c.push(...t,...n,...r,...i);for(let e=0;e<4;e++)l.push(d.r,d.g,d.b);u.push(a,a+1,a+2,a,a+2,a+3)}function h(e){return(t,n,r,i,a)=>m(t,e(n,i),e(r,i),e(r,a),e(n,a))}for(let o of[-1,1])for(let s of[!1,!0]){let c=s?t:r,l=(e,n,i=0)=>s?[o*(e-t/2),n,o*(r/2+i)]:[o*(t/2+i),n,o*(r/2-e)],u=h(l);if(i){u(d2,0,c,a,a+.03),u(m2,0,c,a+.03,n-.03),u(`#aebcc1`,0,c,n-.03,n);continue}let d=a+.08,g=n-.1,_=.43;if(e.tag!==`ronin-terrace`||o!==1||s!==r>t){function e(e,t,n,r,i,a,o=!1){let s=l(e,n),c=l(t,n),u=l(e,r),d=l(t,r),f=l(e,n,i),p=l(t,n,i),h=r-(o?.045:.085),g=l(e,h,i),_=l(t,h,i);m(a,f,p,_,g),m(o?f2:m2,g,_,d,u),m(d2,s,c,p,f),m(d2,s,f,g,u),m(d2,p,c,d,_)}let t=Math.ceil(c/.85),n=c/t;for(let r=0;r<t;r++){let t=r*n,i=Math.min(d-.04,f.range(.86,.98));if(e(t+.014,t+n-.014,.525,i,f.range(.1,.15),f.pick([`#59605c`,`#444f58`,`#7a8274`])),!f.chance(.53)&&r!==0)continue;let a=new L(...l(t+.26,.59,.15)),o=f.range(.12,.24);p.pad(a,o,.13,o,`#414849`,6),p.pad(a.clone().setY(.663),o*.94,.089,o*.85,`#475630`,6),f.chance(.6)&&p.pad(a.clone().setY(.718),o*.74,.049,o*.68,`#c0d0d8`,6);for(let e=0;e<8;e++){let n=new L(...l(t+f.range(.04,.63),f.range(.66,.885),f.range(.17,.42)));p.blade(a,n,e*2.4,f.range(.022,.043),f.pick([`#6d763e`,`#273926`,`#495733`]))}}let r=Math.max(2,Math.round(c/1.35));for(let t=0;t<r;t++){let n=.54+t*(c-1.08)/(r-1);e(n-.105,n+.105,g-.24,g-.006,.18,`#693e2c`,!0),e(n-.149,n+.149,g-.295,g-.243,.132,d2,!0)}}u(m2,0,c,a,d),u(d2,0,c,g,n-.018),u(h2,0,c,n-.018,n);for(let e of[0,c-_]){let t=.14*(g-d);u(p2,e,e+_,d,d+t),u(f2,e,e+_,g-t,g);let n=[0,.061,.195,.235,.369,_];for(let[r,i]of[d2,`#94ddff`,d2,`#94ddff`,d2].entries())u(i,e+n[r],e+n[r+1],d+t,g-t)}let v=Math.ceil((c-2*_)/1.7),y=(c-2*_)/v;for(let e=0;e<v;e++){let t=_+e*y,n=t+y,r=d+.68*(g-d);u(f2,t,t+.122,d,g),u(`#354154`,t+.122,n,d,r),u(`#715144`,t+.122,n,r,g)}}let g=h((e,i)=>[e-t/2,n,r/2-i]);if(i)g(`#aebcc1`,0,t,0,r);else{g(f2,0,.16,0,r),g(f2,t-.16,t,0,r),g(f2,.16,t-.16,0,.16),g(f2,.16,t-.16,r-.16,r);let e=Math.ceil((r-.32)/.39),n=(r-.32)/e;for(let r=0;r<e;r++){let e=.16+r*n;g(d2,.16,t-.16,e,e+.016),g(g2[r%g2.length],.16,t-.16,e+.016,e+n)}}let _=new W;if(_.setAttribute(`position`,new I(c,3)),_.setAttribute(`patina`,new I(l,3)),_.setIndex(u),i)return[s,_];let v=p.finish();return v.setAttribute(`patina`,v.attributes.color),[s,_,v]}function e4(e,t,n){let r=[],i=[],a=[],o=[[0,.19,0,0],[.25,.195,-.015,.04],[.36,.12,-.065,.04],[.44,.19,-.02,.047],[.54,.11,-.065,.046],[.65,.085,-.06,.04],[.72,.148,.045,.026],[.84,.11,.072,.045],[.93,.066,.035,.033],[.971,.031,.013,.009],[1,0,0,0]],s=[-.5,-.38,-.19,.08,.32,.5],c=s.length;for(let l=0;l<4;l++){let u=r.length/3,d=l<2?1:-1,f=l%2==1;for(let[u,[p,m,h,g]]of o.entries())for(let[o,_]of s.entries()){let s=(l*(c-1)+o)%(4*(c-1)),v=d*(f?.5:_),y=d*(f?-_:.5),b=.83+.23*Math.sin(1.4*s+.7*u)+.18*Math.cos(s*3.4-u),x=Math.abs(_)===.5?.76:1,S=(e,t)=>G.clamp(m*b*x+2*e*t,0,.198),C=p+g*(v-y+.21*Math.sin(s));if(r.push((e+2*S(v,h))*v,t*C,(n+2*S(y,-h))*y),i.push(.5+.62*v+.33*y,.5+_,C),!u||!o)continue;let w=r.length/3-1;a.push(w-c-1,w-c,w-1,w-1,w-c,w)}let p=u+c*(o.length-1),m=r.length/3;r.push(0,t,0),i.push(.5,.5,1);for(let e=0;e<c-1;e++)a.push(m,p+e,p+e+1)}let l=new W;return l.setAttribute(`position`,new I(r,3)),l.setAttribute(`patina`,new I(i,3)),l.setIndex(a),l}var t4=`#757984`,n4=`#606571`,r4=`#d5c9b1`,i4=`#bcab93`,a4=`#f8ead4`;function o4(e,t,n,r,i=Math.max(2,Math.round(t/.57))){let a=[],s=[],c=[],l=e/2,u=Math.ceil(e/.56),d=(e,t,n,r)=>(a.push(e,t,n),s.push(r.r,r.g,r.b),a.length/3-1),f=(e,t,n,r)=>c.push(e,t,n,e,n,r),p=new z(`#251e1c`),m=new z(`#89914b`),h=Array.from({length:i},()=>r.range(.8,1.2)),g=t/h.reduce((e,t)=>e+t,0),_=0;for(let[e,t]of h.entries()){let i=t*g,s=_+i/2,v=e===h.length-1,y=new z(r.pick([`#675044`,`#49352f`,`#675646`,`#57403a`,`#75604e`])),b=new z(r.pick([`#ce9d69`,`#c29674`,`#daaf78`,`#b58460`])),x=-l+r.range(.004,.043),S=l-r.range(.004,.043),C=n*r.range(.391,.44),w=Array.from({length:20},()=>r.range(.35,1.28)),T=a.length/3;for(let e=0;e<=u;e++){let t=x+(S-x)*e/u,n=e===0||e===u?0:r.range(-.024,.024);for(let a=0;a<20;a++){let o=a*2*Math.PI/20,c=Math.cos(o),l=Math.sin(o),u=.94+.048*w[a]+r.range(-.031,.036),p=Math.max(0,.54*c-.42*l+r.range(-.67,.55)),h=y.clone().lerp(m,Math.min(1,p)).multiplyScalar(w[a]*r.range(.58,1.35)),g=c*i*.54*u,_=v&&c>0?s+c*(i/2-(e===1?0:r.range(.012,.081))):s+g+n;if(d(t,Math.max(0,_),C*l*u+n,h),!e)continue;let b=T+e*20+a,x=T+e*20+(a+1)%20;f(b-20,x-20,x,b)}}let E=new o(1729+e*13+u);for(let e=0;e<u;e++)for(let t=0;t<20;t++){let n=(t+.5)*2*Math.PI/20;if(Math.abs(Math.sin(n))<.4||E.chance(.37))continue;let r=T+e*20+t,i=r+1,o=i+20,s=E.chance(.64)?p:Math.sin(n)<0?m:b,l=E.range(.24,.86),u=E.range(.055,.23),f=(e,t,s)=>{let c=n=>(1-e)*a[3*r+n]+(e-t)*a[3*i+n]+t*a[3*o+n];return d(c(0),c(1)+.004*Math.cos(n),c(2)+.004*Math.sin(n),s)};c.push(f(l-u,.01,s),f(l,.035,s),f(l,l*.97,y))}for(let e of[-1,1]){let t=e<0?x:S,n=T+(e<0?0:u*20),o=s+r.range(-.04,.04),l=r.range(-.046,.046),m=n;for(let[i,s]of[[.88,.28],[.84,1.16],[.64,.94],[.595,.52],[.56,.98],[.33,.82],[.28,.42],[.24,.84]]){let c=a.length/3;for(let u=0;u<20;u++){let p=i+.014*Math.sin(u*2+i*5);d(t,o+(a[3*(n+u)+1]-o)*p,l+(a[3*(n+u)+2]-l)*p,b.clone().multiplyScalar(s*r.range(.79,1.14)));let h=(u+1)%20;e>0?f(m+u,m+h,c+h,c+u):f(m+h,m+u,c+u,c+h)}m=c}let h=d(t,o,l,p);for(let t=0;t<20;t++){let n=m+t,r=m+(t+1)%20;c.push(h,e>0?n:r,e>0?r:n)}for(let n=0;n<3;n++){let n=r.range(0,Math.PI*2),a=Math.cos(n),s=Math.sin(n),u=(n,r)=>d(t+e*.002,o+a*i*n/2-s*r,l+s*C*n+a*r,p),f=u(.82,-.012),m=u(.82,.012),h=u(r.range(.15,.57),.014);c.push(h,e>0?f:m,e>0?m:f)}}_+=i}let v=new W;return v.setAttribute(`position`,new I(a,3)),v.setAttribute(`patina`,new I(s,3)),v.setIndex(c),v}var s4={front:2.55,back:1.18};function c4(){let e=[],t=[],n=[],r=new z,i=`#ad3222`,a=`#652b28`,o=`#e4b567`,s=(n,i,a)=>{for(let o=0;o<=32;o++){let s=o/32,c=(s-.5)*3.8,l=Math.max(0,1-(c/1.78)**2),u=Math.sin(26*s+n*2)+.54*Math.sin(57*s),d=G.lerp(s4.front,s4.back,n)-.19*l-.22*Math.sin(n*Math.PI)+.042*u-i*(1+.11*Math.sin(s*19));e.push(c,d,1.12-2.24*n+i*(.15+.09*u)),r.set(a).multiplyScalar(.94+.14*u-.27*n),t.push(r.r,r.g,r.b)}};function c(t,r,i,a=!1){let o=e.length/3;for(let e of[t,r])s(a?0:e,a?e:0,i);for(let e=0;e<32;e++){let t=o+e,r=t+1,i=t+32+1,a=i+1;n.push(t,r,i,i,r,a,t,i,r,i,a,r)}}c(0,.055,a),c(.055,.085,o);for(let e=0;e<8;e++)c(.085+e*.105,.085+(e+1)*.105,`#ddbb88`);c(.925,1,i),c(0,.26,i,!0),c(.26,.3,o,!0),c(.3,.37,a,!0);let l=new W;return l.setAttribute(`position`,new I(e,3)),l.setAttribute(`patina`,new I(t,3)),l.setIndex(n),l}function l4(e){let t=e.solids.find(e=>e.group===2001&&e.tag===`bridge`);if(!t)return;let{min:n,max:r}=t.box,i=(n.x+r.x)/2,a=(n.z+r.z)/2,o=e.rivers.find(e=>{let t=hr(e,i,a);return t&&t.dist<t.halfWidth&&t.surfaceY<=n.y});return o?{bridge:t,river:o,piers:e.solids.filter(e=>e.group===t.group&&e.tag===`pillar`),x:i,z:a,camp:e=>e.pos.x<n.x&&e.pos.x>n.x-28&&Math.abs(e.pos.z-a)<20}:void 0}function u4(e,t,n){let{river:r,bridge:i}=e,a=new o(i.id+651),s=new r1(!1,a);function c(e,i,o){if(n.overlaps(e,i,.83)||t.normal(e,i).y<.78)return;let c=hr(r,e,i);if(!c||Math.abs(c.dist-c.halfWidth)>.8)return;let l=t.height(e,i),u=new L(e,l-.036,i);for(let t=0;t<13;t++){let t=a.range(0,6.28),n=a.range(.19,.64)*o,c=new L(e+n*Math.sin(t),l+o*a.range(.15,.78),i+n*Math.cos(t)),d=a.range(.029,.064),f=a.pick([`#354632`,`#6a6937`,`#5c5336`,`#939147`]),p=hr(r,c.x,c.z);p&&Math.abs(p.dist-p.halfWidth)<1.5&&s.blade(u,c,t,d,f)}if(a.chance(.54)){let t=new L(e-.2*o,l+.95*o,i+.14*o);s.stem(u,t,.014,.009,`#755339`,3),s.stem(t,t.clone().add(new L(-.14,.21,.071)),.048,.023,`#f2c579`,3)}}for(let t=1;t<r.points.length;t++){let n=r.points[t-1],i=r.points[t],o=i.x-n.x,s=i.y-n.y,l=Math.hypot(o,s);if(!(l<.01||Math.hypot(n.x-e.x,n.y-e.z)>l+46))for(let i=a.range(0,5.5);i<l;i+=a.range(4.2,8.3)){let u=i/l,d=n.x+u*o,f=n.y+u*s;if(!(Math.abs(f-e.z)<3.8||Math.hypot(d-e.x,f-e.z)>45)){for(let n of[-1,1])if(a.chance(.62)){let i=G.lerp(r.widths[t-1],r.widths[t],u)/2,p=a.int(2,5);for(let t=0;t<p;t++){let t=n*(i+a.range(.06,.76)),r=a.range(-.88,.88),u=d+(r*o-t*s)/l,p=f+(r*s+t*o)/l;Math.abs(p-e.z)>2.4&&c(u,p,a.range(.69,1.02))}}}}}let l=s.finish();return l.setAttribute(`patina`,l.getAttribute(`color`)),l}var d4=`#23232b`,f4=`#823e28`,p4=`#83604a`,m4=`#4e3832`,h4=`#c22e19`,g4=`#721c18`,_4=`#dda650`,e3=`#f4eadd`,t3=new pe(.5,.5,1,12),n3=new mn(.5),r3=new j(.5),i3=new an(.5),a3=new j(.5),o3=a3.attributes.position;for(let e=0;e<o3.count;e++)o3.getY(e)===0&&o3.setY(e,.29);var s3=new lt([[0,0],[.23,.02],[.38,.17],[.34,.4],[.38,.42],[.38,.47],[.29,.465],[.28,.4],[0,.32]].map(([e,t])=>new sr(e,t)),12),c3=`#7b8b46`,l3=new W;l3.setAttribute(`position`,new I([-.5,-.5,.5,.5,-.5,.5,0,.5,.5,-.5,-.5,-.5,.5,-.5,-.5,0,.5,-.5],3)),l3.setIndex([0,1,2,5,4,3,0,2,5,0,5,3,2,1,4,2,4,5,0,3,4,0,4,1]);var u3=[`#c09669`,`#a7704e`,`#ad8261`,`#d3ab79`];function d3(e){let t=[],n=[],r=[],i=new z;function a(r,a,o,s){let c=a/3.85,l=.09*Math.sin(4*a+e)*c+.13*Math.sin(7*r-a*2)*c*c;t.push(r+.14*c*c,-a-.2*c*Math.sin(3*r),l+o*s),n.push(i.r,i.g,i.b)}for(let n of[-1,1]){function o(e,o,s,c){i.set(e);for(let e=0;e<=o;e++){let i=t.length/3;for(let t=0;t<2;t++){let[r,i]=c(e/o,t);a(r,i,n,s)}e&&(n===1&&r.push(i,i-1,i-2,i+1,i-1,i),n!==-1&&s||r.push(i-2,i-1,i,i,i-1,i+1))}}if(n===1)for(let t=0;t<14;t++)o(t===0||t===13?g4:t===1||t===12?_4:h4,22,0,(n,r)=>{let i=(t+r)/14;return[.04+1.51*i,3.85*n-(.68*(1-Math.abs(2*i-1))+.22*Math.sin(27*i+e)**2)*n**12]});o(d4,40,.048,(e,t)=>{let n=e*2*Math.PI,r=.47*t;return[.8+r*Math.cos(n),1.26+r*Math.sin(n)]}),o(e3,40,.063,(e,t)=>{let n=e*5.95+.19,r=.455+.093*t+.024*Math.cos(n*3);return[.8+r*Math.cos(n),1.26+r*Math.sin(n)]});for(let e of[-1,0,1])o(e3,5,.083,(t,n)=>[.74+.18*e+.22*(t-.5)+(1-n)*.14*(1-t*t),1.26+.11*e-(t-.5)*.61])}let o=new W;return o.setAttribute(`position`,new I(t,3)),o.setAttribute(`patina`,new I(n,3)),o.setIndex(r),o}var f3=class extends uy{ricePot(){let e=this.yaw;for(let t=0;t<3;t++)this.yaw=e+t*Math.PI*2/3,this.add(t3,p4,.35,.94,0,.086,2.33,.083,.46);this.yaw=e,this.add(t3,d4,0,1.32,0,.033,.91,.033);for(let e of[1.65,1.71,1.77])this.add(t3,_4,0,e,0,.24,.046,.24);this.add(s3,d4,0,.61,0,1,1,1),this.add(t3,`#944625`,0,1.017,0,.55,.012,.55);for(let e of[-1,1])this.box(d4,.18*e,1.17,0,.044,.49,.052,e*.84)}tollDecor(e){if(e.kind===`campfire`&&e.tag!==`brazier`)return this.ricePot(),!1;if(e.kind===`banner`){this.add(t3,d4,0,2.76,0,.107,5.52,.107),this.box(m4,.79,5.18,0,1.97,.095,.091);for(let e of[1.31,4.86,5.28])this.add(t3,_4,0,e,0,.15,.091,.15);let t=d3(e.seed);this.add(t,h4,0,5.18,0,1,1,1),t.dispose()}else if(e.kind===`house`&&e.tag===`bandit-tent`){let e=this.indices.length;for(let e of[-1,1])for(let t=-3;t<=3;t++){let n=t*.67;this.box(t===-3||t===3?g4:t%2?`#bb8958`:`#cf9c68`,e*1.15,1.25,n,3.51,.102,.67,-e*.811),this.box(m4,e*1.15,1.25,n+.32,3.53,.138,.044,-e*.811)}this.recordRoof(e);for(let e of[-1,1]){for(let t of[-2.21,2.21])this.box(d4,e*1.22,1.32,t,3.83,.141,.18,-e*.811);for(let t of[.17,.76,.82])this.box(t===.76?_4:g4,e*(2.3*t+.063),2.5*(1-t)+.062,0,.115,.04,4.68,-e*.811)}this.box(m4,0,2.53,0,.14,.16,5.37);let t=this.indices.length;for(let e=-2;e<=2;e++)this.box(e%2?h4:`#dba451`,-2.78,1.27,e*.71,4.58,.087,.701,.27),this.box(m4,-2.78,1.27,e*.71+.34,4.63,.12,.038,.27);this.recordRoof(t);for(let e of[-1,1])this.box(p4,-4.89,.33,e*1.67,.11,.91,.13,.08),this.box(d4,-1.36,.86,e*1.67,.12,1.86,.13,-.05)}else if(e.kind===`torii`){for(let e of[-1,1]){for(let t of[.85,2.89,3.06,3.19])this.add(t3,t===3.06?_4:d4,e*2.09,t,0,.497,.088,.497);for(let t=0;t<3;t++){let n=e*(.32+.27*t),r=.55-.115*t;this.box(t===1?_4:h4,e*2.28+r*Math.sin(n),3.06-r*Math.cos(n),0,.11,r*2,.036,n)}}return!1}else return!1;return!0}battlements(e,t,n,r,i){r>t&&(this.yaw=Math.PI/2);let a=Math.max(t,r),o=Math.min(t,r),s=Math.round(a/2),c=a/s,l=.17;this.box(`#77786b`,0,l/2,0,a,l,o);for(let t=0;t<s;t++){let r=c*(t+.5)-a/2,s=c-i.range(.54,.66),u=n-l;this.box(i.pick([`#a8a594`,`#767973`,`#949481`]),r,l+u*.42,0,s,u*.84,o+.046);let d=u2(e,s+.075,u*.16,o+.104,t);this.add(d,`#626962`,r,n-u*.16,0,1,1,1),d.dispose();for(let e of[-1,1])for(let t=0;t<3;t++){let t=i.range(.54,1.89);this.add(a3,i.pick([`#404840`,`#535e36`,`#363e3e`]),r+i.range(-.4,.4),.28-t/2,e*(o/2+.052),i.range(.09,.37),t,.098,i.range(-.07,.07))}}this.yaw=0}fractures(e,t,n,r,i){let{min:a}=e.box,o=e.tag===`hall-wall`||e.tag===`hall-pier`,s=e.tag===`fort-tower`&&n<6,c=e.tag===`fort-wall`&&a.x>14,l=l2(e,t,r),u=[`#8b8675`,`#ac9a7c`,`#cfbb9b`,`#646459`,`#777b68`],d=(e,t,n)=>{for(let r=0;r<5;r++){let r=i.range(-1.12,1.12),a=i.range(.21,.63);this.add(i3,i.pick([`#818445`,`#9c9c55`,`#515632`]),e-Math.sin(r)*a*.24,t+.24*a*Math.cos(r),n+i.range(-.08,.08),.078,a,.092,r)}};if(o||s||c||l){let e=c||o&&r>t+.1&&t<1;e&&(this.yaw=Math.PI/2);let a=e?r:t,f=e?t:r,p=Math.ceil(Math.min(a,4.6)/.58);for(let e=0;e<p;e++){let t=(e+.5)/p,r=l?l*(a*.5-3.7*t):a*(t-.5),c=f/2-.15,m=(o?1.02:1.16)*(.14+.86*(l?t:1-t))*i.range(.69,1.19),h=s||o?1:-1;if(e%4==2){d(r,n,h*c);continue}let g=Math.min(.83,(l?3.7:a)/p*i.range(.88,1.25)),_=i.range(.36,.54);this.box(i.pick(u),r,n+.16*m-.05,h*c,g,.67*m+.12,_,i.range(-.22,.22)),m>.27&&this.add(n3,i.pick(u),r-.071,n+m*.49,h*c+.032,g*1.14,m,.62,i.range(-.42,.42)),e%3==0&&d(r,n+m*.63,h*c),o&&f>2&&this.add(n3,i.pick(u),r,n+.15*m,-c,g,m,.59,i.range(-.52,.52))}this.yaw=0}if(o){let e=r>t&&t<1;e&&(this.yaw=Math.PI/2);let o=e?r:t,s=(e?t:r)*.5;for(let e of[-1,1]){let t=i.range(-.075,.075);this.box(m4,0,n-.46,e*s,o-.035,.18,.27,t);for(let r=-o/2+.23;r<o/2;r+=.91)this.box(d4,r,n-.59+r*t,e*(s+.031),.21,.24,i.range(.42,.68),t+.07),i.chance(.55)&&d(r,n-.4+r*t,e*(s+.075))}this.yaw=0,a.x===-6.5&&r>2&&(this.box(`#70402b`,.19,1.47,r/2+.27,2.99,.26,.32,-.59),this.box(d4,.12,1.34,r/2+.305,2.89,.086,.341,-.59)),a.x===0&&this.box(p4,-.35,.76,r/2+.49,2.94,.23,.28,-.07)}if(o||c||s||e.tag===`fallen-section`||l&&e.tag===`fort-wall`){let e=6-a.y;for(let n of[-1,1]){if(l&&n!==l||c&&n>0)continue;let a=n*t*.5,f=s?r/2:0;for(let t=0;t<14;t++){let r=i.next(),c=(s||l?1.94:1.23)*r,p=a+n*c,m=f+i.range(-1,1)*(.67+r*.92),h=(1-r)*.89+.12;this.add(r>.34?r3:n3,i.pick(u),p,e+.025,m,h*i.range(.8,1.6),h*i.range(.47,1),h*i.range(.71,1.47),i.range(-.48,.48)),o&&r<.38&&this.add(n3,i.pick(u),a+n*c*.48,e+.61-r,m,h*.91,h*1.1,h,i.range(-.68,.68)),t%9==1&&d(p,e,m)}}}if(e.tag===`fort-tower`&&!s)for(let e=0;e<43;e++){let a=i.range(-.48,.48)*t,o=i.pick([-1,1])*i.range(.29,.48)*r;this.add(r3,i.pick(u),a,n-.012,o,i.range(.12,.58),i.range(.09,.21),i.range(.13,.58),i.range(-.25,.25)),e%11==0&&d(a,n,o)}}ruinDetails(e,t,n,r){if(e.tag===`gatehouse`&&t<.5)return;let{min:i,max:a}=e.box,s=new o(Math.round(i.x*173+i.z*57+a.y*73));this.fractures(e,t,n,r,s);let c=e.tag===`rubble`||e.tag===`fallen-section`,l=e.tag===`fort-tower`&&n<6;if(c||l||e.tag===`gatehouse`||e.tag===`hall-wall`)for(let e=0;e<(c?2:1)*(t+r);e++){let e=s.range(-.48,.48)*t,i=s.pick([-1,1])*s.range(c?.06:.39,.49)*r,a=s.range(.11,c?.72:.45);this.add(r3,s.pick([`#817669`,`#c1b39b`,`#66695f`,`#53544a`,c3]),e,n-.022,i,a,s.range(.11,.158),a*s.range(.52,1),s.range(-.12,.12))}let u=e.tag===`rubble`&&t>6&&r<1,d=l||e.tag===`fallen-section`;if(u||d||e.tag===`rubble`&&t<2){let e=u&&a.z<=-120?-1:1,i=d?1.1:.4,o=l?t-2:t,c=[`#746f68`,`#b3afa4`,`#616962`,`#4a4f44`,`#a4997e`];for(let t=-o/2+.18;t<o/2;t+=s.range(.25,.53)){let a=s.range(.45,.98),o=s.range(.48,1.05)*i,u=t+ +!!l,f=s.range(.39,.79);this.add(a<.7?r3:n3,s.pick(c),u,n-o*f,e*(r/2+s.range(-.15,.08)),a,o,s.range(.38,.8),s.range(-.39,.39)),d&&this.add(n3,s.pick(c),u,n-i+.08,r/2+s.range(.04,.22),a*1.21,s.range(.42,.94),s.range(.62,1.1),s.range(-.3,.3))}}if(e.tag===`arch-springer`){let e=a.z<-145?1:-1;for(let n of[-1,1]){this.yaw=n*Math.PI/2;let i=new ft(.83,.248,.184),a=i.attributes.position;for(let t=0;t<a.count;t++)a.setY(t,a.getY(t)*(1+n*e*a.getX(t)/1.49));for(let a=0;a<6;a++){let o=.086+a*.176,c=1.49*(1-Math.cos(o))-.095;this.add(i,a===0?`#6c6558`:s.pick([`#d7c5a4`,`#b19c7c`,`#dccbb0`]),n*e*(r/2-c),1.49*Math.sin(o)-.61,t/2+.064,1,1,1,o*n*e)}i.dispose()}}let f=e.tag===`fort-tower`||e.tag===`gatehouse`;if(f&&!l)for(let i=0;i<4;i++){this.yaw=i*Math.PI/2;let o=i%2?r:t,s=(i%2?t:r)/2+.079;if(e.tag===`gatehouse`&&i===1&&a.z<-145){this.box(p4,0,n-.34,s+.06,2.3,.13,.225,.043);for(let e of[-.86,.86])this.box(d4,e,n-.34+e*.043,s-.049,.09,.17,.255);let e=d3(22);this.add(e,h4,-.7,n-.33,s+.14,.86,.97,.58),e.dispose()}for(let e of[-1,1]){let t=o*.279*e;this.box(`#23262a`,t,n-1.73,s-.04,.21,1.08,.143);for(let e of[-1,1])this.box(`#726f62`,t,n-1.73+e*.55,s-.036,.62,.16,.231,e*.018)}}if(f||e.tag===`fort-wall`||e.tag===`fort-parapet`||e.tag===`hall-wall`||e.tag===`fallen-section`)for(let i=0;i<4;i++){this.yaw=i*Math.PI/2;let a=i%2?r:t,o=(i%2?t:r)/2,c=a<=2.01||l||e.tag===`fallen-section`,u=i%2==1&&l2(e,t,r)===(i===1?1:-1);if(c)for(let e=.32;e<n-.23;e+=s.range(.48,.79)){let t=a*s.range(-.32,.32),n=s.range(.31,.71);this.add(n3,s.pick([`#666e69`,`#9b9785`,`#83887b`]),t,e,o-(u?.24:.065),Math.min(a,n*1.64),n,u?.94:.52,s.range(-.42,.42))}if(!u)for(let e=0;e<Math.round(a/(c?1.85:3.6));e++){let e=s.range(-.34,.34)*a,t=n-s.range(.14,Math.min(1.8,n*.55));for(let n=0;n<5;n++){let r=s.range(.07,.25),i=Math.min(t,s.range(.24,1.19)),c=G.clamp(e+s.range(-.51,.51),-.41*a,.41*a);this.add(a3,n%3?c3:`#596347`,c,t-i/2,o-.016,r,i,.256,s.range(-.14,.14))}}}this.yaw=0}tollSolid(e,t,n,r,i){if(e.group===2001){if(e.tag===`bridge`){let e=Math.ceil(t/.39),a=t/e;this.box(m4,0,(n-.009)/2,0,t,n-.009,r-.024);for(let o=0;o<e;o++){let e=(o+.5)*a-t/2;this.box(i.pick(u3),e,n-.032,0,a-.018,.064,r);for(let t of[-1,1])this.box(d4,e,n-.002,t*(r/2-.31),.05,.007,.051)}for(let e of[-1,1])this.box(d4,0,n*.42,e*(r/2-.026),t-.028,n*.63,.072)}else if(e.tag===`beam`){let e=Math.ceil(t/2.25),i=t-.16;this.box(m4,0,n*.48,0,i,n*.92,r*.88);for(let e of[.12,.52,.87])this.box(e===.52?p4:f4,0,n*e,0,i-.024,.17*n,r);this.box(d4,0,.971*n,0,i,.058*n,r+.024);for(let t=0;t<=e;t++){let a=i*(t/e-.5);this.box(d4,a,n*.5,0,.16,n,r+.05);for(let e of[.18,.77,.84])this.box(_4,a,n*e,0,.168,.045*n,r+.065);t<e&&this.box(f4,a+i/(2*e),n*.48,0,Math.hypot(i/e-.17,.61*n),.094,r+.014,(t%2?1:-1)*Math.atan2(.61*n,i/e-.17))}}else if(e.tag===`pillar`&&e.shape===`cylinder`){let e=Math.min(t,r);this.add(t3,m4,0,n/2,0,e,n,e);for(let t of[.78,.83,.88])this.add(t3,t===.83?d4:p4,0,n*t,0,e+.038,.046*n,e+.038)}else return!1}else if(e.group===101&&e.tag===`merlons`)this.battlements(e,t,n,r,i);else if(e.group===101&&e.material===`stone`){let i=u2(e,t,n,r);this.add(i,`#8c928c`,0,0,0,1,1,1),i.dispose(),this.ruinDetails(e,t,n,r)}else if(e.group===101&&e.tag===`palisade`){r>t&&(this.yaw=Math.PI/2);let e=Math.max(t,r),a=Math.min(t,r),o=Math.max(1,Math.round(e/.46)),s=e/o,c=n-.04,l=Math.min(.6,n*.18),u=c-l;this.box(`#302528`,0,u/2+.01,0,e,u-.02,.86*a),this.box(d4,0,c-l/2,0,e,l,a);for(let t=0;t<o;t++){let r=(t+.5)*s-e/2,o=l*i.range(.55,1);if(this.add(t3,i.pick([p4,f4,m4,`#684633`]),r,(n-o)/2,0,s,n-o,a),this.add(l3,i.pick([`#be8756`,`#94542d`,`#d29b60`]),r,n-o/2,0,s,o,a+.018),t%4==1)for(let e of[.36,.72])for(let t of[-1,0,1])this.box(t===0?d4:_4,r,n*e+t*.071,0,.16,.06,a+.094)}for(let t of[.36,.72])this.box(d4,0,n*t,0,e-.024,.17,a+.051);for(let t=-e/2+2.7;t<e/2-1;t+=5.5)for(let e of[-1,1]){let r=e*(a/2+.052);this.box(h4,t,n*.525,r,1.08,n*.44,.033),this.box(d4,t,n*.565,r,.69,.69,.049,.785);for(let e=-1;e<=1;e++)this.box(e3,t+.144*e,n*.565-.05*e,r,.066,.46,.06,-.33)}if(e>5)for(let t of[-1,1]){let r=-e/2+Math.min(e-1.42,4.76);for(let e=0;e<3;e++)this.box(i.pick(u3),r+i.range(-.25,.25),n*.51+e*.225,t*(a/2+.092+.027*e),2.12,.19,.049,.26-e*.065);this.box(m4,r-.27,n*.58,t*(a/2+.176),.16,1.49,.061,-.27)}}else if(e.group===101&&(e.tag===`crate`||e.tag===`wall-post`||e.tag===`barricade`)){r>t&&(this.yaw=Math.PI/2);let a=Math.max(t,r),o=Math.min(t,r),s=Math.ceil(n/.48),c=n/s;for(let e=0;e<s;e++)this.box(i.pick([p4,m4,`#9d6441`]),0,(e+.5)*c,0,a,c-.009,o);let l=e.tag===`barricade`?.024:0;for(let e of[-1,1]){this.box(d4,e*(a/2-.089),(n+l)/2,0,.146,n-l,o+.038);for(let t of[-1,1])this.box(d4,t*(a/2-.061),(n+l)/2,e*(o/2-.056),.15,n-l,.146)}for(let e of[.13,.86])this.box(f4,0,n*e,0,a+.065,.12,o+.065);if(e.tag===`barricade`)for(let e of[-1,1]){let t=Math.atan2(n*.68,a-.27);this.box(u3[0],0,n*.5,e*(o/2+.042),Math.hypot(a-.27,n*.68),.17,.069,t*e);for(let t of[-1,1])this.box(d4,t*(a/2-.18),n*(.5+.31*e*t),e*(o/2+.078),.073,.073,.027)}}else return!1;return!0}};function p3(e,t){let[n,r]=e.points,i=Math.hypot(r.x-n.x,r.z-n.z),a=(r.x-n.x)/i,o=(r.z-n.z)/i,s=t?f1(t):[];function c(e){let t=e<0?-2:i+2,r=1/0,c=0;for(let e of s){let i=(e.x-n.x)*a+(e.z-n.z)*o;Math.abs(i-t)>=r||(r=Math.abs(i-t),c=(e.x-n.x)*o-(e.z-n.z)*a)}return c}return{bridgeY:{value:(n.y+r.y)/2},bridgeAxis:{value:new p((n.x+r.x)/2,(n.z+r.z)/2,a,o)},bridgeEdges:{value:new p(i/2,e.width/2,c(-1),c(1))}}}var m3=`#c9c5b5`,h3=`#93948b`,g3=`#342c31`,_3=`#8f2819`,e6=`#db3921`,t6=`#ed4922`,n6=`#a76229`,r6=`#faa848`,i6=[`#959894`,`#838685`,`#979894`,`#aca998`,`#95938c`,`#787e80`,`#acafa6`],a6=[`#aaa99d`,`#d6ceba`,`#bdbba9`,`#ddd4be`,`#bdbba9`,`#d6ceba`,`#aaa99d`],o6=new ft,s6=new mn(.5,0);function c6(e,t,n,r){for(let i of[-1,1]){let a=(r,a,o)=>e(r,0,-.034,i*(n-a-o/2),t,.068,o);a(`#514f48`,0,.032),a(m3,.032,.031),a(`#484440`,.063,.014);let o=r-.154,s=i*(n-r/2),c=t/a6.length;for(let n=0;n<a6.length;n++){let r=n*c-t/2;e(a6[n],r+c/2,-.034,s,c-.014,.068,o),e(`#484440`,r+.0035,-.034,s,.007,.068,o),e(`#484440`,r+c-.0035,-.034,s,.007,.068,o)}a(`#484440`,r-.077,.014),a(m3,r-.063,.031),a(`#514f48`,r-.032,.032)}}function l6(e,t,n,r=!1){let i=new o(87493),a=e/2,s=t/2,c=e+.71,l=(...e)=>n(o6,...e),u=s-.62,d=e=>.234+.277*(e/u)**2,f=o6.clone(),p=f.getAttribute(`position`);function m(e,t,r,i,a,o,s){let c=o6.attributes.position;for(let e=0;e<c.count;e++)p.setY(e,c.getY(e)>0?o:s-d(r+c.getZ(e)*a));n(f,e,t,0,r,i,1,a)}for(let e=0;e<23;e++){let t=u*2/23,n=t*(e-11),r=e===11;m(`#37393b`,0,n,c-.05,t,-.035,.021);for(let e of[-1,1])m(r?m3:i.pick(i6),e*(c/2-.089),n,r?.255:.204,t-.014,-.068,r?-.04:0)}f.dispose();for(let e of[-1,1]){let t=e*(s+u)/2;l(`#373735`,0,-.8,t,c-.052,1.47,s-u-.034);for(let e=0;e<4;e++)for(let n=0,r=5+e%2;n<r;n++){let a=c/r;l(i.pick(i6),(n+.5-r/2)*a,-.252-e*.36,t,a-.011,.349,s-u-i.range(.002,.018))}}l(`#353736`,0,-.048,0,c,.08,t);let h=r?.6:2*t/37;if(u6(n,i,e-.36,t,h),c6(l,e,s,h),r){c6(l,e,s+1,1);for(let t of[-1,1])l(`#494742`,0,-.21,t*(s+.5),e-.018,.31,1)}for(let e of[-1,1]){l(g3,e*(a+.208),-.105,0,.38,.042,t);for(let n=0;n<13;n++){let r=(n+.5-6.5)*t/13,i=n%3==0?`#a7aba3`:m3;if(n===0||n===12){let n=t/13-h-.006,o=Math.sign(r);l(i,e*(a+.1885),-.041,o*(s-h/2),.377,.082,h),l(i,e*(a+.101),-.041,o*(s-h-n/2),.552,.082,n)}else l(i,e*(a+.101),-.041,r,.552,.082,t/13-.012);l(h3,e*(a+.22),.042,r,.343,.09,t/13-.008)}d6(l,n,e*(a+.21),s-.24)}}function u6(e,t,n,r,i){let a=new H(new Float32Array(48),3),o=[];for(let e=0;e<8;e++){let t=(e+1)%8;o.push(e*2,t*2,e*2+1,e*2+1,t*2,t*2+1),e>0&&e<7&&o.push(1,e*2+1,t*2+1)}let s=new W().setAttribute(`position`,a).setIndex(o),c=(r-2*i)/33;for(let r=0;r<37;r++){let i=r>=2&&r<35,o=c*(r+.5-18.5),l=t.pick([7,7,8,8,9]),u=-n/2;for(let r=0;r<l;r++){let d=r===l-1?n/2:(r+1-l/2)*n/l+t.range(-.068,.068),f=(d+u)/2,p=c-t.range(.004,.013),m=Math.abs(f)>.91&&t.chance(.24)?`#798260`:t.pick(i6),h=d-u-t.range(.005,.012),g=t.range(.026,.065),_=t.range(.005,.013);for(let e=0;e<4;e++){let n=g*t.range(.65,1.22),r=e<2?-1:1,i=e===0||e===3?-1:1;for(let t of[0,1]){let s=f+r*(h/2-t*_),c=o+i*(p/2-t*_),l=n*(t?.82:1),u=t?0:-.009,d=4*e+t;a.setXYZ(d,s-(e%2?0:r*l),u,c-(e%2?i*l:0)),a.setXYZ(d+2,s-(e%2?r*l:0),u,c-(e%2?0:i*l))}}if(i&&e(s,m,0,0,0,1,1,1),Math.abs(f)>.72&&t.chance(.38)){let n=t.int(2,6);for(let r=0;r<n;r++){let n=f+t.range(-.078,.078),r=t.range(.042,.11),a=t.range(.011,.041);i&&e(s6,`#7b8b46`,n,-.002,o+c*.495,r,.009,a)}}u=d}}s.dispose()}function d6(e,t,n,r){let i=Math.max(5,Math.round(2*r/1.6)),a=2*r/i;e(_3,n,.182,0,.155,.15,2*r+.145),e(e6,n,.257,0,.172,.055,2*r+.145),e(e6,n,.555,0,.106,.084,2*r+.11),e(_3,n,.807,0,.16,.081,2*r+.245),e(t6,n,.88,0,.19,.106,2*r+.256);for(let t=0;t<i;t++)for(let i of[-1,0,1]){let o=-r+(t+.5)*a+i*.39;e(e6,n,.525,o,.078,.506,.071),e(t6,n,.726,o,.099,.067,.156),e(_3,n,.306,o,.103,.048,.14)}for(let o=0;o<=i;o++){let s=o*a-r,c=!o||o===i,l=c?.267:.196;e(`#2a2122`,n,.554,s,l,1.033,l),e(g3,n,.162,s,l+.048,.221,l+.046);for(let t of[.281,.97])e(n6,n,t,s,l+.028,.035,l+.028);for(let e of[-1,1])t(s6,r6,n,.674,s+e*l*.5,.072,.073,.029);e(`#6a3921`,n,1.046,s,l+.044,.086,l+.044),e(r6,n,1.09,s,l+.035,.016,l+.035);let u=c?1:.72;t(p6,n6,n,1.098,s,u,u,u),t(m6,r6,n,1.098,s,u,u,u)}}var f6=e=>new lt(e.map(([e,t])=>new sr(e,t)),10),p6=f6([[.118,0],[.106,.047],[.06,.069],[.111,.132],[.118,.177],[.088,.227],[.03,.273],[0,.335]]),m6=f6([[.114,.037],[.111,.054],[.097,.056]]);function h6(e,t){let n=e.kind===`pagoda`&&e.tag===`temple-gate`;if(!n&&e.kind!==`torii`)return[];let{scale:r,pos:i,yaw:a}=e,o=Math.cos(a),s=Math.sin(a),c=n?`temple-gate-post`:e.tag===`ronin`?`ronin-post`:`torii-post`,l=(n?.425:.23)*r,u=i.y+(n?4.9:4.76)*r,d=[];for(let e of n?[-3.45,3.45]:[-2.09,2.09])for(let a of n?[-1,1]:[0]){let n=i.x+(e*o+a*s)*r,f=i.z+(a*o-e*s)*r,p=i.y;if(t)for(let e of[-l,0,l])for(let r of[-l,0,l])p=Math.min(p,t.height(n+e,f+r));d.push({material:`wood`,tag:c,shape:`cylinder`,box:{min:{x:n-l,y:p,z:f-l},max:{x:n+l,y:u,z:f+l}}})}return d}function g6(e,t,n){let{min:r,max:i}=t.box;return e.find(({box:e})=>Math.abs(e.min.x+e.max.x-r.x-i.x)<.01&&Math.abs(e.min.z+e.max.z-r.z-i.z)<.01&&e.max.y>=i.y-(t.tag===`temple-gate-post`?.605*n:0)-.01&&e.min.y<i.y)}var _6=e=>e.tag===`temple-gate-post`||e.tag===`torii-post`||e.tag===`ronin-post`;function eb(e){if(!e.hunts?.some(e=>e.bounds.length>=3&&e.trails.length))return;let t=e.zones.filter(e=>e.kind===`deepWater`&&e.tag===`valley gorge`).map(e=>e.box);if(t.length||e.falls?.some(e=>e.dir.z<-.95&&Math.abs(e.lip.z-658)<.1&&e.drop>=8))return{z:658,gorge:t}}function tb(e,t=eb(e)){if(!t)return[];let{cols:n,rows:r,originX:i,originZ:a,heights:o,cellSize:s}=e.terrain,c=Math.round((t.z-a)/s),l=[],u=e.hunts.flatMap(e=>e.bounds.map(e=>e.x)),d=Math.max(1,Math.floor((Math.min(...u)-i)/s)),f=Math.min(n-2,Math.ceil((Math.max(...u)-i)/s));if(c<1||c>=r)return[];let p=2.7*s;for(let e=d;e<=f;e++){let t=c*n+e;o[t]-o[t-n]>p&&l.push(t,t-n)}for(let{points:a}of e.paths??[])for(let e=1;e<a.length;e++){let u=a[e-1],m=a[e];if(u.z<t.z==m.z<t.z)continue;let h=u.x+(m.x-u.x)*(t.z-u.z)/(m.z-u.z),g=Math.round((h-i)/s);if(!(g<d||g>f||o[c*n+g]-o[(c-1)*n+g]>p))for(let e of[-1,1])for(let t=c;t<r;t++){let r=!1;for(let i=g;i>=d&&i<=f&&Math.abs(i-g)*s<=12;i+=e){let a=t*n+i;if(!(o[a+e]-o[a]<=p)){l.push(a+e,a),r=!0;break}}if(!r)break}}return l}function nb(e,t){let{cols:n,originX:r,originZ:i,cellSize:a,heights:s,arenaEdges:c}=e.terrain,l=[],u=e.falls??[],d=eb(e),f=d?.gorge??[],p=d?tb(e,d):[];if((!c?.length||!u.length)&&!p.length&&!f.length)return{faces:l};let m=new Uint8Array(s.length),h=e.solids.filter(e=>e.climbable||e.tag?.startsWith(`gate`)||e.tag===`stairs`||e.tag===`seal`||e.tag===`runnable`).map(e=>e.box);for(let t of e.zones)t.kind===`climb`&&h.push(t.box);for(let t of e.forts)t.gate&&h.push(t.gate),t.seal&&h.push(...t.seal);let g=Math.max(3,a*Math.tan(70*Math.PI/180)),_=new Map,v=c??[];for(let e=0;e<v.length;e+=2){let t=v[e],o=v[e+1];if(s[t]-s[o]<g)continue;let c=r+o%n*a,l=i+Math.floor(o/n)*a;u.some(e=>Math.abs(s[o]-e.foot.y)<5&&Math.abs(s[t]-e.lip.y)<8&&Math.hypot(c-e.foot.x,l-e.foot.z)<145)&&(m[t]=m[o]=255,s[o]<s[_.get(t)??t]&&_.set(t,o))}for(let e=0;e<p.length;e+=2){let t=p[e],n=p[e+1];m[t]=m[n]=255,s[n]<s[_.get(t)??t]&&_.set(t,n)}let y=e.solids.filter(e=>e.tag===`rock-face-cap`||e.tag===`gorge-cap`).map(e=>e.box);for(let e of[f,y])for(let{min:t,max:o}of e){let c=e===y,l=c?Math.ceil(5/a):1,u=Math.max(0,Math.floor((t.x-r)/a)-l),d=Math.min(n-2,Math.ceil((o.x-r)/a)+l),f=Math.max(0,Math.floor((t.z-i)/a)-l),p=Math.min(s.length/n-2,Math.ceil((o.z-i)/a)+l);for(let e=f;e<=p;e++)for(let t=u;t<=d;t++){let r=e*n+t;for(let e of[r+1,r+n])Math.abs(s[r]-s[e])>=(c?a:g)&&(m[r]=m[e]=255)}}for(let[c,d]of _){let p=s[c]-s[d],m=d%n-c%n,g=Math.floor(d/n)-Math.floor(c/n),_=r+d%n*a,v=i+Math.floor(d/n)*a,y=Math.imul(c,17239)^e.backdrop.seed;if(!new o(y).chance(Math.min(.77,.21+.031*p)))continue;let b=_-m*a*.5,x=v-g*a*.5,S=a*.5+3;f.some(({min:e,max:t})=>b>=e.x-7&&b<=t.x+10&&x>=e.z-7&&x<=t.z+7)||t.overlaps(b,x,S)||h.some(({min:e,max:t})=>b>=e.x-S&&b<=t.x+S&&x>=e.z-S&&x<=t.z+S)||u.some(({lip:e,foot:t,halfWidth:n})=>Math.hypot(b-e.x,x-e.z)<n+S+Math.hypot(t.x-e.x,t.z-e.z))||e.rivers.some(e=>{let t=hr(e,b,x);return t&&t.dist<t.halfWidth+S})||l.push({x:_,y:s[d],z:v,nx:m,nz:g,rise:p,seed:y})}return{faces:l,mask:m}}function rb(e,t){let{x:n,y:r,z:i,nx:a,nz:s,rise:c,seed:l}=e,u=new o(l^29277),d=t.data.cellSize,f=[],p=[];function m(e,o,l,u=!1){let p=n-a*d,m=i-s*d,h=c;for(let n=0;n<Math.abs(e);n+=d){let i=Math.min(n+d,Math.abs(e)),c=i*Math.sign(e),l=t.height(p+s*c,m-a*c)-r;if(l<o){e=Math.sign(e)*(n+(i-n)*(h-o)/(h-l));break}h=l}let g=n+s*e+a*l,_=i-a*e+s*l;f.push(g,u?Math.min(r+o,t.height(g,_)-.16):r+o,_)}let h=u.range(-.45,.45),g=u.chance(.77),_=g?c-u.range(.16,.49):c*u.range(.45,.86),v=u.int(2,3),y=u.range(1.54,2.18),b=u.range(.36,.71);for(let e=0;e<v;e++){let t=e===0?_:e===1?u.range(.66,1.83):u.range(.19,.51)*c,n=e===0&&g?t*u.range(.03,.31):-.51,r=e===0?0:(e===1?-1:1)*y*.39,i=y*(e===0?1:.63),a=u.range(-.36,.36),o=f.length/3;for(let e=0;e<6;e++){let s=a+(e+u.range(-.16,.16))*Math.PI*2/6,l=Math.cos(s),f=Math.sin(s),g=u.range(.76,1.04),_=Math.min(2.8,(t-n)*.25)*(.79+.18*l+.12*f),v=n+(t-n)*(.48+.18*l);for(let a=0;a<3;a++){let s=a===0?n:a===1?v:t-_,y=g*(a===0?1:a===1?u.range(.71,1.07):u.range(.59,1.02)),x=r+i*l*y+h*s/c,S=a===0&&n>0?-b:a===2?-.06:.08;m(x,s,b*f*y*(a===2?.62:1)+S-d*Math.max(0,s/c),a===0);let C=o+e*3+a,w=o+(e+1)%6*3+a;a?p.push(C-1,C,w-1,w-1,C,w):p.push(C,w,o+18+1),a===2&&p.push(C,o+18,w)}}m(e===0?0:r,t,e===0&&g?-d:-d*t/c-.18,!0),m(0,n,-d*Math.max(0,n/c)-.14,!0)}let x=new W;return x.setAttribute(`position`,new I(f,3)),x.setIndex(p)}var ib=L,ab=2*Math.PI,ob=[`#757a7d`,`#999890`,`#7b8588`,`#858884`,`#717b79`],sb=[`#76834a`,`#696e43`,`#50624a`,`#848955`],cb=[`#b72e11`,`#c3540c`,`#e48015`,`#932510`,`#76340a`],lb=new Map,ub=class{field;random=new o(203);xyz=[];rgb=[];indices=[];constructor(e){this.field=e}point(e,t,n,r,i=1){let a=lb.get(r);return a||lb.set(r,a=new z(r)),this.rgb.push(a.r*i,a.g*i,a.b*i),this.xyz.push(e,t,n),this.xyz.length/3-1}quad(e,t,n,r){this.indices.push(e,t,n,e,n,r)}fold(e,t,n){for(let r=0;r<n.length;r++){let i=([e,t,i])=>this.point(e,t,i,n[r],this.random.range(.83,1.08));this.quad(i(e[r]),i(e[r+1]),i(t[r+1]),i(t[r]))}}turn(e,t,n,r){let i=this.xyz.length,a=Math.cos(n),o=Math.sin(n);r();for(let n=i;n<this.xyz.length;n+=3){let r=this.xyz[n]-e,i=this.xyz[n+2]-t;this.xyz[n]=e+a*r+o*i,this.xyz[n+2]=t-o*r+a*i}}lean(e,t,n){let r=this.xyz.length;n();for(let n=r;n<this.xyz.length;n+=3)this.xyz[n+2]+=t*(this.xyz[n+1]-e)}block(e,t,n,r,i,a,o,s=0,c=!1){let l=this.xyz.length/3,u=Math.cos(s),d=Math.sin(s);for(let s=0;s<4;s++){let l=(s===0||s===3?-.5:.5)*n,f=(s<2?-.5:.5)*r,p=e+l*u+f*d,m=t+f*u-l*d,h=c?this.field.height(p,m):0;this.point(p,i+h,m,o,.62),this.point(p,a+h,m,o,this.random.range(.87,1.14))}this.quad(l+1,l+7,l+5,l+3),c||this.quad(l,l+2,l+4,l+6);for(let e=0;e<8;e+=2){let t=l+e,n=l+(e+2)%8;this.quad(t,t+1,n+1,n)}}turned(e,t,n,r,i=8,a=1){let o=this.xyz.length/3;for(let[s,c]of n)for(let n=0;n<i;n++){let l=n*ab/i,u=this.point(e+c*Math.sin(l),s,t+c*a*Math.cos(l),r,this.random.range(.85,1.08)),d=n===i-1?u-i+1:u+1;u>=o+i&&this.quad(u-i,d-i,d,u)}let s=this.xyz.length/3-i;for(let e=1;e<i-1;e++)this.indices.push(s,s+e,s+e+1,o,o+e+1,o+e)}stroke(e,t,n,r,i,a,o=0,s=0){let c=r*.5*Math.cos(o),l=r*.5*Math.sin(o),u=-i*.5*Math.sin(o),d=i*.5*Math.cos(o),f=(r,i)=>this.point(e+r,t+i,n+r*s,a);this.quad(f(-c-u,-l-d),f(-c+u,-l+d),f(c+u,l+d),f(c-u,l-d))}stem(e,t,n,r,i,a=5){let o=t.clone().sub(e).normalize(),s=new ib().crossVectors(o,Math.abs(o.y)>.95?new ib(1,0,0):new ib(0,1,0)).normalize(),c=new ib().crossVectors(o,s),l=this.xyz.length/3,u=new ib,d=new ib;for(let f=0;f<a;f++){d.copy(s).multiplyScalar(Math.cos(f*ab/a)).addScaledVector(c,Math.sin(f*ab/a));let p=this.random.range(.75,1.15);u.copy(e).addScaledVector(d,n).addScaledVector(o,-.34*n);let m=this.point(u.x,u.y,u.z,i,p);u.copy(t).addScaledVector(d,r).addScaledVector(o,.34*r),this.point(u.x,u.y,u.z,i,p);let h=l+(f+1)%a*2;this.quad(m,h,h+1,m+1)}}tuft(e,t,n,r,i=.09){let a=this.point(e,this.field.height(e,t)+i,t,r,1.25);for(let i=0;i<6;i++){let o=i*ab/6,s=n*this.random.range(.69,1.15),c=e+s*Math.cos(o),l=t+s*Math.sin(o),u=this.point(c,this.field.height(c,l)-.06,l,r,.53);this.indices.push(a,i===5?a+1:u+1,u)}}spray(e,t,n){let{x:r,y:i,z:a}=e,o=this.point(r,i,a,n,1.12);for(let e=0;e<8;e++){let s=e*ab/8,c=t*this.random.range(.8,1.12)*(e%2?.41:1),l=this.point(r+c*Math.cos(s),i+c*this.random.range(-.74,.19),a+c*Math.sin(s),n,e%2?.47:1.84),u=e===7?o+1:l+1;this.indices.push(o,u,l,o,l,u)}}leaf(e,t,n){let r=this.random.range(0,ab),i=this.random.pick(cb),a=(a,o)=>{let s=e+n*Math.cos(r+a),c=t+n*Math.sin(r+a);return this.point(s,this.field.height(s,c)+o,c,i)};this.indices.push(a(0,-.054),a(3.6,.049),a(2.4,.022))}finish(){let e=new W;return e.setAttribute(`position`,new I(this.xyz,3)),e.setAttribute(`color`,new I(this.rgb,3)),e.setIndex(this.indices),this.xyz=[],this.rgb=[],this.indices=[],e}},db=`#393937`,fb=`#7b4830`,pb=`#573624`,mb=`#c09856`,hb=`#d4b478`;function gb(e,t){let n=new ub(t),r=new ub(t),{min:i,max:a}=e.box,o=(i.x+a.x)/2,s=(i.z+a.z)/2,c=a.y,l=(a.x-i.x)/2,u=(a.z-i.z)/2;if(e.tag===`waystation-firewood`){for(let e=0;e<6;e++)for(let t=0;t<9-e%2;t++){let o=c-.165-e*.168,l=s+.187*(t-4+e%2*.5),u=a.x+n.random.range(-.04,.04),d=n.random.range(.086,.099);r.turned(-o,l,[[i.x,d],[u,d]],n.random.pick([pb,`#46322a`,`#68422e`]),6),r.turned(-o,l,[[u,d*.88],[u+.004,d*.85]],n.random.pick([hb,`#b28350`,`#d9a561`]),6),t%5==e%5&&r.turned(-o,l,[[u+.004,d*.42],[u+.006,d*.38]],`#976539`,5)}for(let e of[-1,1]){for(let t of[-1,1])n.block(o+t*(l-.09),s+e*(u-.046),.09,.085,i.y,c+.04,pb);n.block(o,s+e*u/2,l*2+.05,u,c-.09,c,fb),n.block(o+e*(l-.09),s,.064,u*2+.04,c,c+.026,db)}}else{let e=Math.min(t.height(o-l,s),t.height(o+l,s))+.398;r.turned(-e,s,[[i.x-.05,.076],[a.x+.05,.076]],db,10),n.block(o,s,l*2-.22,2*u-.06,c-.6,c-.49,pb);for(let t of[-1,1]){let d=o+t*(l-.035);for(let t=0;t<12;t++){let r=t*ab/12,i=t=>new L(d,e+.39*Math.sin(t),s+.39*Math.cos(t));n.stem(new L(d,e,s),i(r),.025,.019,fb,5),n.stem(i(r),i(r+ab/12),.049,.049,db,7)}r.turned(-e,s,[[d-.062,.1],[d+.062,.1]],fb,10);for(let e=0;e<3;e++){let r=c-.49+e*.135;n.block(o+t*(l-.14),s,.065,2*u-.1,r,r+.131,e===1?fb:`#955d35`),n.block(o,s+t*(u-.06),2*l-.22,.08,r,r+.131,e===1?fb:`#955d35`)}n.block(o+t*(l-.098),s,.12,u*2,c-.096,c,pb),n.block(o,s+t*(u-.063),2*l-.12,.12,c-.096,c,pb);let f=o+t*.34;n.block(f,s,.082,2*u,c-.66,c-.58,pb),n.block(f,a.z+.025,.079,.08,c-.67,c+.077,pb),n.block(f,a.z+.025,.09,.09,c-.12,c-.05,hb);for(let e of[-1,1]){let r=s+e*(u-.15),a=o+t*(l-.08);n.block(a,r,.092,.097,e<0?i.y:c-.615,c+.03,fb),n.block(a,r,.106,.108,c-.115,c-.034,db)}}for(let e of[-1,1]){let t=s+e*u*.42;n.block(o,t,2*l-.36,u*.82,c-.49,c-.022,e===1?`#3c5961`:`#91603b`);for(let e of[-1,1])n.block(o+e*.25,t,.037,u*.83,c-.025,c-.012,hb);n.block(o,t,2*l-.35,.036,c-.023,c-.01,hb)}r.turned(.064-c,s,[[o-.4,.084],[o+.4,.084]],mb,10);for(let e of[-.26,.26])r.turned(.064-c,s,[[o+e-.016,.09],[o+e+.016,.09]],pb,10)}return a_([n.finish(),r.finish().rotateZ(-Math.PI/2)])}function _b(e,t){let n=new ub(t),{x:r,y:i,z:a}=e.pos;if(e.tag===`waystation-basket`){n.turned(0,0,[[-.16,.56],[.08,.61],[.81,.78]],`#987044`,12);for(let e=0;e<12;e++){let t=ab*e/12;n.stem(new L(.61*Math.cos(t),.05,.61*Math.sin(t)),new L(.78*Math.cos(t),.81,.78*Math.sin(t)),.026,.027,hb,4)}for(let e=1;e<=5;e++){let t=e*.16,r=.63+t*.23;n.turned(0,0,[[t,r],[t+.048,r]],e===5?pb:mb,12)}for(let e=0;e<7;e++){let t=e*ab/6,r=e===6?0:.47,i=e===6?1.16:1.04;n.turned(r*Math.cos(t),r*Math.sin(t),[[.81,.18],[i-.12,.23],[i,.15]],e%2?`#b4421c`:`#db7427`,7),n.turned(r*Math.cos(t),r*Math.sin(t),[[i,.07],[i+.03,.04]],`#475431`,5)}}else n.turned(0,0,[[-.2,.44],[.06,.51],[.53,.67],[.8,.62],[.96,.37],[1.06,.36]],`#385764`,12),n.turned(0,0,[[.67,.665],[.74,.65]],`#dfcba0`,12),n.turned(0,0,[[1.04,.41],[1.117,.41]],`#273c47`,12),n.turned(0,0,[[1.117,.321],[1.12,.318]],`#171d22`,12);return n.finish().rotateY(e.yaw).scale(e.scale,e.scale,e.scale).translate(r,i,a)}var e8=e=>e.kind===`lantern`||e.kind===`stoneLantern`||e.kind===`banner`||e.kind===`fence`||e.tag===`laundry`||e.tag===`village-lamp`||e.kind===`house`&&e.tag===`bandit-tent`;function t8(e,t,n){if(!e8(e))return!1;let{min:r,max:i}=n;return!t.some(({box:{min:t,max:n}})=>r.x<=n.x&&i.x>=t.x&&r.z<=n.z&&i.z>=t.z&&n.y>Math.max(r.y,e.pos.y+.12)&&t.y<i.y)}function n8({paths:e,solids:t},n=`stream-bridge`){let r=e?.find(e=>e.id===n&&e.surface===`boards`&&e.leg===3);if(!r||r.points.length!==2)return;let[i,a]=r.points,o=s(i,a);if(!o)return;let c=(a.x-i.x)/o,l=(a.z-i.z)/o,u=n===`fork-footbridge`,d=new Set,f,p=!1;for(let e of t){let t=e.tag===`bridge-rail`||u&&e.tag===`fork-rail`;if(e.leg!==3||!t&&(u?e.tag!==`bridge`:e.tag!==`bridge-slice`&&e.tag!==`bridge-sill`))continue;let{min:n,max:s}=e.box,m=(n.x+s.x-i.x-a.x)/2,h=(n.z+s.z-i.z-a.z)/2,g=Math.abs(m*c+h*l),_=Math.abs(m*l-h*c);g>o/2+(e.tag===`bridge-sill`?1.1:.2)||_>r.width/2+.4||e.tag===`bridge`&&(g>.01||_>.01||Math.abs(s.y-i.y)>.01)||(e.tag===`bridge-sill`?p=!0:t||(f??=e),d.add(e))}if(f)return{deck:r,slice:f,sill:p,solids:t.filter(e=>!d.has(e))}}function r8(e,t){return{cap:Math.min(e*.45,t===`fort-wall`?.45:.07),halfTrim:.05,end:{cap:.04,trim:.08},broad:{cap:.06,trim:.09}}}var Z=`#23232b`,Q=`#4e3832`,i8=`#414e5e`,a8=`#f4eadd`,o8=`#dfc9aa`,s8=`#83604a`,c8=`#ffac52`,l8=`#516276`,u8=`#823e28`,d8=`#718390`,$=`#7b8b46`,f8=`#6c7f8b`,p8=`#596474`,m8=`#74776e`,h8=`#978977`,g8=`#c5cbd0`,_8=`#c3c8c8`,ex=`#c2c8c9`,tx=`#c6cad4`,nx=e=>e.group===9101&&e.tag===`runnable`&&e.material===`rock`,rx=[`#c1bbad`,`#a69e97`,`#d4d0c7`],ix=new Map([[tx,35],[ex,34],[_8,33],[g8,32],[h8,14],[m8,13],[p8,12],[f8,11],[$,10],[d8,9],[a8,1],[o8,2],[Q,3],[s8,3],[u8,3],[i8,4],[l8,4],[c8,5],[`#e29f42`,5],[`#90cafa`,5],[`#93cbed`,5]]);for(let e of[...rx,...u3])ix.set(e,8);var ax=`#ff2817`,ox=`#ffcc82`,sx=`#eaa061`,cx=`#ffd898`,lx=`#97603c`;for(let e of[ax,ox,sx,cx,lx])ix.set(e,5);var ux=`#89939b`;ix.set(ux,36),ix.set(t4,37),ix.set(n4,38),ix.set(r4,39),ix.set(i4,39),ix.set(a4,5);var dx=new Map;function fx(e){let t=dx.get(e);if(!t){let n=new z(e);dx.set(e,t=[Math.round(n.r*255),Math.round(n.g*255),Math.round(n.b*255)])}return t}var px=new m,mx=new m,hx=new L,gx=new L;function _x(e){let t=[],n=[],r=new Map,i=e.attributes.position;for(let a=0;a<(e.index?.count??i.count);a++){let o=e.index?.getX(a)??a,s=i.getX(o),c=i.getY(o),l=i.getZ(o),u=`${s},${c},${l}`;r.has(u)||(r.set(u,t.length/3),t.push(s,c,l)),n.push(r.get(u))}let a=new W;return a.setAttribute(`position`,new I(t,3)),a.setIndex(n),a}var e5=_x(new pe(.78,1,1,8)),t5=_x(new ft),n5=cy(t5.clone()),r5=_x(new mn(.5,0)),i5=_x(new E),a5=_x(new tr(.5,10,8)),o5=e=>e.material===`rock`&&e.shape===`cylinder`&&e.group!==2003&&(e.tag===`rock`||e.tag===`outcrop`);function s5(e){let t=new Map,n=e.filter(e=>e.tag===`temple-wall`||e.tag===`shrine-wall`);for(let i of e)if(i.tag===`gatehouse`&&i.material===`stone`){let{min:e,max:a}=i.box;n.some(({group:t,tag:n,box:{min:r,max:o}})=>t===i.group&&n===`temple-wall`&&r.y===e.y&&(r.x===a.x||o.x===e.x)&&r.z<a.z&&o.z>e.z)&&t.set(i,{...i,box:{min:{...e,y:e.y-.018},max:a}});for(let e of n)if(e.group===i.group&&r(e.box,i.box)){let{min:n,max:r}=t.get(e)?.box??e.box;n.x===i.box.min.x&&r.x>i.box.max.x?t.set(e,{...e,box:{min:{...n,x:i.box.max.x-.18},max:r}}):r.x===i.box.max.x&&n.x<i.box.min.x&&t.set(e,{...e,box:{min:n,max:{...r,x:i.box.min.x+.18}}})}}for(let i of e)if(i.tag===`wall-post`&&i.material===`stone`){let{min:e,max:a}=i.box,o=n.filter(e=>r(i.box,e.box)),s=e.y;for(;o.some(e=>Math.abs(e.box.min.y-s)<.006);)s-=.018;s<e.y&&t.set(i,{...i,box:{min:{...e,y:s},max:a}})}let i=e.filter(nx);for(let e of i){let{min:n,max:r}=e.box,a=r.x-n.x>r.z-n.z?`x`:`z`,o=a===`x`?`z`:`x`;for(let s of i){let i=s.box,c=r[a]-i.min[a];if(c<=0||c>.051||n[o]!==i.min[o]||r[o]!==i.max[o])continue;let l=r.y>i.max.y?s:e,u=t.get(l)?.box??l.box,d=l===s?`min`:`max`;t.set(l,{...l,box:{...u,[d]:{...u[d],[a]:l===s?r[a]:i.min[a]}}})}}let a=[];for(let n of e)if(n.tag===`cliff`&&n.shape===`cylinder`||o5(n)){let{min:e,max:r}=n.box,i=Math.min(r.x-e.x,r.z-e.z),o=a.filter(({box:{min:t,max:n}})=>Math.hypot(e.x+r.x-t.x-n.x,e.z+r.z-t.z-n.z)<i+Math.min(n.x-t.x,n.z-t.z)+.012),s=0;for(;o.some(({box:{min:t,max:n}})=>Math.abs(r.y-s-n.y)<.001||Math.abs(e.y-s-t.y)<.001);)s+=.006;let c=s?{...n,box:{min:{...e,y:e.y-s},max:{...r,y:r.y-s}}}:n;s&&t.set(n,c),a.push(c)}return t}function c5(e){let t=new Set(e.filter(o5)),n=[];for(let e of t){let r=[e];t.delete(e);for(let{box:e}of r)for(let n of t){let i=n.box;if(e.max.x<i.min.x||i.max.x<e.min.x||e.max.z<i.min.z||i.max.z<e.min.z||e.max.y<i.min.y||i.max.y<e.min.y)continue;let a=e.min.x+e.max.x-i.min.x-i.max.x,o=e.min.z+e.max.z-i.min.z-i.max.z,s=Math.min(e.max.x-e.min.x,e.max.z-e.min.z)+Math.min(i.max.x-i.min.x,i.max.z-i.min.z);a*a+o*o<=s*s&&(r.push(n),t.delete(n))}n.push(r)}return n}function l5(e,t,n,r,i,a){let{data:o}=e,s=1/0,c=-1/0,l=1/0,u=-1/0;for(let n=t;n<e.length;n+=3){let e=Math.fround(o[n]),t=Math.fround(o[n+2]);s=Math.min(s,e),c=Math.max(c,e),l=Math.min(l,t),u=Math.max(u,t)}let{originX:d,originZ:f,cellSize:p}=n.data,m=n.normal(r,i),h=(e,t)=>((r-e)*m.x+(i-t)*m.z)/m.y,g=1/0;for(let e=Math.floor((l-f)/p);e<=Math.ceil((u-f)/p);e++){let t=G.clamp(f+e*p,l,u);for(let e=Math.floor((s-d)/p);e<=Math.ceil((c-d)/p);e++){let r=G.clamp(d+e*p,s,c);g=Math.min(g,n.height(r,t)-h(r,t))}}for(let n=t;n<e.length;n+=3){let e=g+h(Math.fround(o[n]),Math.fround(o[n+2]))+a;o[n+1]=Math.min(o[n+1],e-1e-4)}}var u5=class extends f3{plasterRun=!1;sunkenCourt=!1;gateOpenings=[];wallWalkDoor;colors=new fv(Uint8Array);forestBanks=new Set;dressForest(e,t){let n=t?.filter(e=>e.leg===2&&e.id.startsWith(`forest-road`));if(!n?.length)return;let r=new h1(n);for(let t of e)if(o5(t)&&t.leg===void 0){let{min:e,max:n}=t.box;r.overlaps((e.x+n.x)/2,(e.z+n.z)/2,12)&&this.forestBanks.add(t.id)}}get vertexCount(){return this.points.length/3}props=[];markProp(e,t,n=[]){let r=this.points.length;if(e(),this.points.length===r||t&&!e8(t))return;let i=new gn,a=new L;for(let e=r;e<this.points.length;e+=3)i.expandByPoint(a.fromArray(this.points.data,e));(!t||t8(t,n,i))&&this.props.push(new ig(i,r/3,this.points.length/3,t?.kind===`stoneLantern`))}scale=1;add(e,t,n,r,i,a,o,s,c=0){let l=e.attributes.position,u=this.points.length/3,d=px.makeRotationY(this.yaw).scale(hx.setScalar(this.scale));d.setPosition(this.origin),d.multiply(mx.makeRotationZ(c).scale(hx.set(a,o,s)).setPosition(n,r,i));let f=gx,[p,m,h]=fx(t),g=this.plasterRun&&t===`#6e7478`,_=this.plasterRun&&t===i8,v=g||_?1:ix.get(t)??0,{patina:y,rim:b}=e.attributes;for(let e=0;e<l.count;e++)f.fromBufferAttribute(l,e).applyMatrix4(d),this.points.push3(f.x,f.y,f.z),g||_?this.colors.push4(g?0:64,Math.round((l.getY(e)+.5)*255),0,b?v+16*b.getX(e):v):this.plasterRun&&t===a8?this.colors.push4(198,m,h,v):y?this.colors.push4(Math.round(G.clamp(y.getX(e),0,1)*255),Math.round(G.clamp(y.getY(e),0,1)*255),Math.round(G.clamp(y.getZ(e),0,1)*255),b?v+16*b.getX(e):v):this.colors.push4(p,m,h,b?v+16*b.getX(e):v);let x=e.index;if(x)for(let e=0;e<x.count;e++)this.indices.push(u+x.getX(e));else for(let e=0;e<l.count;e++)this.indices.push(u+e)}capBox(e,t,n,r,i,a,o){this.add(this.winter?n5:t5,e,t,n,r,i,a,o)}box(e,t,n,r,i,a,o,s=0){this.add(t5,e,t,n,r,i,a,o,s)}landing(e,t,n,r,i=!0){let a=this.indices.length;this.box(Z,0,e+.23*n,0,t,.46*n,r),i&&this.recordRoof(a),this.box(`#293746`,0,e+.6*n,0,t*.98,.28*n,r*.98);let o=Math.max(1,Math.ceil(t/.38)),s=t/o;for(let i=0;i<o;i++){let a=(i+.5)*s-t/2;this.box(i%2?l8:i8,a,e+.87*n,0,s,.26*n,r),i%2==0&&this.box(Q,a,e+.29*n,0,s*.47,.31*n,r+.083)}}eaves(e,t,n,r){let i=this.indices.length;this.box(Z,0,e,0,t,.14,r),this.recordRoof(i);for(let i=0;i<5;i++){let a=1-.124*Math.sqrt(i*3),o=i===0?.032:0;this.box(i===0?`#263445`:i8,0,e+(i+.5)*n/5,0,t*a-o,n/5,r*a-o)}this.capBox(Z,0,e+n,0,t*.64,.14,r*.32);for(let n of[-1,1]){let i=this.indices.length;this.box(Z,n*t*.45,e+.11,0,t*.18,.14,r+.075,n*.23),this.recordRoof(i);for(let i=-.45*t;i<t*.46;i+=.34)this.box(`#566170`,i,e+.1,n*r*.46,.08,.11,.12*r)}}templeCourt=!1;garden;temple;gardenFloor=0;stairRise=new Map;treads=new Map;summerWalls=[];dressTempleCourt(e,t,n=0){let{GARDEN_PLAN:r}=this.garden=t;this.gardenFloor=r.floor+n,this.temple=new t.TempleKit(this,this.gardenFloor),this.temple.fitGarden(e),this.summerWalls=e.filter(e=>e.tag?.startsWith(`summer-tower`)||e.tag===`garden-ledge`);let i=e.find(e=>e.tag===`temple-gatehouse`);if(this.templeCourt=!!i,this.stairRise.clear(),this.treads.clear(),!i)return;let a=e.filter(e=>e.tag===`court-stair`||e.tag===`summer-ruin-rubble`||e.tag===`pagoda-stair`||e.tag===`walk-stair`&&e.box.min.z>=r.bounds.z0&&e.box.min.x>=r.bounds.x0&&e.box.max.z<=r.bounds.z0+8);a.sort((e,t)=>e.box.max.y-t.box.max.y);for(let e of a){let{min:t,max:n}=e.box,r=a.find(r=>r.tag===e.tag&&r.box.max.y>n.y&&r.box.min.y===t.y&&r.box.min.x>=t.x&&r.box.max.x<=n.x&&r.box.min.z>=t.z&&r.box.max.z<=n.z);if(!r)continue;let{min:i,max:o}=r.box,s={...t},c={...n};for(let e of[`x`,`z`])i[e]>t[e]&&(c[e]=i[e]),o[e]<n[e]&&(s[e]=o[e]);this.treads.set(e,{min:s,max:c})}let o=e.filter(e=>e.tag===`court-stair`&&e.material===`stone`&&e.box.min.z>=i.box.max.z-.001).sort((e,t)=>e.box.max.y-t.box.max.y);for(let[e,t]of o.entries()){let n=o[e-1],r=n?t.box.max.y-n.box.max.y:(o[1]?.box.max.y??t.box.max.y+.3)-t.box.max.y;r>0&&this.stairRise.set(t.id,r)}}stairLight(e,t,n,r){let i=Math.min(r*.23,.065);this.capBox(`#867871`,0,t/2,0,e,t,n);let a=this.colors.length;this.yaw=Math.PI,this.add(i5,cx,0,t-r*.5,n/2+.03,e-.08,r-i,1),this.yaw=0;let[o,s,c]=fx(lx),l=i5.attributes.position;for(let e=0;e<l.count;e++)l.getY(e)<0&&(this.colors.data[a+e*4]=o,this.colors.data[a+e*4+1]=s,this.colors.data[a+e*4+2]=c)}festivalLantern(e,t){this.box(Z,e,-.18,t,.046,.36,.046),this.add(a5,ax,e,-.77,t,.76,1.02,.76);for(let n of[-1,1])this.box(Z,e,-.77+n*.47,t,.34,.09,.34),this.box(c8,e,-.77+n*.39,t,.4,.05,.4);this.box(`#bb2712`,e,-1.44,t,.07,.32,.07),this.add(r5,c8,e,-1.33,t,.14,.16,.14)}gardenPagoda(e,t,n,r){if(r){let r=this.indices.length,i=Math.ceil(e/.56),a=e/i;for(let r=0;r<i;r++)this.capBox(r%2?i8:l8,(r+.5)*a-e/2,t-.065,0,a,.13,n);for(let t=0;t<i;t++){let r=t*a-e/2;this.box(Z,r+.38*a,.045,0,.76*a,.09,n),this.box(Q,r+.88*a,.045,0,.24*a,.09,n)}if(this.recordRoof(r),this.templeCourt&&t<1)for(let t of[-1,1])for(let r of[-1,1])this.festivalLantern(t*(e/2-.65),r*(n/2-.65))}for(let i=0;i<4;i++){this.yaw=i*Math.PI/2;let a=i%2?n:e,o=(i%2?e:n)/2,s=(e,t,n,r,i)=>this.add(i5,e,(t+n)/2,(r+i)/2,o,n-t,i-r,1);if(r&&t>1){for(let e=0;e<6;e++){let n=(t-.22)/6,r=.09+e*n;s(Z,-a/2,a/2,r,r+.8*n),s(`#bb8345`,-a/2,a/2,r+.8*n,r+n)}continue}if(r){let e=Math.ceil(a/.46),n=a/e;for(let r=0;r<e;r++){let i=r*n-a/2,o=Math.abs(2*(r+.5)/e-1)**5,c=.09+(t-.22)*(.26+.51*o);s(Z,i,i+n,.09,c),s(r%2?`#566170`:i8,i,i+n,c,t-.13)}continue}let c=Math.round((11.84-e)/1.488);if(!this.templeCourt&&c>0&&c<5){this.weatheredScreens(a,t,o,c,i);continue}let l=a<11.2?4:6,u=a/l,d=t-2.73,f=t-1.08;s(Q,-a/2,a/2,0,.18),s(Z,-a/2,a/2,t-.28,t);for(let e=0;e<l;e++){let n=u*e-a/2,r=n+u,o=n+.11,p=r-.11,m=i%2&&Math.abs(e+.5-l/2)<1;s(Q,n,o,.18,t-.28),s(Q,p,r,.18,t-.28),s(m?s8:a8,o,p,.18,d),s(Q,o,p,d,d+.16);let h=(p-o)/4;for(let t=0;t<4;t++){let n=o+h*t;if(this.templeCourt){let t=(e+c)%3?ox:sx,r=(d+.16+f)/2;s(t,n,n+h-.042,d+.16,r-.024),s(s8,n,n+h-.042,r-.024,r+.024),s(t,n,n+h-.042,r+.024,f)}else s(m&&t<3?`#263442`:e%3?o8:a8,n,n+h-.042,d+.16,f);s(Z,n+h-.042,n+h,d+.16,f)}s(Q,o,p,f,f+.16),s(a8,o,p,f+.16,t-.28)}}this.yaw=0}weatheredScreens(e,t,n,r,i){let a=new o(r*937+i*79+27),s=(e,t,r,i,a,o=i,s=a)=>{let c=this.points.length;if(this.add(i5,e,(t+r)/2,(i+a)/2,n,r-t,a-i,1),o===i&&s===a)return;let l=i5.attributes.position;for(let e=0;e<l.count;e++)l.getX(e)>0&&(this.points.data[c+3*e+1]=this.origin.y+(l.getY(e)>0?s:o))},c=e/4,l=`#171a20`,u=`#3f3532`,d=a.int(0,3),f=t-2.73,p=t-1.08;s(`#452023`,-e/2,e/2,0,.18),s(Z,-e/2,e/2,t-.28,t);for(let n=0;n<4;n++){let i=c*n-e/2,o=i+c,m=i+.14,h=o-.14,g=n===d,_=a.pick([`#a0432a`,`#813321`,`#88381f`,`#893824`]);s(_,i,m,.18,t-.28),s(g?u:_,h,o,.18,t-.28);let v=(h-m)/4,y=a.pick([`#e8d9c6`,`#c7b9a4`,`#d5c4aa`,`#e4dbc6`]);s(`#56332d`,m,h,f,f+.16),s(`#4a2e29`,m,h,p,p+.16);for(let e=0;e<4;e++){let n=m+v*e,i=n+v-.06,o=f+.16,c=g||a.chance(.13+r*.085),d=()=>c?a.range(.36,f-.06):a.range(.2,.32),h=d(),_=d();s(u,n,n+v,.18,h,.18,_),s(y,n,n+v,h,f,_,f);let b=()=>g?a.range(p-.22,p-.03):a.range(o+.05,p-.16),x=c?b():o,S=c?b():o;if(c&&s(l,n,i,o,x,o,S),!g)for(let e=1;e<3;e++){let t=o+(p-o)*e/3;Math.max(x,S)>=t||(s(`#f5e6c8`,n,i,x,t,S,t),s(`#826047`,n,i,t,t+.035),x=S=t+.035)}s(g?u:`#f5e6c8`,n,i,x,p,S,p),s(g&&e===1?l:Z,i,n+v,o,p),s(g||a.chance(r*.04)?u:y,n,n+v,p+.16,t-.28)}}}dwelling(e,t,n,r,i=.18){this.box(a8,0,e+n/2,0,t,n,r);let a=this.yaw;for(let o=0;o<4;o++){this.yaw=a+o*Math.PI/2;let s=o%2?r:t,c=(o%2?t:r)/2,l=s<7?4:6,u=s/l,d=e+n,f=Math.min(n,3.55);for(let e of[.07,.24,.64])this.box(Q,0,d-e*f,c,s-.08,.123,.134);for(let t=0;t<=l;t++){let r=u*(t-l/2);if(this.box(Q,r,e+n/2,c,.143,n-.026,.148),t===l)break;let i=o%2&&n<5&&Math.abs(t+.5-l/2)<1;if(!i&&t%3==0)continue;let a=r+u/2;this.box(Z,a,d-.437*f,c,u*.92,.393*f,.056),this.box(o8,a,d-.437*f,c+.03,u*.82,.336*f,.024),i&&(this.box(s8,a,d-.82*f,c,u*.92,.36*f-.024,.07),this.box(`#263442`,a,d-.305*f,c+.068,u*.95,.21*f,.025),this.add(r5,a8,a,d-.306*f,c+.083,.28,.28,.026))}if(n>5)for(let t of[.18,.45,.49])this.box(Z,0,e+n*t,c,s-.08,.19,i)}this.yaw=a}stem(e,t,n,r,i,a,o){let s=a?16:12,c=this.points.length/3,l=a?[0,.1,.14,.19,.25,.31,.36,.41,.45,.48,.51,.75,1].map(e=>i*e):[0,Math.min(1.16,.48*i),i];for(let i=0;i<l.length;i++){let u=Math.min(n*.65,r*.65,[.009,.037,.0399][i]);for(let d=0;d<s;d++){let f=d*2*Math.PI/s,p=Math.cos(f),m=Math.sin(f),h=p*n,g=m*r;if(!a&&d%3&&(h=Math.sign(p)*(n-(Math.abs(p)<.7?u:0)),g=Math.sign(m)*(r-(Math.abs(m)<.7?u:0))),this.points.push3(this.origin.x+e+h,this.origin.y+l[i],this.origin.z+t+g),this.colors.push4(Math.round(127.5*(p+1)),Math.round(127.5*(m+1)),o,a?7:6),!i)continue;let _=c+i*s,v=_+d,y=_+(d+1)%s;this.indices.push6(v-s,v,y-s,y-s,v,y),i===l.length-1&&d>0&&d<s-1&&this.indices.push6(_,y,v,c,c+d,c+d+1)}}}footing(e,t,n){let{x:r,z:i}=this.origin;if(n){let{originX:a,originZ:o,cellSize:s}=n.data,c=(t,n)=>{let r=[t-e,t+e];for(let i=Math.ceil((t-e-n)/s);n+i*s<t+e;i++)r.push(n+i*s);return r},l=c(i,o);for(let e of c(r,a))for(let r of l)t=Math.min(t,n.height(e,r)-.075)}return t}lanternFoot(e,t){let n=this.origin.y,r=this.footing(.49*this.scale,n-.21*this.scale,t);this.toro(e,(r-n)/this.scale)}streamBridge(e,r,i,a=!1){let[o,c]=e.points,l=s(o,c),u=e.width,{min:d,max:f}=r.box,p=f.y-d.y,m=this.points.length;this.origin.set((o.x+c.x)/2,(o.y+c.y)/2-p,(o.z+c.z)/2),this.scale=1,this.yaw=t(n(c,o)),l6(u,l,(e,t,n,r,i,a,o,s)=>this.add(e,t,n,p+r,i,a,o,s),a);let h=(c.y-o.y)/l,g=Math.sin(this.yaw),_=Math.cos(this.yaw);for(let e=m;e<this.points.length;e+=3){let t=(this.points.data[e]-this.origin.x)*g+(this.points.data[e+2]-this.origin.z)*_;this.points.data[e+1]+=t*h-(a?.17*Math.max(0,Math.abs(t)-l/2):0)}if(i)for(let e of[-1,1])for(let t of[-1,1]){let n=e<0?o:c,r=t*u/2,a=i.height(n.x+r*_,n.z-r*g);if(a-n.y<=.055)continue;let s=a-this.origin.y+.02,d=e*l/2;this.box(_8,r+t*.206,s-.092,d,.408,.184,.96),this.box(p8,r+t*.19,s-.45,d,.374,.56,.91)}this.yaw=0}gorgeStone(e,t){let{min:n,max:r}=e.box;this.origin.set((n.x+r.x)/2,n.y,(n.z+r.z)/2),this.scale=1,this.yaw=0;let i=gy(e,t);this.add(i,p8,0,0,0,1,1,1),i.dispose()}loose=new u_;hunterStand(e,t,n){let r=e/2,i=r-.151,a=[Q,s8,`#685047`,`#765a47`,`#594039`,`#69584e`];this.box(Z,0,(t-.13)/2,0,e-.23,t-.13,e-.23);let o=.013,s=-r;for(let i=0;i<9;i++){let c=i===8?r:e*((i+1)/9-.5)+n.range(-.048,.048),l=i?s+o:s;i&&this.box(Z,0,t-.065,s+o/2,e,.13,o),this.box(n.pick(a),0,t-.065,(l+c)/2,e,.13,c-l),s=c}let c=t-.91,l=e-.49;for(let o=0;o<4;o++){this.yaw=o*Math.PI/2,this.add(e5,Q,i,(t-.13)/2,i,.148,t-.13,.148);for(let e of[t-.365,.73]){for(let t=-1;t<=1;t++)this.add(e5,t?`#987652`:`#bc9766`,i,e+t*.042,i,.149,.039,.149,t*.046);this.box(`#73543e`,i,e-.078,r-.02,.047,.216,.037,.14)}this.box(Q,0,t-.215,r-.116,e-.38,.167,.15);let s=t-.29,u=Math.round(s/.235),d=0;for(let t=1;t<=u;t++){let i=t===u?s:s*t/u+n.range(-.043,.043),o=r-n.range(.084,.105);this.box(n.pick(a),0,(i+d)/2,o,e-.39,i-d-.013,.084),this.box(`#382e2c`,n.range(-.4,.4),i-.04,o+.045,n.range(.22,.9),.012,.006,n.range(-.024,.024)),d=i}this.box(Q,0,.49+c/2,r-.037,Math.hypot(l,c),.127,.071,Math.atan2(c,l));for(let e=0;e<18;e++)this.add(r5,e%3?`#55613a`:`#828249`,n.range(-.82,.82),n.range(.38,.605),r-.053,n.range(.09,.31),n.range(.06,.23),.096,n.range(-.38,.38))}this.yaw=0}solid(e,t){let n=this.points.length/3;this.drawSolid(e,t);let r=this.templeCourt&&e.material===`roof`&&e.tag===`court-roof`&&this.garden.GARDEN_PLAN.berserkerGate;if(r&&e.box.min.x>=r.x&&e.box.max.x<=r.back)for(let e=4*n+3;e<this.colors.length;e+=4)this.colors.data[e]=21;l_(e.tag)&&this.loose.add(n,this.points.length/3)}drawSolid(e,t){if(e.group===2610&&e.tag?.startsWith(`winter-find-`))return this.litter(t2(e),!0);if(t&&(e.tag===`waystation-cart`||e.tag===`waystation-firewood`))return this.litter(gb(e,t),!0);if(this.garden&&(e.tag?.startsWith(`summer-tower`)||e.tag===`garden-ledge`)){let t=this.garden.summerTower(e,this.summerWalls,this.gardenFloor);if(t){e.tag===`summer-tower-tree`?this.markProp(()=>this.litter(t,!0)):this.litter(t,!0);return}}let{min:n,max:r}=this.treads.get(e)??e.box,i=new o(e.id),a=e.tag===`wall-post`&&e.group!==101,s=a?.03:e.tag===`wall-post`?.022:0,c=e.tag===`wall-post`?.018:0,l=e.material===`stone`?0:c,u=r.x-n.x+2*s,d=r.z-n.z+2*s,f=r.y-n.y+c+l;if(this.origin.set((n.x+r.x)/2,n.y-l,(n.z+r.z)/2),this.scale=1,this.yaw=0,e.tag===`lookout-deck`&&e.material===`wood`&&e.leg===2&&Math.abs(u-2.2)<.001&&Math.abs(d-u)<.001){let e=(e,t)=>Math.hypot(this.origin.x-e,this.origin.z-t)<.01;if(e(11.4,40.6)||e(-15.5,96)||e(-16,103.6))return this.hunterStand(u,f,i)}if(e.tag===`log-pile`){let e=Math.max(u,d),t=Math.min(u,d);this.yaw=u<d?Math.PI/2:0;let n=o4(e,f,t,i);this.add(n,Z,0,0,0,1,1,1),n.dispose(),this.box(Z,0,(f-.15)/2,0,e-.09,f-.15,t*.54);for(let n of[-1,1])for(let r of[-1,1]){let a=r*e*.327,o=n*(t/2-.064),s=f-i.range(.35,.59);this.box(Q,a,s/2,o,.155,s,.128),this.box(`#bd9768`,a,s,o,.151,.018,.126);for(let e of[.14,.19,.24])this.box(`#96734a`,a,s-e,o-n*.011,.18,.038,.15)}this.yaw=0;return}if(e.tag===`pagoda`)return this.gardenPagoda(u,f,d,e.material===`roof`);let p=e.tag===`court-stair`&&this.stairRise.get(e.id);if(p)return this.stairLight(u,f,d,p);if(this.templeCourt&&(e.tag?.startsWith(`summer-ruin`)||e.tag===`garden-ledge`||e.tag===`court-stair`)){let t=this.garden.summerRuin(e,u,f,d,this.gardenFloor);if(t){for(let e of[t.stone,t.growth])e.attributes.color&&e.setAttribute(`patina`,e.attributes.color),this.add(e,c8,0,0,0,1,1,1),e.dispose();return}}if(this.templeCourt&&this.temple.courtPiece(e,u,f,d)||(e.tag===`toro-eave`||e.tag===`toro-cap`)&&e.shape===`cylinder`)return;if(e.tag===`toro`&&e.shape===`cylinder`){this.scale=Math.min(u,d)/.44,this.origin.y=r.y-2*this.scale,this.lanternFoot(e.id,t);return}if(e.tag===`brazier`){this.origin.set(0,0,0);let e=this.points.length,t=Math.min(f,1),a=f/t-1;this.box(`#464149`,0,.068-a/2,0,.8,.136+a,.8);let o=(e,t,n,r=-.4,i=.4)=>this.add(i5,e,(r+i)/2,(t+n)/2,.4,i-r,n-t,1);for(let e=0;e<4;e++)this.yaw=e*Math.PI/2,o(Z,.136,.176),o(`#a86e3f`,.176,.2),o(`#514e55`,.2,.55,-.31,.31),o(`#302c34`,.2,.55,-.4,-.31),o(`#302c34`,.2,.55,.31,.4);let s=this.colors.length;this.box(`#a23919`,0,.802,0,.65,.331,.65);for(let e=0;e<4;e++){this.yaw=e*Math.PI/2,o(`#251e25`,.55,.584),o(`#c28145`,.584,.618),o(Z,.618,.855,-.4,-.296),o(Z,.618,.855,.296,.4);for(let e=0;e<6;e++){let t=e*.108-.296;o(`#a23919`,.618,.855,t,t+.052),e<5&&o(`#34282a`,.618,.855,t+.052,t+.108)}o(`#654031`,.855,.906),o(`#b37d4b`,.906,.93),this.box(Z,0,.965,.362,e%2?.648:.8,.07,.076)}this.yaw=0;for(let e=0;e<25;e++)this.add(r5,i.pick([`#4b2722`,`#ed722f`,`#ffbb48`,`#511a17`]),(e%5-2)*.127,.968,(Math.floor(e/5)-2)*.127,.157,i.range(.045,.058),.15,i.range(-.1,.1));for(let e=s+3;e<this.colors.length;e+=4)this.colors.data[e]=21;for(let i=e;i<this.points.length;i+=3)this.points.data[i]=(n.x+r.x)/2+this.points.data[i]*u/.8,this.points.data[i+1]=r.y+(this.points.data[i+1]-1)*t,this.points.data[i+2]=(n.z+r.z)/2+this.points.data[i+2]*d/.8;return}this.plasterRun=e.tag===`temple-wall`;let m=this.points.length,h=this.templeCourt&&this.plasterRun&&n.z>=906&&n.z<=912&&n.x===-22&&d>u,g=this.tollSolid(e,u,f,d,i)||this.landmark(e,u,f,h?d-.024:d);if(this.plasterRun)for(let{min:e,max:t}of this.gateOpenings){let i=t.x-e.x>=t.z-e.z?`x`:`z`,a=i===`x`?`z`:`x`;if(n.y>=t.y||r.y<=e.y||n[a]>=t[a]||r[a]<=e[a])continue;let o=Math.abs(r[i]-e[i])<.001;if(!(!o&&Math.abs(n[i]-t[i])>=.001))for(let n=m+(i===`x`?0:2);n<this.points.length;n+=3)this.points.data[n]=o?Math.min(this.points.data[n],e[i]):Math.max(this.points.data[n],t[i])}if(this.plasterRun=!1,g)return;if(e.group===103&&e.material===`stone`){if(e.tag===`ronin-terrace`||e.tag===`ronin-stair`||e.tag===`plinth`&&this.sunkenCourt){for(let t of _2(e,u,f,d))this.add(t,`#626962`,0,0,0,1,1,1),t.dispose();return}if(e.tag===`ronin-rock`){let e=e4(u,f,d);this.add(e,ux,0,0,0,1,1,1),e.dispose();return}}let _=e.leg===2&&u<=1.25&&d<=1.25&&f>.38&&f<1.7;if(e.tag===`stepping-stone`&&e.shape===`cylinder`&&(e.group===1320||_)){let t=t0(Math.min(u,d)/2,f,e.id);this.add(t,p8,0,0,0,1,1,1),t.dispose();return}let v=e.leg===4&&e.tag===`bridge-span`&&e.group===9640;if((v||e.leg===2&&e.tag===`bridge`)&&e.material===`wood`){let e=v||u>d;e&&(this.yaw=Math.PI/2);let t=e?u:d,n=e?d:u,r=Math.ceil(t/.35),a=t/r,o=f-.012;this.box(Z,0,o/2,0,n-.026,o,t-.018);for(let e=0;e<r;e++){let r=a*(e+.5)-t/2;this.box(i.pick(u3),0,f-.041,r,n,.082,a-.015);for(let e of[-1,1]){let t=e*(n*.5-.153+i.range(-.016,.016));this.add(e5,Z,t,f-.005,r,.032,.023,.032)}}for(let e of[-1,1])this.box(Q,e*(n*.5-.071),f*.38,0,.145,f*.71,t-.062);this.yaw=0}else if(e.tag===`ford-paving`)this.box(`#7a837b`,0,f/2,0,u,f,d);else if(e.tag===`trunk`&&f>Math.max(u,d)){if(e.material===`bamboo`){let e=Math.min(u,d)/2;this.stem(0,0,e,e,f,!0,i.int(0,255))}else this.stem(0,0,u/2,d/2,f,!1,i.int(0,255))}else{if(e.material===`roof`)this.landing(0,u,f,d,e.tag!==`village-roof`);else if(e.tag===`shrine-wall`)this.dwelling(0,u,f,d,.12);else if(e.tag===`house`||e.material===`plaster`&&(e.tag===`woodshed`||e.tag===`tower`))this.dwelling(0,u,f,d);else if(e.material===`plaster`)this.box(a8,0,f/2,0,u,f,d);else if(e.material===`rock`&&e.shape!==`cylinder`&&(e.tag===`runnable`||e.tag===`grab`)){if(nx(e)){let t=r0(u,f,d,e.id);this.add(t,h8,0,0,0,1,1,1),t.dispose()}else this.box(f8,0,f*.5,0,u,f,d)}else if(e.material===`rock`){if(e.tag===`rock-face-cap`||e.tag===`gorge-cap`||e.tag===`ledge-cap`&&e.slideTop){let t=dy(u,f,d,e.id);this.add(t,m8,0,0,0,1,1,1),t.dispose();return}if(o5(e)){let i=Math.min(u,d)*.5;this.origin.y=this.footing(i,n.y,t);let a=this.winter&&e.leg===4&&e.climbable,o=this.forestBanks.has(e.id)||a,s=r.y-this.origin.y,c=o?g1(i,s,e.id):_1(i,s,e.id,Math.max(Math.abs(this.origin.x),Math.abs(this.origin.z))+i,e.leg===2);this.add(c,a?tx:o?ex:e.leg===2?_8:g8,0,0,0,1,1,1),c.dispose(),o&&!a&&i>1.3&&r.y-n.y>2.4&&this.forestShoulder(e,i);return}let i=e.shape===`cylinder`?e0(Math.min(u,d)*.5,f,e.id):i0(u,f,d,e.id,`landing`);this.add(i,e.shape===`cylinder`?p8:d8,0,0,0,1,1,1),i.dispose()}else if(e.material===`earth`){let t=new ft(u,f,d,Math.min(28,Math.ceil(u*.65)+2),Math.min(12,Math.ceil(f*.65)+1),Math.min(28,Math.ceil(d*.65)+2)),n=t.attributes.position;for(let t=0;t<n.count;t++){let r=n.getX(t),i=n.getY(t),a=n.getZ(t),o=Math.min(.14,u*.1,d*.1),s=Math.sin(127.31*r+85.7*i+27.14*a+e.id),c=Math.min(u/2-Math.abs(r),d/2-Math.abs(a)),l=Math.max(0,o+Math.min(Math.abs(r)-u/2,Math.abs(a)-d/2)),p=(s*o*.58-l*.66)*(1-.6*(i/f+.5)),m=Math.min(.03,f*.2),h=Math.abs(c)<.01&&i<f*.49?s*o*.28:0;n.setXYZ(t,r+Math.sign(r)*p,Math.min(i+h,f/2-m),a+Math.sign(a)*p)}this.add(t,`#b1aa95`,0,f/2,0,1,1,1),this.box(`#d4d3c6`,0,f-.03,0,u,.06,d)}else if(e.material===`stone`){let{cap:t,halfTrim:o,end:s,broad:c}=r8(f,e.tag);this.box(`#87909b`,0,(f-t)*.5,0,u,f-t,d),u<d&&(this.yaw=Math.PI/2);let l=Math.max(u,d),p=Math.min(u,d);for(let n=.5;n<f-t;n+=.65){this.box(`#505a65`,0,n,0,l+.03,.036,p+.04);for(let t=-l/2+i.range(.35,1.4);t<l/2;t+=i.range(1.2,2.3)){if((e.tag===`lintel`||e.tag===`granary`)&&t+.017>l/2-.01)continue;let r=Math.min(.62,n-.022);this.box(`#535962`,t,n-.01-r/2,0,.034,r,p+.045)}}let h=e.tag===`cliff`&&p<.2;this.capBox(i8,0,f-t/2,0,l+(h?0:a?.13:2*s.cap),t,p+(a?.13:2*c.cap));let g=this.wallWalkDoor,_=1.501,v=this.winter&&e.tag===`walk-stair`&&g&&n.z>=g.max.z&&r.z<=g.max.z+.15+_&&n.x>=g.min.x-_&&r.x<=g.max.x+_;if(this.box(v?`#65717d`:Z,0,f-t,0,l+(a?.14:2*s.trim),2*o,p+(a?.14:2*c.trim)),v)for(let e=m/3*4+3;e<this.colors.length;e+=4)this.colors.data[e]|=64;if(t>.1)for(let e=-l/2;e<l/2;e+=.32)this.box(`#647080`,e,f,0,.1,.085,p+.15)}else{if(e.group===2002&&e.tag===`beam`){this.box(s8,0,f*.41,0,u,f*.82,d),this.box(Q,0,f*.91,0,u+.038,f*.18,d);return}let t=e.tag===`beam`&&Math.min(u,d)<=.2&&Math.max(u,d)>5,n=e.tag===`gate`?Math.min(.41,f*.25):t?.18*f:0,r=f-n;if(this.box(e.material===`bamboo`?`#545756`:s8,0,r/2,0,u,r,d),e.tag===`gate`){this.landing(r,u,n,d),this.box(Z,0,.19,0,u,.38,d+.14);for(let e of[-1,1]){this.box(`#61392b`,e*(u/2-.19),r*.5,0,.38,r,d+.1),this.box(Z,0,r*.51,e*(d/2+.02),u*.41,Math.min(.97,r*.7),.06);for(let t=-1;t<=1;t++)this.add(r5,`#cc9b56`,t*u*.11,r*.51,e*(d/2+.06),.22,.35,.07,t*.38)}}else if(t){u<d&&(this.yaw=Math.PI/2);let e=Math.max(u,d),t=Math.min(u,d),n=Math.ceil(e/2.4);this.box(Z,0,f*.91,0,e,f*.18,t+.088),this.box(Q,0,f*.22,0,e,f*.1,t+.06);for(let r=0;r<=n;r++){let i=(r/n-.5)*(e-.2);this.box(`#862d1d`,i,f*.435,0,.156,f*.87,t+.126),this.box(Z,i,f*.95,0,.2,f*.16,t+.158)}}else if(e.tag===`bridge`){let t=e.group!==2002&&u>d;t&&(this.yaw=Math.PI/2);let n=t?u:d,r=t?d:u,a=Math.ceil(n/.32),o=n/a;for(let e=0;e<a;e++)this.box(i.pick(rx),0,f,(e+.5)*o-n/2,r+i.range(.03,.12),.06,o*.93);for(let e of[-1,1])this.box(Z,e*r/2,f-.08,0,.14,.15,n-.024)}else{let t=Math.min(.024,f*.2);for(let e of[-1,1])for(let n of[-1,1])this.box(Q,e*(u/2-.07),f/2,n*(d/2-.07),.18,f-t,.18),this.box(Q,0,(e+1)*(f-.16)*.5+.08,n*d/2,u-.04,.15,.09);if(e.tag===`crate`)for(let e of[-1,1])this.box(Q,0,f/2,e*d/2,Math.hypot(u,f)*.9,.18,.1,Math.atan2(f,u))}}if(e.climbable&&e.shape!==`cylinder`){this.yaw=0;for(let e of[-1,1])for(let t=.62;t<f-.17;t+=.89){for(let n=-u/2+.36;n<u/2-.16;n+=3.7)this.box(`#e1ded2`,n,t,e*(d/2+.058),.48,.05,.04,e*.22);for(let n=-d/2+.36;n<d/2-.16;n+=3.7)this.box(`#e1ded2`,e*(u/2+.058),t,n,.04,.05,.48)}}}}moss(e,t){let{min:n,max:r}=e.box,i=r.x-n.x,a=r.z-n.z;if(nx(e)||e.group===2003||e.tag===`stepping-stone`||Math.min(i,a)<.84||r.y-n.y<.7||this.winter&&e.leg===4&&e.climbable&&o5(e))return;if(e.shape===`cylinder`)return this.roundMoss(e);let s=e.tag===`outcrop`||e.tag===`rock`;s&&t&&this.bank(e,t);let c=new o(e.id*313+11);this.origin.set((n.x+r.x)*.5,r.y,(n.z+r.z)*.5),this.scale=1;for(let t=0;t<4;t++){this.yaw=t*Math.PI*.5;let o=t%2?a:i,l=(t%2?i:a)*.5,u=c.range(.22,.65)*Math.min(4,o),d=c.range(.14,.36),f=new r1(!1,c),p=(e.tag===`runnable`||e.tag===`grab`)&&o<2*l,m=p?5:s?c.int(1,3):1;for(let e=0;e<m;e++){let t=p?c.range(1.1,2.2):s?c.range(.57,1):1,i=s?e?o*c.range(.14,.85):c.range(.04,.19):o*e/m+.13,a=new L(o*.5-i,0,l-.016);if(s){let t=r.y-n.y>3&&o>2,s=Math.min((r.y-n.y)*.67,c.range(.41,2.2)*(e?.4:1));if(t&&!e){let e=Math.min((r.y-n.y)*.79,c.range(1.2,3.24)),t=a;for(let n=1;n<=15;n++){let r=n/15,i=.21*Math.sin(r*7),o=(1.15-r)*.41,s=a.clone().add(new L(i,-r*e,.19+.1*Math.sin(r*5)));f.stem(t,s,.033,.018);for(let e of[-1,1]){let t=s.clone().add(new L(e*o,c.range(-.27,.04),o*.68));f.ivy(s,t,e*.71,o*.36,$)}t=s}for(let e=0;e<12;e++){let t=a.clone().add(new L(c.range(-.62,.62),c.range(-.19,.45),c.range(.09,.48)));f.blade(a,t,e,.074,$)}}for(let e=0;e<s;e+=.115){let t=.16*(1-e/s)*c.range(.59,1.12),n=a.clone().add(new L(.13*Math.sin(e*8),-e,.068));f.pad(n,t*1.56,t*.72+.025,t*.9,$,7);for(let e of[-1,1]){let r=n.clone().add(new L(e*(t+.06),-.17,t*.9));f.blade(n,r,e*.85,.057,$)}}let u=Math.min(o-i,c.range(.29,1.23));for(let e=0;e<u;e+=c.range(.063,.148)){let t=c.range(.023,.097)*(1-.5*e/u);f.pad(new L(a.x-e,0,l-.032),.154,t,.112,$,6)}}for(let e=0;e<9;e++){let e=c.range(-.88,.88),n=c.range(.18,.52)*t,r=a.clone().add(new L(e*n,c.range(-.16,.37)*t,n*(1-Math.abs(e)*.75)));f.blade(a,r,Math.atan2(r.z-a.z,r.x-a.x),t*c.range(.025,.062),$)}if(p){let e=Math.min((r.y-n.y)*.65,c.range(.4,2.1));for(let t=0;t<e;t+=.17){let n=a.clone().add(new L(.11*Math.sin(4*t),-t,.057)),r=.34*(1-.68*t/e);f.pad(n,r,.23,r,$,6)}}}let h=f.finish();this.add(h,$,0,0,0,1,1,1),h.dispose();for(let e=0;e<u;e+=c.range(.075,.16)){let t=o*.5-.09-e,i=c.range(.18,.45)*(1-.46*e/u),a=d*(1-.8*e/u)*c.range(.38,1.14);if(this.add(r5,$,t,-.015,l-.064,i,a,.25,c.range(-.38,.38)),this.add(r5,$,t,-a*.58,l-.014,i*.72,a*1.88,.21,c.range(-.4,.4)),e<u*.44&&c.chance(.72)){let e=Math.min(r.y-n.y-.14,c.range(.17,.91));this.add(r5,$,t,-e*.48,l+.006,i*.61,e*1.23,.22,c.range(-.2,.2))}}}this.yaw=0}runCrest(e){let{min:t,max:n}=e.box,r=n.x-t.x,i=n.z-t.z,a=Math.min(r,i)*.5,s=Math.max(r,i),c=n.y-t.y,l=new o(e.id+481),u=new r1(!1,l);this.origin.set((t.x+n.x)/2,n.y,(t.z+n.z)/2),this.scale=1,this.yaw=r>i?0:Math.PI/2;for(let e of[-1,1])for(let t=.18;t<s;t+=l.range(1.72,4.1)){let n=s*.5-t,r=e*(a-.08),i=l.range(.48,1.27),o=new L(n,-.024,r);for(let e=0;e<6;e++){let t=o.clone();t.x-=i*e/6;let n=(1-e*.12)*l.range(.22,.46);if(u.pad(t,n,n*.68,n*.94,$,6),e%2==0){let n=t.clone().add(new L(l.range(-.38,.29),l.range(.24,.61),l.range(-.34,.2)));u.blade(t,n,e,.054,$)}}let d=Math.min(.19*c,l.range(.39,1.91));for(let t=1;t<=6;t++){let r=.27*(1-t*.12),i=new L(n+.17*Math.sin(t*1.41),-d*t/6,e*(a+.065));u.ivy(o,i,.41*t,r,$),o.copy(i)}}if(e.leg===3&&c>12){for(let e of[-1,1])for(let t=0;t<5;t++){let n=s*.5*e,r=(t-2)*.39*a,i=c*l.range(.23,.92),o=new L(n-e*.04,-.03,r);for(let a=1;a<=14;a++){let s=new L(n+e*l.range(.044,.09),-i*a/14,r+.085*Math.sin(a*.9+t));u.ivy(o,s,l.range(-.58,.58),.068-.003*a,`#524438`),l.chance(.68)&&u.ivy(o,s,l.range(.86,1.94),.26-.011*a,$),o=s}}for(let e of[-1,1])for(let t=.4;t<s;t+=l.range(5,10)){let n=s*.5-t,r=-l.range(1.4,6.4),i=l.pick([`#a84e1d`,`#9c3621`,`#bd752c`]),o=new L(n,r,e*(a-.09));for(let t=0;t<3;t++){let t=o.clone().add(new L(l.range(-1.9,1.6),l.range(-.48,.98),e*l.range(.33,.94)));u.stem(o,t,.064,.015,`#382a22`,5),u.pad(t,.46,.23,.36,i,7);for(let e=0;e<5;e++){let n=t.clone().add(new L(.44*Math.sin(e*2.4),l.range(-.14,.18),.32*Math.cos(e*2.4)));u.pad(n,l.range(.17,.34),.12,.21,i,5)}}}}let d=u.finish();e.leg===3&&d.setAttribute(`patina`,d.attributes.color),this.add(d,$,0,0,0,1,1,1),d.dispose(),this.yaw=0}forestShoulder(e,t){let n=new o(377*e.id+91),r=new r1(!1,n),i=n.range(-.75,.75),a=(e,t,n)=>new L(Math.sin(e)*t,n,Math.cos(e)*t),s=a(i,.79*t,-.12),c=a(i-.23,t-.13,.68);r.stem(s,c,.115,.069,`#392d27`,5);for(let[e,o,s]of[[-.15,.83,1.1],[.24,.29,1.46],[-.51,.08,.58]]){let l=a(i+e,t+o,s);r.stem(c,l,.063,.022,`#382723`,5);for(let e=0;e<6;e++){let t=l.clone().add(a(e*2.4,.33,n.range(-.1,.15)));r.pad(t,n.range(.31,.59),n.range(.13,.24),.42,n.pick([`#435334`,`#586338`,`#273e2c`]),6)}}for(let o of[i,i+2.41,i+1.09])for(let i=-2;i<=2;i++){let s=o+.25*i/t,c=(1-.21*Math.abs(i))*n.range(.61,1.16),l=a(s,t-.28,-.06),u=c*Math.min(n.range(1.4,3.62),(e.box.max.y-e.box.min.y)*.72);for(let e=0;e<=6;e++){let n=e/6,i=.29*c*(1-.7*n),o=a(s+.46*n+.072*Math.sin(e),t+.09-.15*n,.12*c-u*n);r.ivy(l,o,s,i,`#273626`),r.pad(o,i,.71*i,i,e>3?`#22302a`:`#303f27`,7);for(let e of[-1,1])r.blade(o,o.clone().add(a(s+e,i*1.3,-i)),s,i*.42,`#3c502d`);l=o}}let l=r.finish();l.setAttribute(`patina`,l.attributes.color),this.add(l,$,0,e.box.max.y-this.origin.y,0,1,1,1),l.dispose()}outcropDetail(e,t,n=`all`){let r=new Set,i=1/0;for(let t of e)i=Math.min(i,t.box.max.y-.09);for(let a of[-.9,1.3,3.55]){let o=Math.cos(a),s=Math.sin(a),c=-1/0,l=e[0];for(let t of e){let{min:e,max:n}=t.box,r=(e.x+n.x)*o+(e.z+n.z)*s+Math.min(n.x-e.x,n.z-e.z);r>c&&(c=r,l=t)}r.has(l)||(r.add(l),n!==`bank`&&this.moss(l,t),this.scree(l,t,i,n))}}roundMoss(e){let{min:t,max:n}=e.box,r=new o(e.id*3769),i=Math.min(n.x-t.x,n.z-t.z)*.5,a=(t.x+n.x)*.5,s=(t.z+n.z)*.5,c=new r1(!1,r);this.origin.set(0,0,0),this.yaw=0,this.scale=1;let l=r.range(0,6.28);if(e.leg===2&&o5(e)&&i>.72){let e=(e,t,n)=>new L(a+t*Math.sin(e),n,s+t*Math.cos(e));for(let a of[l,l+2.64])for(let o=-2;o<=2;o++){let s=1-.33*Math.abs(o),l=a+o*.27/i,u=Math.min((n.y-t.y)*.62,r.range(1.14,2.62))*s,d=e(l,i-.21,n.y-.028);c.pad(d,.35*s,.21*s,.35*s,$,7);let f=e(l+r.range(-.2,.2),i-.09,n.y+r.range(.22,.54)*s);c.blade(d,f,l,.069,$);for(let t=0;t<=6;t++){let r=t/6,a=l+.28*Math.sin(t*.64)/i,o=.24*(1-r*.62)*s,f=e(a,i-.015,n.y-.077-u*r);c.ivy(d,f,a,o,$),t<5&&c.pad(f,o,o*1.34,o,$,5),d.copy(f)}}}for(let o of[0,r.range(1.7,3.9)]){let u=Math.min(.18,i*.14)*(o?.64:1);for(let e=-2;e<=2;e++){let t=l+o+e*u*.92/i,d=u*r.range(.57,1)*(1-.21*Math.abs(e)),f=i-1.2*d-r.range(.101,.119);c.pad(new L(a+f*Math.sin(t),n.y-.008,s+f*Math.cos(t)),d,r.range(.017,.036),d,$,7)}if(o5(e))for(let e=0;e<3;e++){let t=l+o+e*.105,r=u*(1.05-.18*e),d=n.y-.111-e*.066;c.pad(new L(a+i*Math.sin(t),d,s+i*Math.cos(t)),r,.126,r,$,5)}else for(let e=0;e<6;e++){let r=l+o+.16*Math.sin(e*.95),u=new L(a+i*Math.sin(r),n.y-.31-e*.088,s+i*Math.cos(r));if(u.y<t.y+.14)break;c.pad(u,.057,.074,.065,$,5),c.ivy(u,u.clone().add(new L(.055,-.147,.052)),r,.042,$)}}let u=c.finish(),d=u.attributes.position;for(let e=0;e<d.count;e++){let t=d.getX(e)-a,r=d.getZ(e)-s,o=Math.min(1,(i-(d.getY(e)>n.y-.06?.012:.002))/Math.hypot(t,r));d.setXYZ(e,a+t*o,d.getY(e),s+r*o)}this.add(u,$,0,0,0,1,1,1),u.dispose()}snowOutcrop(e){this.origin.set(0,0,0),this.scale=1,this.yaw=0;let t=e2(e);this.add(t,ex,0,0,0,1,1,1),t.dispose()}escarpment(e,t){this.origin.set(0,0,0),this.scale=1,this.yaw=0;let n=rb(e,t);this.add(n,m8,0,0,0,1,1,1),n.dispose();let{x:r,z:i,nx:a,nz:s,seed:c}=e,l=new o(c^41793);for(let e=0;e<5;e++){let e=l.next(),n=.63+1.49*e,o=l.range(-1.36,1.36),c=r+s*o+a*n,u=i-a*o+s*n;if(t.normal(c,u).y<.58)continue;let d=(1-.72*e)*l.range(.5,1.44),f=this.points.length;this.add(r5,l.chance(.22)?$:d8,c,0,u,d,.38*d,.72*d,l.range(-.24,.24));for(let e=f;e<this.points.length;e+=3)this.points.data[e+1]=t.height(this.points.data[e],this.points.data[e+2])+Math.min(.135,this.points.data[e+1])}}spillBanks({lip:e,dir:t,halfWidth:n},r){let i=new o(Math.floor(e.x*971+e.z*173));this.origin.set(0,0,0),this.scale=1,this.yaw=0;let a=new r1(!1,i);for(let o of[-1,1])for(let s=0;s<36;s++){let c=i.range(-n,1.1),l=o*n*i.range(.73,1.21),u=e.x+c*t.x-l*t.z,d=e.z+c*t.z+l*t.x,f=r.height(u,d);if(f<e.y-.18||f>e.y+1.3||r.normal(u,d).y<.81)continue;let p=i.range(.24,.88),m=this.points.length;this.add(r5,s%3?d8:$,u,f,d,p,.31,p*.83);for(let e=m;e<this.points.length;e+=3)this.points.data[e+1]=r.height(this.points.data[e],this.points.data[e+2])+Math.min(.13,this.points.data[e+1]-f);let h=new L(u,f,d);for(let e=0;e<6;e++){let e=i.range(-1,1);a.blade(h,new L(u+.41*e,f+i.range(.14,.81),d+.43*i.next()),e,.052,$)}}let s=a.finish();this.add(s,$,0,0,0,1,1,1),s.dispose()}bank(e,t){let{min:n,max:r}=e.box,i=new o(9811+e.id),a=new r1(!1,i),s=new r1(!1,i);for(let e of[n.x,r.x])for(let o of[n.z,r.z]){let c=e===n.x?-1:1,l=o===n.z?-1:1,u=t.height(e,o);if(u>r.y-.32||u<n.y-.12)continue;let d=new L(e,u,o),f=i.range(.71,1.32);for(let e of[-1,1]){let n=d.clone().add(new L(-c*.04,Math.min(r.y-u-.04,i.range(.28,.91)),-l*.04)),o=d.clone().add(new L(c*i.range(.04,.15),.11,l*i.range(.06,.13))),p=n.clone().lerp(o,.56).add(new L(.07*e,0,.04*e));s.stem(n,p,.046,.039),s.stem(p,o,.038,.033);let m=d.clone().add(new L(c*(e<0?-.84:.37),0,l*(e<0?.37:-.94)));m.y=t.height(m.x,m.z)-.04,s.stem(o,m,.035,.009);let h=o.clone().lerp(m,i.next());h.y=t.height(h.x,h.z)+.012;for(let e=0;e<5;e++){let e=i.range(0,6.28),t=f*i.range(.43,.89),n=Math.cos(e)*t,r=Math.sin(e)*t,o=h;for(let i=1;i<=5;i++){let s=i/5,c=t*s*(2.04-1.55*s),l=h.clone().add(new L(n*s,c,r*s));a.blade(o,l,e,.015,$);for(let t of[-1,1]){let i=t*(.38-.29*s),o=l.clone().add(new L(n*.21-r*i,-.047,r*.21+n*i));a.blade(l,o,e+t*.9,.046*(1-.53*s),$)}o=l}}}}this.origin.set(0,0,0),this.yaw=0,this.scale=1;for(let e of[a,s]){let t=e.finish();this.add(t,e===a?$:Q,0,0,0,1,1,1),t.dispose()}}scree(e,t,n=1/0,r=`all`){let{min:i,max:a}=e.box,s=new o(e.id),c=a.x-i.x,l=a.z-i.z;this.yaw=0,this.scale=1,this.origin.set(0,0,0);let u=(e,n,r=.135,i=1/0)=>{for(let a=e;a<this.points.length;a+=3){let e=t.height(this.points.data[a],this.points.data[a+2]);this.points.data[a+1]=Math.min(i,e+Math.min(r,this.points.data[a+1]-n))}};if(e.shape===`cylinder`){let d=Math.min(c,l)*.5;if(this.forestBanks.has(e.id)){if(r===`chips`)return;let n=new o(61*e.id),s=new r1(!1,n);for(let e=0;e<6;e++){let r=e*1.047+n.range(-.2,.2),o=(e,n,r)=>{let o=i.x+c*.5+Math.sin(e)*n,s=i.z+l*.5+Math.cos(e)*n;return new L(o,Math.min(a.y-.2,t.height(o,s)+r),s)},u=o(r,d-.19,.84),f=o(r+.13,d+.08,.09);s.stem(u,f,.088,.073),s.stem(f,o(r-.07,d+.45,-.08),.074,.025)}let u=s.finish();if(this.add(u,Q,0,0,0,1,1,1),u.dispose(),d<=1.3)return;let f=new o(e.id*371),p=new r1(!1,f);for(let e of[1.02,3.02])for(let n=-4;n<=4;n++){let r=e+n*.25,o=d+f.range(.06,.42),s=i.x+c*.5+Math.sin(r)*o,u=i.z+l*.5+Math.cos(r)*o,m=t.height(s,u),h=new L(s,m-.07,u),g=Math.min(a.y-m-.18,f.range(1,1.83)*(1-.17*Math.abs(n)));if(!(g<.24))for(let e=0;e<7;e++){let e=r+f.range(-1.8,1.8),t=g*f.range(.2,.79),n=h.clone().add(new L(Math.sin(e)*t,g*.94-.44*t,Math.cos(e)*t));p.ivy(h,n,e,.14*g,f.pick([`#3f4825`,`#24352a`,`#42512b`]))}}let m=p.finish();m.setAttribute(`patina`,m.attributes.color),this.add(m,$,0,0,0,1,1,1),m.dispose();return}for(let o=0;o<3;o++){let o=s.range(0,6.28);for(let f=0;f<3;f++){let f=o+s.range(-.4,.4),p=d+s.next()**2*.77,m=i.x+c*.5+Math.sin(f)*p,h=i.z+l*.5+Math.cos(f)*p,g=t.height(m,h);if(g<i.y-.1||g>a.y-.24)continue;let _=s.range(.08,.45),v=s.range(-.67,.67),y=this.points.length,b=o5(e)&&p-d<.52;if(r!==`all`&&b!==(r===`bank`))continue;let x=b?.9-.78*(p-d)+.84*_:_,S=b?.44:.036;this.add(r5,d8,m,g,h,x,x*(b?.81:.24),x*.83,v),u(y,g,S,Math.min(a.y-.14,n)),l5(this.points,y,t,m,h,S)}}}else{if(e.tag===`rock`||e.tag===`outcrop`){for(let e of[i.x,a.x])for(let n of[i.z,a.z]){let r=t.height(e,n);if(r>a.y-.2||r<i.y-.12)continue;this.origin.set(e,r,n),this.yaw=s.range(0,6.28);let o=s.range(.66,1.02);for(let e=0;e<4;e++){let t=o*(1-.2*e),n=this.points.length,i=i0(t,.19,t*s.range(.56,.96),s.int(1,999999),`loose`);this.add(i,d8,e*.217,-.08-e*.013,s.range(-.34,.34),1,1,1),i.dispose(),u(n,r)}}this.origin.set(0,0,0),this.yaw=0}for(let e=0;e<4;e++){let n=e%2==0,r=e<2?1:-1,o=n?c:l,d=Math.min(12,Math.ceil(o/3));for(let e=0;e<d;e++){let e=o*s.next();for(let o=0;o<10;o++){let o=e+s.range(-.67,.67),c=s.next()**2,l=n?i.x+o:(r>0?a.x:i.x)+r*c,d=n?(r>0?a.z:i.z)+r*c:i.z+o,f=t.height(l,d);if(f>a.y-.21||f<i.y-.12)continue;let p=(.45-.29*c)*s.range(.29,1.17),m=this.points.length;this.add(r5,d8,l,f,d,p*1.38,p*.54,p,s.range(-.24,.24)),u(m,f)}}}}}roots(e,t,n,r,i,a=1,s=!1){let c=new o(r);for(let r=0;r<6;r++){let o=r*2.4+c.range(-.24,.24),l=c.range(1.31,2.53)*n*a;for(let a=0;a<=5;a++){let c=a/5,u=o+.21*Math.sin(5*c+r),d=Math.cos(u),f=Math.sin(u),p=this.points.length/3,m=n*.74+c*l;for(let r=-1;r<=1;r++){let a=r*n*.56*(1-.91*c),o=e+d*m-f*a,l=t+f*m+d*a,u=r?-.001:.005*(1-c)-5e-4*c;this.points.push3(o,i.height(o,l)+u,l),s?this.colors.push4(r?21:36,r?10:17,r?4:6,21):this.colors.push4(r?5:16,r?4:10,r?4:8,3)}if(a){l5(this.points,(p-3)*3,i,e+d*m,t+f*m,.006);for(let e=p;e<p+2;e++)this.indices.push6(e-3,e-2,e,e,e-2,e+1)}}}}cherry(e,t,n,r=!1){this.roots(e.pos.x,e.pos.z,t,e.seed,n,r?2.5:1.35)}watchRack(){for(let e of[-.64,.64])this.box(Q,e,.07,0,.17,.16,.62),this.box(s8,e,.57,0,.1,1.1,.12),this.box(Z,e,1.1,0,.117,.1,.14);for(let e of[.19,.91])this.box(Q,0,e,0,1.51,.104,.106);let e=new j(1);for(let t of[-1,0,1]){let n=.38*t,r=t?1.43:1.61;this.add(e5,`#98603a`,n,r/2,0,.034,r,.034),this.add(e,`#c8d4de`,n,r+.124,0,.09,.22,.036),this.add(e5,Z,n,r-.07,0,.055,.16,.055),this.add(e5,`#c42e1c`,n,r-.15,0,.06,.11,.06),this.box(`#af2819`,n+.061,r-.29,0,.076,.3,.04,.4),this.add(e5,`#ddaf63`,n,r-.08,0,.058,.036,.058)}e.dispose();for(let e of[-.64,.64])this.box(s8,e,.49,.11,.065,.06,.24);this.box(Z,-.15,.57,.135,1.14,.088,.068),this.box(`#bf8e44`,.42,.57,.135,.042,.215,.18),this.box(`#a62720`,.59,.57,.135,.32,.076,.066);for(let e of[.47,.56,.65,.74])this.box(Z,e,.57,.135,.029,.085,.073,.27)}gateCamp(e,t){this.scale=1;let n=(n,r)=>{let i=Math.cos(e.yaw),a=Math.sin(e.yaw),o=e.pos.x+i*n+a*r,s=e.pos.z-a*n+i*r;this.origin.set(o,t?.height(o,s)??e.pos.y,s)};n(3,-3.68);let r=c4();this.add(r,`#ffffff`,0,0,0,1,1,1),r.dispose();for(let e of[-1,1]){let t=e*1.78;for(let e of[-1,1]){let n=e>0?s4.front:s4.back,r=e*1.12;this.add(e5,Q,t,n/2,r,.07,n+.35,.07);for(let e of[.04,.09])this.add(e5,`#d0a268`,t,n+e,r,.091,.045,.091)}this.box(`#962c1d`,t,1.88,1.28,.32,1.13,.032);for(let e of[1.39,1.46])this.box(`#efc983`,t,e,1.28,.324,.032,.043);for(let e of[-1,0,1])this.box(a8,t+e*.069,1.85+e*.04,1.3,.042,.22,.014,-.35)}let i=new pe(.5,.5,1,14).rotateZ(Math.PI/2);for(let e of[-1,1]){n(2.78+e*.64,-3.62),this.box(`#b58e57`,0,.026,0,1.05,.086,2.08),this.box(e>0?`#5e7686`:`#935244`,0,.096,.08,.97,.083,1.52),this.add(i,`#dec48e`,0,.17,-.819,.81,.22,.32),this.add(i,`#365470`,0,.263,.79,1.03,.39,.45);for(let e of[-1,1])this.box(`#672f25`,e*.5,.074,0,.058,.045,2.08),this.add(i,`#d8ae6a`,e*.29,.263,.79,.058,.4,.46),this.add(i,`#223141`,e*.517,.263,.79,.013,.29,.35)}i.dispose(),n(2.05,-1.87),this.yaw=e.yaw-.28;for(let e of[-.59,.59])for(let t of[-.25,.25])this.box(Q,e,.13,t,.105,.53,.105);for(let e of[-1,0,1])this.box(e?`#935333`:`#ae6a40`,0,.42,e*.262,1.52,.095,.255);this.box(`#e7d3a4`,-.07,.476,0,.71,.015,.46);for(let e of[-.42,.28])this.box(`#c79d65`,e,.503,0,.072,.072,.54);for(let e of[-.56,.55])this.add(e5,`#8c3022`,e,.547,.1,.076,.154,.057,Math.PI),this.add(e5,Z,e,.625,.1,.071,.009,.071);this.add(r5,Z,.44,.498,-.19,.19,.094,.135),n(4.75,-.95),this.yaw=e.yaw-.72,this.watchRack();let a=new o(e.seed);for(let[t,r]of[[.6,-1.74],[1.8,-.36]]){n(t,r),this.yaw=e.yaw-Math.atan2(t,-r);let i=o4(1.01,.45,.55,a,1);this.add(i,Z,0,-.063,0,1,1,1),i.dispose()}this.origin.copy(e.pos),this.scale=e.scale,this.yaw=e.yaw}woodlandCamp(e,t){let n=this.points.length;this.scale=.74,this.ricePot(),this.scale=1;let r=this.points.length,i=o4(1.76,.45,.55,new o(e.seed),1);this.add(i,Z,0,-.063,-1.74,1,1,1),i.dispose(),this.yaw=e.yaw+1.03;let a=-1.73;this.box(`#b48d58`,0,.018,a,1.45,.061,.68);for(let e of[-1,1]){this.box(`#733221`,0,.03,a+e*.327,1.47,.061,.044);for(let t of[.59,.66])this.box(`#824032`,e*t,.052,a,.035,.014,.61)}let s=new pe(.5,.5,1,16).rotateX(Math.PI/2);this.add(s,`#446581`,-.52,.19,a,.38,.32,.77);for(let e of[-1,1])this.add(s,`#d7bb7e`,-.52,.19,a+e*.22,.4,.34,.054),this.add(s,`#243947`,-.52,.19,a+e*.39,.285,.23,.018),this.add(s,`#87a7ac`,-.52,.19,a+e*.403,.17,.135,.012);s.dispose(),this.yaw=e.yaw-1.02;let c=new lt([[0,-.03],[.19,-.02],[.25,.1],[.225,.2],[.14,.275],[.056,.303],[.1,.375],[0,.343]].map(([e,t])=>new sr(e,t)),12);for(let e of[-1,1]){let t=.29*e,n=a+.096*e;this.add(c,e>0?`#cc955b`:`#e8c58e`,t,0,n,1.15,1,.94,.052*e),this.add(e5,`#542e25`,t-.016*e,.303,n,.092,.032,.086)}if(c.dispose(),t)for(let i=n;i<this.points.length;i+=3)i<r&&this.points.data[i+1]>e.pos.y||(this.points.data[i+1]+=t.height(this.points.data[i],this.points.data[i+2])-e.pos.y);this.scale=e.scale,this.yaw=e.yaw}decor(e,t,n=[],r=!1){if(t&&(e.tag===`waystation-jar`||e.tag===`waystation-basket`))return this.litter(_b(e,t),!0);if(e.kind===`torii`||e.tag===`temple-gate`)for(let r of h6(e,t))g6(n,r,e.scale)||this.solid({id:e.id,...r});if(this.origin.copy(e.pos),this.scale=e.scale,this.yaw=e.yaw,e.kind===`stoneLantern`&&e.tag===`toro`){if(n.some(({tag:t,shape:n,box:{min:r,max:i}})=>t===`toro`&&n===`cylinder`&&Math.abs((r.x+i.x)/2-e.pos.x)<.002&&Math.abs((r.z+i.z)/2-e.pos.z)<.002))return;this.scale=Math.min(.36,e.scale),this.scale>0&&this.lanternFoot(e.seed,t);return}if(e.kind===`campfire`&&e.tag===`brazier`&&n.some(({tag:t,box:{min:n,max:r}})=>t===`brazier`&&Math.abs((n.x+r.x)/2-e.pos.x)<.005&&Math.abs((n.z+r.z)/2-e.pos.z)<.005&&e.pos.y>=n.y&&e.pos.y<=r.y)||r&&this.tollDecor(e))return;let i=this.colors.length;if(this.ornament(e)){if(e.kind===`stoneLantern`&&e.tag===`forest-lantern-lit`)for(let e=i+3;e<this.colors.length;e+=4)this.colors.data[e]===5&&(this.colors.data[e]=64)}else switch(e.kind){case`rock`:{let n=new o(e.seed);if(!t)return;if(e.tag===`path-edge`){let r=this.points.length,i=n0(e.seed),a=G.clamp(e.scale*n.range(.46,.61),.15,.39);this.add(i,Z,0,0,0,1,a/e.scale,1),i.dispose();for(let n=r;n<this.points.length;n+=3)this.points.data[n+1]+=t.height(this.points.data[n],this.points.data[n+2])-e.pos.y;break}let r=e.tag===`talus`;this.scale=r?e.scale/1.48:Math.min(.4,e.scale*.29);let{x:i,y:a,z:s}=e.pos,c=t.normal(i,s),l=t.height(i,s),u=(e,t)=>l-((e-i)*c.x+(t-s)*c.z)/c.y,{originX:d,originZ:f,cellSize:p}=t.data,m=this.scale*1.65,h=(e,t)=>{let n=e-m,r=e+m,i=[n,r];for(let e=Math.floor((n-t)/p)+1;t+e*p<r;e++)i.push(t+e*p);return i},g=h(i,d),_=h(s,f),v=0;for(let e of g)for(let n of _)v=Math.max(v,u(e,n)-t.height(e,n));if(v>.14)return;let y=this.points.length,b=i0(1.48,n.range(.67,1.08),1.18,e.seed,`loose`);if(this.add(b,d8,0,-.29,0,1,1,1),b.dispose(),r)for(let e of[-1,1])for(let t=0;t<3;t++){let t=n.range(.34,.87);this.add(r5,d8,e*n.range(.61,1.01),0,n.range(-.56,.56),t,t*.77,t*.81,n.range(-.58,.58))}for(let e=y;e<this.points.length;e+=3){let t=u(this.points.data[e],this.points.data[e+2])-v;this.points.data[e+1]=t+Math.min(.135,(this.points.data[e+1]-a)*.38)}break}case`campfire`:{!r&&e.tag===`camp-bandit`&&this.woodlandCamp(e,t),!r&&e.tag===`camp-ninja`&&this.gateCamp(e,t);let n=new o(e.seed);this.add(r5,Z,0,-.04,0,1.51,.21,1.46);for(let e=0;e<13;e++){let t=e*2*Math.PI/13,r=n.range(.62,.69);this.add(r5,n.pick([`#544b49`,`#88817a`,`#665655`]),r*Math.cos(t),.047,r*Math.sin(t),n.range(.27,.45),n.range(.19,.36),n.range(.28,.41),n.range(-.56,.56))}for(let t=0;t<7;t++)this.yaw=e.yaw+t*2.4,this.add(e5,t%2?Q:Z,.26,.24,0,.092,.78,.096,-1.95),this.add(r5,c8,.26,.15,.11,.23,.11,.16);break}case`lantern`:this.box(Z,0,1,0,.13,2,.13),this.box(Z,0,1.38,0,.52,.11,.52),this.box(c8,0,1.66,0,.4,.52,.4);for(let e of[-.2,.2])for(let t of[-.2,.2])this.box(Z,e,1.66,t,.042,.53,.042);this.box(`#78492f`,0,1.66,0,.41,.025,.41),this.eaves(1.98,.74,.24,.74);break;case`banner`:if(this.box(Z,0,1.9,0,.08,3.8,.08),this.box(e.tag===`dragon`?`#be2821`:`#7c4034`,.48,2.24,0,.94,2.85,.04),e.tag===`dragon`)for(let e=0;e<17;e++)this.add(r5,`#e29f42`,.48+.22*Math.sin(.48*e),3.21-e*.096,0,.22-.008*e,.24,.083);else this.add(r5,a8,.48,2.62,0,.38,.38,.07);break;case`house`:case`pagoda`:{if(e.kind===`pagoda`&&e.tag===`landmark`&&e.leg===4)return;let t=e.kind===`house`?1:5;for(let e=0;e<t;e++){let t=7.4-e*.93;this.dwelling(e*3.2,t,2.74,t*.82),this.eaves(e*3.2+2.74,t+2.1,1.19,t*.82+2.1)}t>1&&this.box(Z,0,17.55,0,.18,4.2,.18);break}case`fence`:case`bridge`:if(e.kind===`bridge`&&e.tag===`broken-bridge-hanging`){let n=this.points.length;for(let[e,t]of[[-1.52,3.82],[-.36,2.43],[1.28,4.8]]){this.box(`#978065`,e,-.21-t/2,.12,.054,t,.054);for(let n=0;n<3;n++){let r=e+(n-1)*.25,i=t*(.41+.17*((n+Math.round(t))%3));this.box(u3[n],r,-.52-i*.5,.07,.224,i,.107,.02*(n-1)),this.box(`#b08258`,r-.064,-.53-i,.075,.069,.35,.069,.04),this.box(Z,r,-.76,.135,.065,.072,.063)}}let r=Math.sin(e.yaw),i=Math.cos(e.yaw);if(t)for(let a=n;a<this.points.length;a+=3){let n=this.points.data[a],o=this.points.data[a+2],s=this.points.data[a+1],c=(n-e.pos.x)*r+(o-e.pos.z)*i,l=0,u=1.4;for(let e=0;e<7;e++){let e=(l+u)/2;t.height(n+(e-c)*r,o+(e-c)*i)>s?l=e:u=e}this.points.data[a]+=u*r,this.points.data[a+2]+=u*i}break}for(let e of[-2,0,2])this.box(Q,e,.58,0,.14,1.16,.14);for(let e of[.4,.91])this.box(Q,0,e,0,4.3,.12,.14);e.kind===`bridge`&&this.box(Q,0,0,.7,4.5,.2,1.4);break;case`boat`:this.add(r5,Q,0,.23,0,1.48,.64,4.83),this.box(Z,0,.46,0,1.05,.11,3.55)}}tollJambs({min:e,max:t}){let n=t.x-e.x>=t.z-e.z,r=t.y-e.y,i=Math.min(t.x-e.x,t.z-e.z);this.yaw=n?0:Math.PI/2,this.scale=1;for(let a of[-1,1]){let o=a<0?e:t;this.origin.set(n?o.x+a*.17:(e.x+t.x)/2,e.y,n?(e.z+t.z)/2:o.z+a*.17),this.box(Q,0,r/2-.12,0,.34,r+.48,i),this.box(Z,0,r+.14,0,.32,.095,i+.07);for(let e of[.14,.5,.86])this.box(Z,0,r*e,0,.32,.19,i+.04),this.box(`#ca9a65`,0,r*e,0,.3,.045,i+.055)}}door(e,t,n){this.origin.set(0,0,0),this.yaw=0,this.scale=1;let r=Math.max(3,Math.round(e/.35)),i=e/r;this.box(Z,0,0,0,e*.856,t,n*.88);for(let a=0;a<r;a++){let r=(a+.5)*i-e/2;this.box(a%2?s8:u8,r,0,0,i*.948,t*.997,n*.92);for(let e of[-1,0,1])for(let a of[-1,1])this.add(r5,`#ca9a65`,r,e*t*.36,a*n*.486,i*.26,t*.03,n*.028)}for(let r of[-1,0,1])this.box(Z,0,r*t*.36,0,e*.9,t*.069,n*.974);for(let r of[-1,1])this.box(Q,r*e*.464,0,0,e*.072,t,n)}ladder(e){let{min:t,max:n}=e.box,r=Math.max(n.x-t.x,n.z-t.z),i=n.y-t.y;this.origin.set((t.x+n.x)/2,t.y,(t.z+n.z)/2),this.yaw=n.x-t.x>=n.z-t.z?0:Math.PI/2,this.scale=1;for(let e of[-1,1])this.box(Q,e*r/2,i/2,0,.07,i,.07);for(let e=.18;e<i;e+=.35)this.box(`#96816a`,0,e,0,r,.07,.07)}shingle(e,t){this.origin.set(0,0,0),this.scale=1;for(let{x:n,z:r,size:i}of e){if(t.normal(n,r).y<.81)continue;this.yaw=n+r,this.origin.set(n,0,r);let e=this.points.length;this.add(r5,i>.39?d8:`#545e54`,0,0,0,i,i*.49,i*.76,.21);for(let n=e;n<this.points.length;n+=3)this.points.data[n+1]=t.height(this.points.data[n],this.points.data[n+2])+Math.min(.11,this.points.data[n+1])}}litter(e,t=!1){this.origin.set(0,0,0),this.yaw=0,this.scale=1,t&&e.setAttribute(`patina`,e.attributes.color),this.add(e,t?c8:Z,0,0,0,1,1,1),e.dispose()}mesh(e){return new ar(this.geometry(),e)}geometry(){let e=new W,t=this.indices.view();return e.setAttribute(`position`,new I(this.points.view(),3)),e.setAttribute(`color`,new H(this.colors.finish(),4,!0)),e.setIndex(t.some(e=>e>=65535)?new nr(t,1):new U(t,1)),this.loose.write(e),this.points=new fv(Float64Array),this.colors=new fv(Uint8Array),this.indices=new fv(Uint32Array),e}},d5=1.5,f5=Math.fround(.8);function p5(e){return e.ninjaClass===`phantom`&&e.snowAssassin&&e.strikeAim&&!e.shadow&&e.summonedBy===void 0}function m5(e,t,n){let r=0;for(let i of n){if(!p5(i)||i.presence===0)continue;let n=i.pos.x-t.x,a=i.pos.z-t.z,o=Math.hypot(n,a);if(o<.01||o>17)continue;let s=i.anim===`portal`||i.anim===`windup`?G.smoothstep(i.animProgress,0,.2):1;if(e[r++].set(n/o,a/o,o,s),r===e.length)break}return r}var h5=(e,t)=>Math.floor(e/4)+Math.floor(t/4)*65536,g5=1.9,_5=.12,e7=24,t7=class{ax=0;az=0;dx=0;dz=0;inv=0;radius=0;set(e,t,n){this.ax=e.x,this.az=e.z,this.dx=t.x-e.x,this.dz=t.z-e.z,this.inv=1/(this.dx*this.dx+this.dz*this.dz||1),this.radius=n}distance(e,t){e-=this.ax,t-=this.az;let n=G.clamp((e*this.dx+t*this.dz)*this.inv,0,1);return Math.sqrt((e-this.dx*n)**2+(t-this.dz*n)**2)-this.radius}},n7=class{roots;offset;powder;arrivals=[];bins=new Map;active=new Set;velocity;capsules=[];count=0;last=new L;lead=new L;following=!1;nx=1;nz=0;constructor(e){this.roots=e;let t=new Float32Array(e.length);this.velocity=new Float32Array(e.length/2),this.powder=new rt(new Float32Array(e.length/4),1).setUsage(ee);for(let n=0;n<e.length;n+=4){let r=h5(e[n],e[n+2]),i=this.bins.get(r);i?i.push(n):this.bins.set(r,[n]),t[n+2]=g5,t[n+3]=1}this.offset=new rt(t,4).setUsage(ee)}sample(e,t){let n=this.offset.array,r=this.roots;for(let i=Math.floor((t.z-19)/4);i<=Math.floor((t.z+19)/4);i++)for(let a=Math.floor((t.x-19)/4);a<=Math.floor((t.x+19)/4);a++){let o=this.bins.get(a+i*65536);if(o)for(let i of o){let a=r[i+3],o=6.6+5.8*(a*17.3%1);e.column(r[i]+n[i]-t.x,r[i+1]-t.y,r[i+2]+n[i+1]-t.z,o,.054+.061*a)}}}include(e){for(let t=Math.floor((e.z-5)/4);t<=Math.floor((e.z+5)/4);t++)for(let n=Math.floor((e.x-5)/4);n<=Math.floor((e.x+5)/4);n++){let e=this.bins.get(n+t*65536);if(e)for(let t of e)this.active.add(t)}}add(e,t,n){(this.capsules[this.count++]??=new t7).set(e,t,n)}clearance(e,t){let n=6;for(let r=0;r<this.count;r++)n=Math.min(n,this.capsules[r].distance(e,t));return n}update(e,t,n,r,i){if(this.count=0,e){let{pos:t,vel:n,anim:r}=e,i=Math.hypot(n.x,n.z),a=c.player.radius+(r===`dodge`?.58:.38),o=this.last.distanceToSquared(t),s=this.following&&o<2.5**2;this.add(s?this.last:t,t,a),this.include(t),s&&o>1&&this.include(this.last),i>.25&&(this.nx=n.z/i,this.nz=-n.x/i,this.lead.copy(t).addScaledVector(n,Math.min(.078,1.4/i)),this.add(t,this.lead,a)),this.last.copy(t)}if(this.following=!!e,t){let e=t.points;for(let n=0;n<e.length;n++)this.add(e[Math.max(0,n-1)],e[n],t.halfWidth+.12),(n%8==0||n===e.length-1)&&this.include(e[n])}if(this.arrivals.length=0,r)for(let e of r)p5(e)&&(this.arrivals.push(e.pos),this.include(e.pos));let a=this.count,o=G.clamp(n,0,.1),s=Math.exp(-24*o),l=this.offset.array,u=this.velocity,d=1/0,f=-1,p=1/0,m=-1;for(let t of this.active){let n=this.roots[t],r=this.roots[t+2],c=t/2;this.count=a;let h,g=d5*d5;for(let e of this.arrivals){let t=(n-e.x)**2+(r-e.z)**2;t>=d5*d5||i&&(n-e.x)*(e.x-i.x)+(r-e.z)*(e.z-i.z)>0||(this.add(e,e,1.1),t<g&&(g=t,h=e))}let _=t/4,v=this.powder.getX(_),y=Math.fround(h?Math.min(f5,(v>f5?0:v)+o):v===0||v+o>=1.6?0:v+o);y!==v&&(this.powder.setX(_,y),p=Math.min(p,_),m=Math.max(m,_));let b=this.clearance(n,r),x=Math.max(0,.396-b),S=0,C=0;if(x){let a=this.nx,o=this.nz;if(h&&i){let e=h.z-i.z,t=i.x-h.x,n=Math.hypot(e,t);n>.001&&(a=e/n,o=t/n)}let s=h??e?.pos,c=s?(n-s.x)*a+(r-s.z)*o:0;Math.abs(c)<.1&&(c=l[t]*a+l[t+1]*o);let u=c?Math.sign(c):this.roots[t+3]<.5?-1:1;S=a*u,C=o*u}let w=l[t],T=l[t+1];for(let e=0;e<2;e++){let n=l[t+e],r=(e?C:S)*x,i=x?u[c+e]:G.clamp(u[c+e],Math.min(0,-24*n),Math.max(0,-24*n)),a=(i+e7*(n-r))*o,d=Math.fround(r+(n-r+a)*s);u[c+e]=(i-e7*a)*s,e?T=d:w=d}!x&&w*w+T*T<1e-7&&(w=T=u[c]=u[c+1]=0);let E=this.clearance(n+w,r+T);if(E<.236){if(!x)w=T=0,E=b;else do{let e=Math.max(.04,.246-E);w=Math.fround(w+e*S),T=Math.fround(T+e*C),E=this.clearance(n+w,r+T)}while(E<.236);u[c]=u[c+1]=0}let D=G.smoothstep(E,2.02,3.12),O=Math.fround(Math.min(g5,E-_5-1.1*D));w||T||D!==1||y||this.active.delete(t),(l[t]!==w||l[t+1]!==T||l[t+2]!==O||l[t+3]!==Math.fround(D))&&(this.offset.setXYZW(t/4,w,T,O,D),d=Math.min(d,t),f=Math.max(f,t))}if(m>=p){let e=this.powder.updateRanges[0];e&&(m=Math.max(m,e.start+e.count-1),p=Math.min(p,e.start)),this.powder.clearUpdateRanges(),this.powder.addUpdateRange(p,m-p+1),this.powder.needsUpdate=!0}if(f>=d){let e=this.offset.updateRanges[0];e&&(f=Math.max(f,e.start+e.count-4),d=Math.min(d,e.start)),this.offset.clearUpdateRanges(),this.offset.addUpdateRange(d,f+4-d),this.offset.needsUpdate=!0}}},r7=class{planes=new Float64Array(24);setFromProjectionMatrix(e){let t=e.elements,n=this.planes;for(let e=0;e<6;e++){let r=e>>1,i=e&1?1:-1,a=e*4,o=t[3]+i*t[r],s=t[7]+i*t[r+4],c=t[11]+i*t[r+8],l=1/Math.sqrt(o*o+s*s+c*c);n[a]=o*l,n[a+1]=s*l,n[a+2]=c*l,n[a+3]=(t[15]+i*t[r+12])*l}}classify(e,t,n,r){let i=this.planes,a=1;for(let o=0;o<24;o+=4){let s=e*i[o]+t*i[o+1]+n*i[o+2]+i[o+3];if(s<-r)return-1;s<r&&(a=0)}return a}intersectsSphere(e){let t=this.planes,{x:n,y:r,z:i}=e.center;for(let a=0;a<24;a+=4)if(n*t[a]+r*t[a+1]+i*t[a+2]+t[a+3]<-e.radius)return!1;return!0}},i7=(e,t)=>t===!0||e.y>115,a7=class{radius;columns=new Map;x=1/0;y=1/0;z=1/0;ix=1/0;iz=1/0;nearby=[];count=0;constructor(e){this.radius=e}add(e,t,n){let r=Math.floor(t/64),i=Math.floor(n/64),a=this.columns.get(r);a||this.columns.set(r,a=new Map);let o=a.get(i);o||a.set(i,o=[]),o.push(e),this.nearby.push(e),this.x=1/0}all=!1;pick(e,t=!1){if(t){if(this.all&&this.count===this.nearby.length)return!1;this.all=!0,this.count=0;for(let e of this.columns.values())for(let t of e.values())for(let e=0;e<t.length;e++)this.nearby[this.count++]=t[e];return this.x=1/0,!0}this.all=!1;let n=e.x,r=e.z,i=Math.floor(n/64),a=Math.floor(r/64);if(i===this.ix&&a===this.iz&&(n-this.x)**2+(e.y-this.y)**2+(r-this.z)**2<16)return!1;this.x=n,this.y=e.y,this.z=r,this.ix=i,this.iz=a;let o=this.radius+4,s=this.nearby,c=0;for(let e=Math.floor((n-o)/64);e<=Math.floor((n+o)/64);e++){let t=this.columns.get(e);if(!t)continue;let i=Math.max(0,64*e-n,n-64*(e+1));for(let e=Math.floor((r-o)/64);e<=Math.floor((r+o)/64);e++){let n=Math.max(0,64*e-r,r-64*(e+1));if(i*i+n*n>o*o)continue;let a=t.get(e);if(a)for(let e=0;e<a.length;e++)s[c++]=a[e]}}return this.count=c,!0}},o7=4.1,s7=3.5,c7=.082,l7=.13704;function u7(e){let t=Math.min(e,s7);return c7*t+.05503999999999999*t*t/(2*s7)+l7*(e-t)}var d7=u7(o7);function f7(e,t){let n=G.clamp((e-.6)/.85,6,12)/8;return u7(Math.max(0,t)/n)}function p7(e,t,n,r){let i=e.transform.elements,a=t.elements;i[4]=n,i[6]=r,a[4]+=n*l7,a[6]+=r*l7,a[12]+=n*(d7-o7*l7),a[14]+=r*(d7-o7*l7),e.bounds.radius+=Math.hypot(n,r)}function m7(e){let t=e.attributes.position,n=new H(new Float32Array(t.count*2),2);for(let e=0;e<t.count;e++){let r=Math.round(t.getY(e)*100),i=G.clamp((r-10)/10,0,o7);n.setXY(e,r>51?(r-51)/49:i,u7(i))}e.setAttribute(`uv`,n)}var h7=`
  vec3 caneCurve() {
    // Mirror Grove's crown scaling. Pin the buried ring and soil ring,
    // then distribute the remaining nodes up to the first branch.
    float height = instanceMatrix[1].y;
    float scale = clamp((height-.6)/.85, 6., 12.) / 8.;
    // The minimum crown scale puts its first joint 3.075 m above soil.
    // Young shafts can be shorter: run to the joint and overlap the leader
    // by at least 5 cm, even under spring deflection. Keep the original
    // height for the instance transform (and its inverse below).
    float y = position.y < .05 ? 0. : .6+uv.x*scale;
    float flex = uv.y;
    if (position.y > .515) {
      float fork = .6+${o7}*scale;
      y = mix(fork,max(height,fork+.05),uv.x);
      flex += (y-fork)/scale * ${l7};
    }
    float localY = y / height;
    vec2 diameter = vec2(instanceMatrix[0].x, instanceMatrix[2].z);
    vec2 offset = instanceMatrix[1].xz * (flex - localY) / diameter;
    return vec3(position.x + offset.x, localY, position.z + offset.y);
  }`;function g7(){let e=new y({depthPacking:er});return e.onBeforeCompile=e=>{e.vertexShader=h7+`
`+e.vertexShader.replace(`#include <begin_vertex>`,`
      #include <begin_vertex>
      transformed = caneCurve();
    `)},e}var _7=1.48,e9=.1,t9=.1,n9=class{stem;crown;field;rest;x;z;rangeStamp=0;queued=!1;nearest;incumbent;best=_7**2;incumbentD2=1/0;vx=0;vz=0;phase=0;driverId;side=0;shake={age:0,duration:0,force:0,angle:0,x:0,z:0};constructor(e,t,n){this.stem=e,this.crown=t,this.field=n,this.rest=t?.clone(),this.x=e.transform.elements[12],this.z=e.transform.elements[14],this.shake.angle=this.x*7.8+this.z*4.5,e.bounds.radius+=1.55}rustle(e,t){let n=Math.hypot(this.x-e.x,this.z-e.z);if(n>=4.5||Math.abs(this.stem.box.min.y+.6-e.y)>3||!(t>0))return;let r=this.shake;if(!r.duration){let e=this.stem.transform.elements;r.x=e[4],r.z=e[6]}r.age=0,r.duration=t,r.force=1.04*(1-G.smoothstep(n,1.65,4.5)),this.field?.wake(this)}offer(e){let t=(this.x-e.pos.x)**2+(this.z-e.pos.z)**2;t>=_7**2||e.hp<=0||e.presence===0||e.pos.y>this.stem.box.max.y||e.pos.y+e.height<this.stem.box.min.y+.6||(e.id===this.driverId&&(this.incumbent=e,this.incumbentD2=t),t<this.best&&(this.nearest=e,this.best=t),this.field?.wake(this))}update(e,t,n=t){for(let t=0;t<e.length;t++)this.offer(e[t]);return this.step(t,n)}get active(){let e=this.stem.transform.elements;return this.driverId!==void 0||!!(this.shake.duration||this.vx||this.vz||e[4]||e[6])}step(e,t){let n=this.nearest,r=this.best;this.incumbent&&this.incumbent!==n&&Math.sqrt(r)+e9>Math.sqrt(this.incumbentD2)+1e-9&&(n=this.incumbent,r=this.incumbentD2),this.nearest=this.incumbent=void 0,this.best=_7**2,n?.id!==this.driverId&&(this.driverId=n?.id,this.side=0);let i=this.stem.transform.elements,a=this.shake.duration?this.shake:void 0,o=a?.x??i[4],s=a?.z??i[6],c=0,l=0;if(!a&&!n&&!o&&!s&&!this.vx&&!this.vz)return!1;if(n){let{pos:e,vel:t}=n,i=Math.sqrt(t.x*t.x+t.z*t.z),a=Math.sqrt(r),u=(.19+.23*Math.min(1,i/7))*(1-G.smoothstep(a,.19,1.24)),d=this.x-e.x,f=this.z-e.z;if(i>.25){let e=(d*t.z-f*t.x)/i;(!this.side||Math.abs(e)>t9)&&(this.side=e<0?-1:1),c=this.side*t.z/i+.38*d,l=-this.side*t.x/i+.38*f}else a>.001?(c=d,l=f):(c=o||s?o:1,l=s);let p=u/Math.sqrt(c*c+l*l);c*=p,l*=p}if(!a&&o===c&&s===l&&!this.vx&&!this.vz)return!1;let u=Math.min(e,.1);if(!(u>0))return!1;let d=Math.exp(-20*u),f=!c&&!l;f&&(this.vx=G.clamp(this.vx,Math.min(0,-20*o),Math.max(0,-20*o)),this.vz=G.clamp(this.vz,Math.min(0,-20*s),Math.max(0,-20*s)));let p=(this.vx+20*(o-c))*u,m=(this.vz+20*(s-l))*u;if(o=c+(o-c+p)*d,s=l+(s-l+m)*d,this.vx=(this.vx-20*p)*d,this.vz=(this.vz-20*m)*d,(o-c)**2+(s-l)**2<1e-6&&this.vx**2+this.vz**2<2e-4&&(o=c,s=l,this.vx=this.vz=0),a){a.x=o,a.z=s;let e=(a.age+=t)/a.duration;if(e>=1-1e-8)a.duration=0;else{let t=a.age*33+a.angle,n=a.force*G.smoothstep(e,0,.095)*(1-G.smoothstep(e,.67,1));o+=n*Math.sin(t),s+=n*.72*Math.cos(t)}}if(i[4]=o,i[6]=s,this.crown&&this.rest){let e=this.crown.copy(this.rest).elements;this.phase+=u*38;let t=f?0:Math.min(.002,Math.max(0,this.vx**2+this.vz**2-.36)*4e-4),n=o*l7+Math.sin(this.phase)*t,r=s*l7+Math.cos(this.phase)*t;e[4]+=n,e[6]+=r,e[12]+=o*d7-o7*n,e[14]+=s*d7-o7*r}return!0}},r9=class{range=new a7(130);columns=new Map;awake=[];count=0;stamp=0;add(e,t,n,r){let i=new n9(e,t,this);this.range.add(i,n,r);let a=Math.floor(i.x/4),o=Math.floor(i.z/4),s=this.columns.get(a);s||this.columns.set(a,s=new Map);let c=s.get(o);return c||s.set(o,c=[]),c.push(i),this.awake.push(i),i}wake(e){e.queued||(e.queued=!0,this.awake[this.count++]=e)}update(e,t,n,r=n){if(this.range.pick(e)){this.stamp++;for(let e=0;e<this.range.count;e++)this.range.nearby[e].rangeStamp=this.stamp}if(!(n>0)||!this.range.count)return!1;for(let e=0;e<t.length;e++){let n=t[e],{x:r,z:i}=n.pos;if(n.hp<=0||n.presence===0)continue;let a=Math.floor((r-_7)/4),o=Math.floor((i-_7)/4),s=Math.floor((r+_7)/4)-a,c=Math.floor((i+_7)/4)-o;for(let e=0;e<=s;e++){let t=this.columns.get(a+e);if(t)for(let e=0;e<=c;e++){let r=t.get(o+e);if(r)for(let e=0;e<r.length;e++)r[e].rangeStamp===this.stamp&&r[e].offer(n)}}}let i=!1,a=0;for(let e=0;e<this.count;e++){let t=this.awake[e];t.rangeStamp===this.stamp&&t.step(n,r)&&(i=!0),t.active?this.awake[a++]=t:t.queued=!1}return this.count=a,i}};function i9(e,t,n){let r=new o(619),i=[],a=[],s=[],c=[];for(let o of[-1,1])for(let l=0;l<86;l++){let u=l<32,d=l%2?-1:1,f=u?r.range(-.48,.48)*e:r.range(-.15,.15),p=u?.05:r.range(.16,.91)*t,m=d*r.range(.08,.48)*e,h=r.range(.07,.36)*t,g=u?r.range(.16,.41):r.range(.015,.069),_=i.length/3;for(let e of[-1,1])for(let t of[-1,1])i.push(f,p,o*(n/2+.03)),a.push(m,h,g,+!!u),s.push(t,e);c.push(_,_+1,_+2,_+1,_+3,_+2)}let l=new W;l.setAttribute(`position`,new I(i,3)),l.setAttribute(`kick`,new I(a,4)),l.setAttribute(`uv`,new I(s,2)),l.setIndex(c);let u=new ar(l,new O({uniforms:{age:{value:0},opening:{value:!1},halfWidth:{value:e*.5}},transparent:!0,side:2,depthWrite:!1,vertexShader:`
      attribute vec4 kick;
      uniform float age, halfWidth;
      uniform bool opening;
      varying vec2 coord;
      varying float dust;
      void main(){
        coord=uv; dust=kick.w;
        float t=1.-(1.-age)*(1.-age);
        vec3 q=position;
        // The opening thud lands at the jambs. On closure the ink shivers
        // at the centre seam while the solid leaves remain perfectly still.
        if(opening) {
          q.x=sign(kick.x)*halfWidth+q.x*.16+kick.x*.28*t;
          q.y*=.21;
        } else {
          q.x+=kick.x*t+.072*sin(age*26.)*(1.-age);
        }
        q.y+=kick.y*t*(1.-.79*age);
        q.z+=sign(q.z)*.32*t;
        float radius=kick.z*mix(1.-age,.62+t,dust);
        vec2 axis=normalize(kick.xy);
        q.xy+=radius*(uv.x*axis*mix(2.9,1.,dust)+uv.y*vec2(-axis.y,axis.x));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);
      }`,fragmentShader:`
      uniform float age;
      varying vec2 coord;
      varying float dust;
      void main(){
        float a=1.-smoothstep(.04,1.,dot(coord,coord));
        gl_FragColor=vec4(mix(vec3(.009),vec3(.66,.53,.41),dust),a*(1.-age)*mix(.97,.48,dust));
        #include <colorspace_fragment>
      }`}));return u.material.forceSinglePass=!0,u.frustumCulled=!1,u.visible=!1,u}function a9({min:e,max:t},n){let r=t.x-e.x>=t.z-e.z,i=r?`z`:`x`,a=r?`x`:`z`,o=n.min[i]+n.max[i]>=e[i]+t[i]?1:-1,s=o>0?t[i]:e[i];return[e,t].map((n,i)=>({hinge:{x:r?n.x:s,y:e.y,z:r?s:n.z},width:(t[a]-e[a])/2,height:t.y-e.y,openYaw:r?o>0?0:Math.PI:o*Math.PI/2,shutYaw:r?(i?-1:1)*Math.PI/2:i?Math.PI:0}))}function o9(e){let t=Math.round(e/(Math.PI/2))*Math.PI/2;return Math.abs(e-t)<51e-5?t:e}var s9=class extends ig{panel;eye=new L;delta=new L;constructor(e){super(e.geometry.boundingBox,0,e.geometry.attributes.position.count),this.panel=e}step(e,t,n,r){if(!this.panel.visible)return this.reset(),0;let{position:i,rotation:a}=this.panel,o=Math.cos(a.y),s=Math.sin(a.y),c=e.x-i.x,l=e.z-i.z;return this.eye.set(o*c-s*l,e.y-i.y,s*c+o*l),this.delta.set(o*t.x-s*t.z,t.y,s*t.x+o*t.z),super.step(this.eye,this.delta,n,r,!0)}},c9=class{leaves=[];impact;hinges=[];reopen;time=0;start=0;duration=0;from=0;amount=0;target=0;solid=!1;animated=!1;endedAt;struck=-1/0;constructor(e,t,n,r){let{min:i,max:o}=e,s=o.x-i.x,c=o.z-i.z,l=Math.min(s,c),u=new L().addVectors(i,o).multiplyScalar(.5);this.reopen=t.gateCloseTime??.9;let d=t.gateLeaves?.length?t.gateLeaves:a9(e,t.courtyard);for(let e of d){let{width:t,height:i,hinge:o}=e,s=o9(e.openYaw)-Math.PI/2,c=o9(e.shutYaw)-Math.PI/2,d=(u.x-o.x)*Math.sin(c)+(u.z-o.z)*Math.cos(c),f=new u5;f.door(t,i,l);let p=f.mesh(n);p.geometry.translate(t/2,i/2,d);let m=p.geometry.attributes.position,h=t-Math.sqrt(Math.max(0,t*t-l*l))+.003;for(let e=0;e<m.count;e++){let n=t-h*Math.abs(m.getZ(e))/l;m.setX(e,Math.max(0,m.getX(e)*n/t))}p.geometry.computeBoundingBox(),p.geometry.computeBoundingSphere(),p.visible=!1,p.position.copy(o),p.rotation.y=s,p.castShadow=p.receiveShadow=!0,r?.staticBatch(p,[new s9(p)],`panel`),this.leaves.push(p),this.hinges.push({open:s,turn:a(s,c)})}this.impact=i9(Math.max(s,c),o.y-i.y,l),this.impact.position.copy(u).y=i.y,this.impact.rotation.y=s>=c?0:Math.PI/2,this.impact.visible=!1}closing(e,t=this.time){this.target!==1&&(this.animated=!0,this.swing(1,e,t))}set closed(e){if(e){if(this.solid)return;this.swing(1,0)}else{if(!this.target)return;this.swing(0,this.animated?this.reopen*this.amount:0),this.animated=!1}this.solid!==e&&(this.solid=e,this.struck=this.time,this.impact.visible=!0,this.impact.material.uniforms.opening.value=!e,this.impact.material.uniforms.age.value=0)}get shut(){return this.amount===1&&this.target===1&&!this.duration}swing(e,t,n=this.time){this.from=this.amount,this.target=e,this.start=n,!e&&this.endedAt!==void 0&&(this.endedAt=performance.now()),this.duration=Math.max(0,t),this.place(this.duration?this.from:e)}endRun(){this.endedAt??=performance.now()}update(e){if(e<this.time&&(this.start+=e-this.time,this.struck+=e-this.time),this.time=e,this.endedAt!==void 0&&!this.target&&(this.duration||this.impact.visible)&&(e+=(performance.now()-this.endedAt)/1e3),this.duration){let t=(e-this.start)/this.duration,n=G.smoothstep(t,0,1);t>=1-1e-9&&(this.duration=0),this.place(this.duration?this.from+(this.target-this.from)*n:this.target)}if(this.impact.visible){let t=Math.min(1,(e-this.struck)/.32);this.impact.material.uniforms.age.value=t,this.impact.visible=t<1}}place(e){this.amount=e;for(let t=0;t<this.hinges.length;t++){let{open:n,turn:r}=this.hinges[t];this.leaves[t].visible=!!(e||this.duration),this.leaves[t].rotation.y=n+r*e}}},l9=2*Math.PI,u9=`#29232a`,d9=`#693c2c`,f9=`#963c21`,p9=`#b8743f`,m9=`#d6913e`,h9=class{near;constructor(e){this.near=e}random=new o(7283);xyz=[];rgb=[];faces=[];colors=new Map;mark([e,t,n],r,i){let a=this.colors.get(r);a||this.colors.set(r,a=new z(r)),this.xyz.push(e,t,n);let o=255*i;return this.rgb.push(Math.min(255,Math.round(a.r*o)),Math.min(255,Math.round(a.g*o)),Math.min(255,Math.round(a.b*o)),21),this.xyz.length/3-1}face(e,t,n,r,i,a){let o=this.mark(n,e,t);this.mark(r,e,t),this.mark(i,e,t),this.faces.push(o,o+1,o+2),a&&this.faces.push(o,o+2,this.mark(a,e,t))}prism(e,t,n,r=1,i=`both`){let a=this.xyz.length/3,o=t.length;for(let s=0;s<o;s++){let c=r*(.88+s%2*.24),l=this.mark(t[s],e,c),u=this.mark(n[s],e,c),d=a+2*((s+1)%o);this.faces.push(l,d,d+1,l,d+1,u),s>0&&s<o-1&&((i===`both`||i===`base`)&&this.faces.push(a,d,l),i===`both`||i===`top`)&&this.faces.push(a+1,u,d+1)}}beam(e,t,n,r,i=r){let a=n[0]-t[0],o=n[1]-t[1],s=n[2]-t[2],c=Math.hypot(a,o,s),l=Math.hypot(a,s);if(c<1e-6)return;let u=l?s/l:1,d=l?-a/l:0,f=([e,t,n])=>{let a=(r,i)=>[e+u*r+o*d*i/c,t+l*i/c,n+d*r-o*u*i/c],s=r/2,f=i/2;return[a(-s,-f),a(s,-f),a(s,f),a(-s,f)]};this.prism(e,f(t),f(n))}disc(e,t,n,r,i,a,o,s=`both`){let c=r=>Array.from({length:o},(i,a)=>[e+n*Math.sin(l9*a/o),r,t+n*Math.cos(l9*a/o)]);this.prism(a,c(r),c(i),1,s)}get vertexCount(){return this.xyz.length/3}geometry(){let e=new W;return e.setAttribute(`position`,new I(this.xyz,3)),e.setAttribute(`color`,new pt(this.rgb,4,!0)),e.setIndex(this.faces),e}},g9=16,_9=0;function eS(){_9++}var tS=class{rows;start;end;x=0;y=0;z=0;radius=0;view=0;shadow=0;detail=0;pine=!1;onlyPines=!0;moving=!1;constructor(e,t,n){this.rows=e,this.start=t,this.end=n}include(e){let t=e.bounds.center,n=e.bounds.radius,r=Math.hypot(t.x-this.x,t.y-this.y,t.z-this.z)+.002;this.view=Math.max(this.view,r+n),this.shadow=Math.max(this.shadow,r+Math.hypot(106+n,50+n))}},nS=class extends a7{origin;extend;runs=new a7(448);plantedRuns=[];version=-1;get stale(){return this.version!==_9}singles=0;constructor(e,t){super(448),this.origin=e,this.extend=t}prepare(){let e=this.runs;if(!e.nearby.length)for(let[t,n]of this.columns)for(let[r,i]of n)for(let n=0;n<i.length;n+=g9){let a=new tS(i,n,Math.min(n+g9,i.length));this.plantedRuns.push(a),e.add(a,64*t,64*r)}for(let e of this.plantedRuns){let t=1/0,n=1/0,r=1/0,i=-1/0,a=-1/0,o=-1/0;for(let s=e.start;s<e.end;s++){let c=this.origin(e.rows[s]).elements;t=Math.min(t,c[12]),n=Math.min(n,c[13]),r=Math.min(r,c[14]),i=Math.max(i,c[12]),a=Math.max(a,c[13]),o=Math.max(o,c[14])}e.x=(t+i)/2,e.y=(n+a)/2,e.z=(r+o)/2,e.radius=Math.hypot(i-t,a-n,o-r)/2+.002,e.view=e.shadow=e.detail=0;for(let t=e.start;t<e.end;t++)this.extend(e,e.rows[t])}this.version=_9}select(e,t){return this.stale&&this.prepare(),this.runs.pick(e,t),this.singles=0,this.runs}},rS=new WeakMap;function iS(e,t){let n=rS.get(e);n||rS.set(e,n={start:0,count:0}),n.start=0,n.count=t*e.itemSize,e.clearUpdateRanges(),e.updateRanges.push(n),e.needsUpdate=!0}var aS=.01,oS=1-1e-8;function sS(e,t,{tail:n=0,moving:r=[],least:i=aS}={}){let a=e.index,o=e.attributes.position;if(!a)return;let s=a.array,c=s.slice(),l=s.length-n,u=new L().copy(t).normalize(),d=new L,f=new L,p=new L,m=e=>r.some(([t,n])=>e>=t&&e<n),h=0;for(let e=0;e<l;e+=3){let t=s[e],n=s[e+1],r=s[e+2];d.fromBufferAttribute(o,t),f.fromBufferAttribute(o,n).sub(d),p.fromBufferAttribute(o,r).sub(d),f.cross(p),f.dot(u)>i*f.length()&&!m(t)&&!m(n)&&!m(r)||(c[h++]=t,c[h++]=n,c[h++]=r)}if(h!==l)return c.set(s.subarray(l),h),new H(c.slice(0,h+n),1)}function cS(e,t,n){if(!t)return;let{x:r,y:i,z:a}=new L().copy(n).normalize(),o=null;e.onBeforeShadow=(e,n,s,c,l,u)=>{let d=c.matrixWorld.elements;u.side!==1||!c.isOrthographicCamera||d[8]*r+d[9]*i+d[10]*a<oS||(o=l.index,l.index=t)},e.onAfterShadow=(e,t,n,r,i)=>{o&&=(i.index=o,null)}}var lS=class{collidable;box;bounds;transform;bamboo;legacyBox;visible=!0;active=!0;plateau=!1;bark=0;get batch(){return this.bamboo?this.legacyBox?2:1:this.forked?3:0}frost=!1;forked=!1;profile=0;soil=0;sightline=!1;seed=0;climbable;detailDistanceSq;releaseDistanceSq;detailed=!1;get top(){return this.transform.elements[13]+this.transform.elements[5]}elbow=new L;silhouette;grow(e,t,n,r,i){let{min:a,max:o}=this.box;if(this.seed=e,this.plateau=i===`plateau-wood`,this.climbable)return;if(this.collidable&&o.y-t>1.802){if(!this.forked||this.bark!==2||i!==`sakura-trail`&&i!==`sakura-wall`||Math.abs(o.y-t-2.2)>.002)return;this.sightline=!0}this.profile=1+mr(e),this.forked||this.transform.multiply(new m().makeRotationY(n));let s=this.transform.elements,c=this.forked?Math.max(this.sightline?2.55:2.49,2.61*r)+(this.profile===3?0:.16):this.bark===2?3.5:Math.max(2.21,(this.bark===3?3.16:3.48)*r);if(s[5]=t-a.y+c,this.soil=(t-a.y)/s[5],this.forked){let e=fS(this.profile);this.elbow.set(s[0]*e,0,s[2]*e),this.silhouette=this.transform.clone();let t=this.silhouette.elements;t[4]=this.elbow.x/(1-this.soil),t[6]=this.elbow.z/(1-this.soil),t[12]-=t[4]*this.soil,t[14]-=t[6]*this.soil}eS(),this.bounds.expandByPoint(new L((a.x+o.x)/2,this.top,(a.z+o.z)/2).add(this.elbow))}fork(e){this.forked=!0,this.transform.multiply(new m().makeRotationY(e))}constructor(e,t=!1){this.collidable=t,this.box=new gn(new L().copy(e.box.min),new L().copy(e.box.max)),this.bounds=this.box.getBoundingSphere(new mt),this.bamboo=e.material===`bamboo`,this.climbable=!!e.climbable;let n=this.box.getSize(new L),r=this.bounds.center;e.shape===`cylinder`&&(n.x=n.z=Math.min(n.x,n.z)),this.transform=new m().makeScale(n.x,n.y,n.z).setPosition(r.x,e.box.min.y,r.z),this.silhouette=this.transform;let i=this.bamboo?lg()&&ug(r.x,r.z)?12:28:Math.max(28,224*Math.max(n.x,n.z));this.detailDistanceSq=i*i,this.releaseDistanceSq=this.bamboo?this.detailDistanceSq:(i+1)**2,this.legacyBox=this.bamboo&&e.shape!==`cylinder`&&Math.max(n.x,n.z)>.251}},uS=new L(0,1,0);function dS(e,t,n,r=0){let i=e.center,a=e.radius+r,o=i.x-t.x,s=i.y-t.y,c=i.z-t.z,l=o*n.x+s*n.y+c*n.z;return Math.abs(l)<=105+a&&o*o+s*s+c*c-l*l<=(49+a)*(49+a)}function fS(e){return e===2?1.48:e===3?-.7:.34}function pS(e,t,n,r){let i=e===2,a=e===3,o=Math.max(0,-t),s=Math.sin(5*n+3*o)*.6+Math.sin(8*n-6*o)*.4,c=Math.max(0,Math.cos(5*n+1.5*o))**4;if(t>=0){let e=1-G.smoothstep(t,0,.45),o=G.smoothstep(t,1.5,gr),l=.995+.005*s+e*(.54*c-.16)-o*.22,u=.004*Math.sin(t*4.2)+(r?0:o*(i?-.11:a?-.08:.07))+l*Math.cos(n),d=l*Math.sin(n),f=.5/Math.max(1,Math.hypot(u,d));return[f*u,f*d]}let l=Math.sin(o*Math.PI),u=.76-(r?.18:a?.29:.36)*o+.042*s+(a?.09:.045)*l,d=i?-.19*Math.sin(6.4*o):a?-.09*Math.sin(5*o):.02;return[(r?l*d*.62:fS(e)*G.smoothstep(o,0,1)+l*d)+.5*u*Math.cos(n),.5*u*Math.sin(n)+l*(r?.05:.12)*Math.cos(6*o)]}var mS=24;function hS(e=!1){let t=[],n=[],r=[],i=mS,a=[],o=[],s=[0,.085,.14,.2,.27,.35,.46,.57,.68,.79,.88,.95,1],c=[0,0,.19,.48,.94,1.5,gr,-.16,-.34,-.52,-.72,-.88,-1];e||s.push(1.035,1.065,1.1,1.14);for(let[l,u]of s.entries()){let s=Math.min(1,u),d=(u-s)/.14;for(let f=0;f<i;f++){let p=2*Math.PI*f/i+.28*Math.sin(s*5),m=Math.sin(6*p+5*s)*.5+Math.cos(9*p-11*s)*.5,h=.019*m+.018*Math.sin(p+9*s),g=(1-G.smoothstep(s,.19,.52))*(.034+.048*Math.max(0,Math.sin(6*p+2*s))**4),_=.036*Math.sin(p+.49)*Math.sin(7.5*s-.7),v=(e?G.clamp(.963-.02*s+.009*m+_+g,.917,1):Math.min(1,.99-.038*s+h))*(1-.98*d),y=v*Math.cos(p)+d*.18,b=v*Math.sin(p)+d*d*.15;t.push(y*.5,u,b*.5);let x=c[l]??-1,S=l<7?2*Math.PI*f/i+.09*Math.sin(s*5):p,C=t=>d?[y*.29,b*.29]:pS(t,x,S,!e);a.push(...C(1),x),o.push(...C(2),...C(3));let w=p+.12*Math.sin(6*p+5*s);n.push(Math.round(127.5*(1+Math.cos(w))),Math.round(127.5*(1+Math.sin(w))),72,6);let T=l*i+f,E=l*i+(f+1)%i;l&&r.push(T-i,T,E-i,E-i,T,E)}}let l=t.length/3,u=l+1,d=l-i;t.push(0,0,0,e?0:.09,s.at(-1),e?0:.075);let f=t=>e?[fS(t),0]:[.18*.29,.0435];a.push(0,0,0,...f(1),-1),o.push(0,0,0,0,...f(2),...f(3)),n.push(128,128,72,6,128,128,72,6);for(let e=0;e<i;e++){let t=(e+1)%i;r.push(l,e,t,u,d+t,d+e)}let p=new W;return p.setAttribute(`position`,new I(t,3)),p.setAttribute(`straight`,new I(a,3)),p.setAttribute(`forks`,new I(o,4)),p.setAttribute(`color`,new pt(n,4,!0)),p.setIndex(r)}function gS(e){let t=new W,n=[];for(let n in e.attributes)t.setAttribute(n,e.attributes[n]);let r=[0,1,3,5,6,7,8,9,10,11,12,16],i=e.attributes.position.count-2,a=i+1,o=i-mS,s=mS/8;for(let e=0;e<mS;e+=s){let t=(e+s)%mS;for(let i=1;i<r.length;i++){let a=r[i-1]*mS,o=r[i]*mS;n.push(a+e,o+e,a+t,a+t,o+e,o+t)}n.push(i,e,t,a,o+t,o+e)}return t.setIndex(n)}var _S=6,eC=[0,1,5,6,7,8,9,10,12];function tC(e){let t=new W,n=[],r=_S,i=mS/r,a=eC.flatMap(e=>Array.from({length:r},(t,n)=>e*mS+n*i));for(let n in e.attributes){let r=e.attributes[n],i=r.itemSize,o=new H(new r.array.constructor(a.length*i),i,r.normalized);for(let[e,t]of a.entries())for(let n=0;n<i;n++)o.array[e*i+n]=r.array[t*i+n];t.setAttribute(n,o)}for(let[n,a,o]of[[`position`,0,2],[`straight`,0,1],[`forks`,0,1],[`forks`,2,3]]){let s=e.attributes[n],c=t.attributes[n];for(let[e,t]of eC.entries()){let n=Array.from({length:mS},(e,n)=>new sr(s.getComponent(t*mS+n,a),s.getComponent(t*mS+n,o))),l=n.reduce((e,t)=>e.add(t),new sr).divideScalar(mS);for(let e of n)e.sub(l);let u=0;for(let e=0;e<96;e++){let t=e*Math.PI/48,r=Math.cos(t),i=Math.sin(t);u+=Math.max(...n.map(e=>e.x*r+e.y*i))/96}let d=u*Math.PI/(r*Math.sin(Math.PI/r));for(let t=0;t<r;t++){let s=n[t*i].setLength(d).add(l);c.setComponent(e*r+t,a,s.x),c.setComponent(e*r+t,o,s.y)}}}for(let e=1;e<eC.length;e++)for(let t=0;t<r;t++){let i=(e-1)*r,a=e*r,o=(t+1)%r;n.push(i+t,a+t,i+o,i+o,a+t,a+o)}let o=(eC.length-1)*r;for(let e=1;e<5;e++)n.push(0,e,e+1,o,o+e+1,o+e);return t.setIndex(n)}function nC(e){let t=new u5,n=.2,r=n/2;t.solid({id:73,material:`bamboo`,tag:`trunk`,box:{min:{x:-.1,y:0,z:-.1},max:{x:r,y:6,z:r}}});let i=t.geometry().scale(1/n,1/6,1/n);if(m7(i),e){let e=i.attributes.position;for(let t=0;t<e.count;t++){let n=e.getX(t),r=e.getZ(t),i=.5/Math.max(Math.abs(n),Math.abs(r)),a=Math.abs(Math.abs(n)-Math.abs(r))<.001?.974:1;e.setXYZ(t,n*i*a,e.getY(t),r*i*a)}}return i}function rC(e){let t=new W,n=[];for(let n in e.attributes)t.setAttribute(n,e.attributes[n]);let r=t.attributes.position,i=[];for(let e=0;e<r.count;e+=16)[0,10,25,45,51,100].includes(Math.round(r.getY(e)*100))&&i.push(e);let a=i.at(-1);for(let e=0;e<16;e+=2){let t=(e+2)%16;for(let r=1;r<i.length;r++){let a=i[r-1],o=i[r];n.push(a+e,o+e,a+t,a+t,o+e,o+t)}e>0&&t>0&&n.push(a,a+t,a+e,0,e,t)}return t.setIndex(n)}var iC=class{range=new nS(e=>e.transform,(e,t)=>{e.include(t);let{min:n,max:r}=t.box,i=Math.max(Math.abs(n.x-e.x),Math.abs(r.x-e.x)),a=Math.max(Math.abs(n.y-e.y),Math.abs(r.y-e.y)),o=Math.max(Math.abs(n.z-e.z),Math.abs(r.z-e.z));e.detail=Math.max(e.detail,Math.hypot(i,a,o)+Math.sqrt(t.releaseDistanceSq)+.002)});meshes=[];bark=[];proxies=[];slots=[];direction;constructor(e,t,n){for(let t of e)this.range.add(t,t.transform.elements[12],t.transform.elements[14]);this.direction=n.clone().normalize();for(let n of[0,1,2,3]){let r=n===1||n===2,i=e.filter(e=>e.batch===n).length;if(!i)continue;let a=r?nC(n===2):hS(n===3),o=r?rC(a):n===3?tC(a):gS(a),s=r&&e.some(e=>e.batch===n&&e.frost);for(let e of[!0,!1]){let c=new le(e?a:o,t,i);c.name=`${r?`canes`:n===3?`hardwood`:`bark`}-${e?`near`:`far`}`,(!r||s)&&(c.instanceColor=new rt(new Float32Array(i*3),3).setUsage(ee)),c.castShadow=!1,c.receiveShadow=!0,c.renderOrder=-1,this.bark[n*2+Number(!e)]=c,this.slots[n*2+Number(!e)]=Array(i),this.meshes.push(c)}let c=r?o:new pe(.47,.5,1,8).translate(0,.5,0);r||c.deleteAttribute(`normal`);let l=new le(c,new ge,i);l.name=r?`canes-shadow`:`stem-shadow`,r?l.customDepthMaterial=g7():this.direction.y>.01&&cS(l,sS(c,uS,{least:.999}),this.direction),l.layers.set(30),l.castShadow=!0,this.proxies[n]=l,this.meshes.push(l)}for(let e of this.meshes)e.instanceMatrix.setUsage(ee),e.frustumCulled=!1,e.count=0}append(e,t){let n=e.batch*2+ +!t,r=this.bark[n],i=r.count++,a=this.slots[n],o=r.instanceColor,s=r.instanceMatrix.array,c=e.transform.elements,l=i*16;a[i]===e&&(!e.bamboo||Object.is(s[l+4],Math.fround(c[4]))&&Object.is(s[l+6],Math.fround(c[6])))||(a[i]=e,r.setMatrixAt(i,e.transform)),o&&o.setXYZ(i,e.bark,0-e.profile,e.frost?1:e.sightline?-1-e.soil:e.soil)}update(e,t){let n=i7(e,t);if(this.range.stale)for(let e=0;e<this.slots.length;e++)this.slots[e]?.fill(void 0);let r=this.range.select(e,n),i=this.meshes,a=this.direction,o=e.x,s=e.y,c=e.z;for(let e=0;e<i.length;e++)i[e].count=0;for(let t=0;t<r.count;t++){let i=r.nearby[t],l=i.rows,u=Math.sqrt((i.x-o)**2+(i.z-c)**2);if(!n&&u-i.radius>448)continue;let d=Math.sqrt(u*u+(i.y-s)**2);if((n||u+i.radius<448)&&d>i.shadow&&d>i.detail)for(let e=i.start;e<i.end;e++){let t=l[e];t.active&&t.visible&&(t.detailed=!1,this.append(t,!1))}else{this.range.singles+=i.end-i.start;for(let t=i.start;t<i.end;t++){let r=l[t];if(!r.active)continue;let i=r.transform.elements;if(!n&&(i[12]-o)**2+(i[14]-c)**2>448**2)continue;let u=r.batch;if(r.visible){let e=r.box.min,t=r.box.max,n=Math.max(0,e.x-o,o-t.x),i=Math.max(0,e.y-s,s-t.y),a=Math.max(0,e.z-c,c-t.z),l=r.detailed?r.releaseDistanceSq:r.detailDistanceSq;r.detailed=n*n+i*i+a*a<=l,this.append(r,r.detailed)}if(!r.plateau&&dS(r.bounds,e,a)){let e=this.proxies[u];e.setMatrixAt(e.count++,r.silhouette)}}}}for(let e=0;e<i.length;e++){let t=i[e];t.visible=t.count>0,t.visible&&(iS(t.instanceMatrix,t.count),t.instanceColor&&iS(t.instanceColor,t.count))}}};function aC(e,t,n=!1,r=n){let i=new o(e),a=i.range(0,Math.PI*2),s=[],c=[],l=[],u=[],d=[],f=[],p=[],m=new L(0,1,0),h=e=>new L(Math.cos(e),0,Math.sin(e));function g(e,t,n){let r=new W().setIndex(n);return r.setAttribute(`position`,new I(e,3)),r.setAttribute(`uv`,new I(t,2)),r.computeVertexNormals(),r.computeBoundingSphere(),r}return{rng:i,turn:a,up:m,radial:h,stroke:function(e,t,n=!1){r||(e=new fn(e).getPoints((e.length-1)*3));let i=e.at(-1).clone().sub(e[0]).normalize(),o=i.cross(Math.abs(i.y)>.94?h(a):m).normalize();for(let r=0;r<e.length;r++){let i=n&&r===0?m:e[Math.min(e.length-1,r+1)].clone().sub(e[Math.max(0,r-1)]).normalize(),a=i.clone().cross(o).normalize(),u=a.clone().cross(i),d=r/(e.length-1),f=t*(1-.89*d),p=s.length/3;for(let t=0;t<6;t++){let n=t*Math.PI/3,i=e[r].clone().addScaledVector(u,f*Math.cos(n)).addScaledVector(a,f*Math.sin(n));s.push(i.x,i.y,i.z),c.push(t/6,d);let o=p+t,m=p+(t+1)%6;r&&l.push(o-6,m-6,o,o,m-6,m)}}},tuft:function(e,r,a,o,s=1,c=!1){let l=h(r),g=h(r+Math.PI/2),_=i.range(-.075,.075);for(let r=0;r<o;r++){let o=i.range(0,6.283),v=i.range(-1,1),y=Math.sqrt(1-v*v)*Math.cbrt(i.next()),b=y*Math.cos(o),x=y*Math.sin(o),S=e.clone().addScaledVector(l,a*b).addScaledVector(g,a*x*.81);S.y+=a*(.79*v+.18*b)*s;let C=c?Math.min(.048,a*.74)*i.range(.6,1):a*i.range(.36,.71)*(t?1:n?2.16:1.19),w=h(i.range(0,6.283)).multiplyScalar(C),T=w.clone().cross(m).applyAxisAngle(w.clone().normalize(),i.range(-1.57,1.57));if(n&&r%5)continue;let E=r*2.4,D=w.clone().cross(T).normalize();w.applyAxisAngle(D,E),T.applyAxisAngle(D,E),c&&T.multiplyScalar(i.range(.54,.94));let O=u.length/3;for(let t=0;t<4;t++){let n=t%2,r=t>>1,o=S.clone().addScaledVector(w,n-.5).addScaledVector(T,r-.5);c&&o.addScaledVector(w,i.range(-.15,.15)),u.push(o.x,o.y,o.z),d.push(n,r),f.push(.51+_+.55*(o.y-e.y)/(a*s)+.11*b)}p.push(O,O+1,O+2,O+2,O+1,O+3)}},wood:s,finish:function(){let e=g(u,d,p);return e.setAttribute(`sprayLight`,new I(f,1)),{leaf:e,branch:g(s,c,l)}}}}function oC(e,t,n=!1,r=n){let{rng:i,turn:a,up:o,radial:s,stroke:c,tuft:l,wood:u,finish:d}=aC(e,t,n,r),f=[new L(0,.405,0)];for(let e=1;e<=6;e++){let t=s(a+.37*e).multiplyScalar(.034*Math.sin(1.38*e)+.009*e);t.y=.405+e*.084,f.push(t)}c(f,.0165,!0);for(let e=0;e<5;e++){let t=a+e*2.4+i.range(-.32,.32),r=s(t),u=s(t+1.57),d=f[1+Math.floor(e*.75)],p=i.range(.158,.232)*(1-.082*e),m=r.clone().multiplyScalar(p);m.y=.662+.041*e+i.range(-.026,.026);let h=d.clone().lerp(m,.31).addScaledVector(u,.031).addScaledVector(o,.022),g=d.clone().lerp(m,.71).addScaledVector(u,-.016).addScaledVector(o,-.021);c([d,h,g,m],.009-9e-4*e);let _=g.clone().addScaledVector(u,i.range(.065,.098)).addScaledVector(o,.053);c(n?[g,_]:[g,g.clone().lerp(_,.47).addScaledVector(r,.018),_],.004),l(m,t,i.range(.073,.094),78),l(_,t+1.1,i.range(.045,.063),39)}l(f[6],a,.098,105);for(let e=0;e<u.length;e+=3){let t=G.clamp((u[e+1]-.405)/.151,0,1),n=.009*Math.sin(t*Math.PI)**2,r=.55+.45*G.smoothstep(t,0,.41);u[e]=u[e]*r+Math.cos(a)*n,u[e+2]=u[e+2]*r+Math.sin(a)*n}return d()}var sC=.25;function cC(e,t,n){let{rng:r,turn:i,up:a,radial:o,stroke:s,tuft:c,finish:l}=aC(e,!0);function u(e,t,r,i,a,o){e.y>.1&&n?.push(new p(e.x,e.y,e.z,.8*r)),c(e,t,r,i,a,o)}let d=new L(0,sC,0),f=o(i).multiplyScalar(.035);f.y=.36;let m=o(i+1).multiplyScalar(.068);m.y=.565+e%3*.035,s([d,f,m],.022,!0);let h=t?9:7;for(let e=0;e<h+5;e++){let n=e<h,c=i+e*2*Math.PI/(n?h:5)+r.range(-.16,.16),l=o(c),p=o(c+Math.PI/2),m=!t&&l.z>.05,g=n?r.range(.16,.227)*(t?1.1:1):r.range(.095,.161),_=l.clone().multiplyScalar(g);_.y=(n?m?.383:t?.282:.315:.468)+r.range(-.022,.045);let v=n?d:f;s([v,v.clone().lerp(_,.43).addScaledVector(p,.026).addScaledVector(a,.044),_],n?.014:.009),u(_,c,r.range(.085,.104)*(t?1.1:1),n?91:73,1,!0),n&&u(_.clone().addScaledVector(p,.059).addScaledVector(a,m?.014:t?-.093:-.072),c+.82,t?.079:.064,56,.94,!0)}u(m,i,.114,106,1,!0);for(let e of[-1,1]){let n=new L(e*r.range(.096,.146),r.range(.023,.046),r.range(-.043,.015)),i=r.range(-.24,.24);u(n,i,r.range(.083,.116),83,r.range(.38,.56),!0);let a=n.clone().add(new L(.055*e,.034,-.033));u(a,i+.6,r.range(.052,.081),51,.72,!0),t&&(a.add(new L(-.092*e,.031,-.033)),u(a,i-.6,.104,85,.91,!0))}return l()}var lC=({x:e,z:t})=>e>=76&&e<=124&&t>=418&&t<505;function uC(e=!1,t=!1,n){let r=new o(721),i=new Uint8Array(1048576),a=t&&!e?n:void 0,s=a?void 0:ph(104),c=Float32Array.from({length:1080},()=>r.range(-.09,.09));if(!e&&s)for(let e=0;e<512;e++)for(let t=0;t<512;t++){let n=(t-304)/208,r=(e-256)/256,a=Math.atan2(r,n),o=Math.floor((a/Math.PI+1)*539),l=s(t,e),u=s(3*t,3*e),d=.645-Math.hypot(n,r)+.22*l+.09*u+c[o]+.065*Math.sin(11*a)+.024*Math.sin(37*a),f=Math.max(0,u+.6*l-.2),p=G.smoothstep(d-.27*f,-.11,.18),m=G.clamp(1-.96*d+.63*l+.32*u,.09,1),h=(t+e*512)*4;i[h]=i[h+1]=i[h+2]=255*m,i[h+3]=255*p,t<64?i.fill(255,h,h+4):i[h+3]*=1-G.smoothstep(Math.max(Math.abs(n),Math.abs(r)),.85,.99)}if(t){let e=a??i.slice();i.fill(0);for(let e=0;e<512;e++)i.fill(255,e*2048,e*2048+256);for(let t=0;t<15;t++){let n=t*2.4,a=.66*Math.sqrt(t/14),o=r.range(.54,1),s=Math.cos(n),c=Math.sin(n),l=Math.round(304+208*a*Math.cos(n)),u=Math.round(256+256*a*Math.sin(n));for(let t=-84;t<=84;t++)for(let n=-68;n<=68;n++){let r=4*((256+3*t)*512+304+3*n),a=4*((u+t)*512+l+n),d=e[r+3];if(!d)continue;let f=n*c-t*s,p=e[r]*o*(Math.abs(f)<2?.24:f<0?.61:1)*G.smoothstep(d,50,232);i[a]=p,i[a+1]=p*o,i[a+2]=p*.74,i[a+3]=Math.max(i[a+3],d)}}}if(e&&s){for(let e=0;e<512;e++)i.fill(255,e*2048,e*2048+256);for(let e=0;e<167;e++){let e=r.range(0,6.28),t=r.range(.03,.91),n=304+Math.cos(e)*t*184,a=256+Math.sin(e)*t*228,o=r.range(6,53)*(1.2-t*.81),c=r.range(.62,1);for(let e=Math.floor(a-o);e<=a+o;e++)for(let t=Math.floor(n-o);t<=n+o;t++){let r=((t-n)**2+(e-a)**2)/(o*o),l=s(t*3,e*3),u=G.smoothstep(.86-r+l*.18,0,.58);if(u<=0)continue;let d=4*(t+e*512),f=.93-.41*r+.22*l;i[d]=255*c,i[d+1]=i[d+2]=Math.min(255,255*c*f),i[d+3]=Math.max(i[d+3],u*255)}}}let l=new me(i,512,512);return l.generateMipmaps=!0,l.magFilter=_t,l.minFilter=ln,l.needsUpdate=!0,l}export{t4 as $,ch as $t,i7 as A,dg as At,ub as B,_h as Bt,c9 as C,l_ as Ct,p7 as D,i_ as Dt,f7 as E,s_ as Et,t8 as F,pg as Ft,nb as G,rg as Gt,sb as H,og as Ht,o5 as I,hg as It,g6 as J,eg as Jt,eb as K,ng as Kt,c5 as L,mg as Lt,m5 as M,ug as Mt,u5 as N,fg as Nt,a7 as O,n_ as Ot,n8 as P,lg as Pt,l4 as Q,ph as Qt,s5 as R,ig as Rt,s9 as S,p_ as St,h7 as T,a_ as Tt,ob as U,sg as Ut,cb as V,hh as Vt,ab as W,gh as Wt,p3 as X,uh as Xt,h6 as Y,dh as Yt,u4 as Z,mh as Zt,m9 as _,q as _n,d1 as _t,aC as a,ih as an,_y as at,u9 as b,h_ as bt,iC as c,am as cn,uv as ct,sS as d,lp as dn,r0 as dt,fh as en,n4 as et,iS as f,cp as fn,h1 as ft,p9 as g,op as gn,u1 as gt,h9 as h,ap as hn,r1 as ht,sC as i,J as in,u2 as it,n7 as j,gg as jt,r7 as k,r_ as kt,dS as l,hp as ln,_0 as lt,eS as m,ip as mn,f1 as mt,lC as n,oh as nn,a4 as nt,oC as o,_m as on,fy as ot,nS as p,up as pn,m1 as pt,_6 as q,tg as qt,cC as r,ah as rn,i4 as rt,lS as s,om as sn,fv as st,uC as t,sh as tn,r4 as tt,cS as u,sp as un,l0 as ut,f9 as v,rp as vn,o1 as vt,r9 as w,c_ as wt,l9 as x,u_ as xt,d9 as y,g_ as yt,r8 as z,cg as zt};