import * as T from 'three';
import { lightWash } from '../look/wash';
import type { BarredGate, GameEvents } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { Box3 } from '../../core/math';

// Local X spans the opening; +Z faces the clearing court. The four shapes
// are all cut from a single instanced cube in the vertex shader.
const timber=0, spike=1, stud=2, badge=3, chain=4;
const ink='#211c25', steel='#48515b', iron='#30323e', cedar='#863b28',
  red='#c0311d', gold='#d49344', umber='#512924', wood='#ab6640';
const sides=[-1,1];
// The garden's great portcullis. With the garden off no gate matches, and
// the batch keeps the plain shader source and takes no notice of a shutting.
const greatGrille=(g:BarredGate)=>g.look==='portcullis' && !!g.keepers && g.only?.length===3;
// It opens and falls by the game's word, however many keepers the season names (the level has three, spring's battle enters its own four).
const fallingGrille=(g:BarredGate)=>g.look==='portcullis' && !!g.keepers && !!g.only?.length;

export function barFrame({min,max}:Box3, court:Box3) {
  const dx=max.x-min.x, dz=max.z-min.z, x=(max.x+min.x)/2, z=(max.z+min.z)/2;
  const axis=dx>=dz?'z':'x';
  const sign=court.min[axis]+court.max[axis]<min[axis]+max[axis]?-1:1;
  return { x,y:min.y,z, nx:axis==='x'?sign:0, nz:axis==='z'?sign:0,
    w:Math.max(dx,dz), h:max.y-min.y, d:Math.min(dx,dz) };
}

// A doorway normally has a single slab. The yard supplies a collision box
// per leaf instead. Share one frame and centre seal only for matching halves;
// disjoint doors that open on the same event keep their own frames.
function openings({look,bar}:BarredGate):readonly Box3[] {
  if(look!=='doors'||bar.length!==2) return bar;
  const [a,b]=bar;
  if(a.min.y!==b.min.y||a.max.y!==b.max.y) return bar;
  const span=a.max.x-a.min.x>=a.max.z-a.min.z?'x':'z', depth=span==='x'?'z':'x';
  if(a.min[depth]!==b.min[depth]||a.max[depth]!==b.max[depth]) return bar;
  const [lo,hi]=a.min[span]<b.min[span]?[a,b]:[b,a];
  if(lo.max[span]!==hi.min[span]||Math.abs(lo.max[span]-(lo.min[span]+hi.max[span])*.5)>.001) return bar;
  return [{min:lo.min,max:hi.max}];
}

// One draw for the whole palace. The only upload when a court clears is
// that gate's interval in the instance clock, including every box it owns.
class Bars {
  private anchors:number[]=[];
  private colors:number[]=[];
  private frame:number[]=[];
  private local:number[]=[];
  private sizes:number[]=[];
  get count() { return this.local.length/4; }
  readonly bounds=new T.Box3();
  private f!:ReturnType<typeof barFrame>;
  private mode=0;

  private part(shape:number, color:string, x:number,y:number,z:number,
               w:number,h:number,d:number, tilt=0) {
    const f=this.f, c=new T.Color(color);
    this.anchors.push(f.x,f.y,f.z,shape);
    this.local.push(x,y,z,this.mode);
    this.frame.push(f.w,f.h,f.d,f.nx+2*f.nz);
    this.sizes.push(w,h,d,shape===stud?Math.PI/4:tilt);
    this.colors.push(c.r,c.g,c.b);
  }

  private beam(c:string,x:number,y:number,z:number,w:number,h:number,d:number,angle=0) {
    this.part(timber,c,x,y,z,w,h,d,angle);
  }

  private grille(great:boolean) {
    this.mode=1;
    const {w,h,d}=this.f, bars=Math.max(5,Math.round(w/(great?.91:.34)));
    for(let i=0;i<bars;i++) {
      const x=w*((i+.5)/bars-.5);
      this.beam(great?ink:i%3?steel:iron,x,h*.5+.15,0,great?.18:.097,h-.3,d*.46);
      this.part(spike,ink,x,.25,0,great?.4:.21,.5,.25,Math.PI);
    }
    for(const y of great?[.12,.78,.94]:[.15,.43,.69,.91]) {
      this.beam(ink,0,h*y,0,w,.16,d*.65);
      for(const s of sides) for(let i=0;i<bars;i+=2)
        this.part(stud,gold,w*((i+.5)/bars-.5),h*y,d*s*.33,.10,.10,.056);
    }
    if(great) {
      // Three chains meet under the lock on the court side. Carry the same
      // lift clock and clipping plane as the ironwork, not another gate.
      for(const dir of [-1,0,1]) {
        const rise=h*.56*dir;
        this.part(chain,red,0,h*.46,d*(.46+dir*.06),Math.hypot(w,rise),.32,.025,Math.atan2(rise,w));
      }
      return;
    }
    for(const s of sides) {
      const angle=Math.atan2(h*.46,w*.94);
      for(const dir of sides) this.beam(cedar,0,h*.44,s*d*(.385+.018*dir),Math.hypot(w*.94,h*.46),.18,d*.1,angle*dir);
      this.beam(red,0,h*.44,s*d*.46,w,.25,d*.08);
    }
  }

  private doors(imperial:boolean,alarm:boolean) {
    const {w,h,d}=this.f, count=Math.max(3,Math.ceil(w/.62));
    for(const s of sides) {
      this.mode=(s<0?2:3)*(alarm?-1:1);
      const x=s*w*.25;
      this.beam(ink,x,h/2,0,w*.5,h,d*.42);
      for(let j=0;j<count;j++) this.beam(j%2?cedar:'#763324',s*w*(j+.5)/(2*count),h/2,0,w/(2*count)-.018,h,d*.53);
      for(const side of sides) {
        for(const offset of [.035,.465]) this.beam(umber,w*s*offset,h/2,d*.29*side,.13,h,d*.10);
        for(const y of [.1,.31,.65,.9]) {
          this.beam(iron,x,h*y,d*.34*side,w*.48,.12,d*.10);
          for(let j=0;j<4;j++) this.part(stud,gold,w*s*(j+.55)/8,h*y,d*.40*side,.086,.086,.046);
        }
        this.beam(imperial?gold:ink,x,h*.46,d*.39*side,w*.5,imperial?.56:.43,d*.16);
        this.beam(imperial?umber:wood,x,h*.46,d*.47*side,w*.5,.35,d*.06);
        // The crest splits down the middle with the crossbeam. Each leaf
        // owns seven gilded petals, behind the lock on both faces.
        if(imperial) for(let j=0;j<7;j++) {
          const a=s*(j+.5)*Math.PI/7;
          this.part(spike,'#fac066',Math.sin(a)*.99,h*.46+Math.cos(a)*.99,d*.53*side,.43,1.07,.08,-a);
        }
        for(const offset of [.15,.41]) {
          this.beam(iron,s*w*offset,h*.46,d*.50*side,.14,.55,.045);
          this.part(stud,gold,s*w*offset,h*.46,d*.525*side,.1,.1,.06);
        }
      }
    }
  }

  private bridge() {
    this.mode=4;
    const {w,h,d}=this.f, count=Math.ceil(h/.34);
    for(let i=0;i<count;i++) this.beam([wood,'#935333','#864628'][i%3],0,h*(i+.5)/count,0,w,h/count-.019,d*.46);
    for(const side of sides) {
      for(const x of [-.42,.42]) {
        this.beam(iron,x*w,h/2,side*d*.27,.25,h,d*.12);
        for(let i=0;i<count;i+=2) this.part(stud,gold,x*w,h*(i+.5)/count,side*d*.36,.12,.12,.085);
      }
      for(const y of [.05,.95]) this.beam(ink,0,h*y,side*d*.37,w,.21,d*.09);
      for(const s of sides) this.beam(umber,s*w*.19,h*.50,side*d*.37,Math.hypot(.39*w,.77*h),.25,d*.15,
        -s*Math.atan2(.77*h,.39*w));
    }
  }

  private stakes() {
    const {w,h,d}=this.f, count=Math.ceil(w/.38);
    this.mode=5;
    // No daylight above the broken tips: the collider reaches the soffit.
    this.beam('#322124',0,h*.5,0,w,h,d*.34);
    for(let i=0;i<5;i++) this.beam(i%2?umber:ink,0,h*(.64+.08*i),0,w,h*.078,d*.46);
    for(let i=0;i<count;i++) {
      const x=w*((i+.5)/count-.5), height=h*(.63+.26*(.5+.5*Math.sin(i*26))), tilt=.085*Math.sin(i*12.1);
      this.beam(i%3?umber:'#39292b',x,height/2,0,.28,height,d*.51,tilt);
      this.part(spike,wood,x-Math.sin(tilt)*height*.5,height+.17,0,.34,.41,d*.53,tilt);
    }
    for(const side of sides) {
      for(const i of sides) this.beam('#4e2e26',0,h*.43,d*(.33+.027*i)*side,w*.98,.29,d*.14,i*.31);
      for(const y of [.16,.44,.6]) this.beam(ink,0,h*y,d*.43*side,w,.17,d*.095);
      for(const i of sides) {
        const x=i*w*.35;
        this.beam(steel,x,h*.63,d*.42*side,.55,.19,d*.15);
        this.beam(gold,x,h*.65,d*.44*side,.59,.045,d*.14);
      }
    }
    // Overlapping, torn brush strokes on the two cups and lower beam.
    // The same cube supplies a front quad, as for the seals.
    this.mode=6;
    for(const s of sides) for(const i of [-2,-1,0,1,2]) for(let k=-2;k<=2;k++) {
      const cup=Math.abs(i)===2, height=(cup?.29:.18)*h*(1-.145*Math.abs(k));
      const x=(cup?.175:.265)*i*w+k*.126;
      this.part(badge,red,x,h*(cup?.65:.17)+height/2,s*(d*.495+.01*(3-Math.abs(k))),
        .47,height,1);
    }
  }

  add(gate:BarredGate, toll?:{bar:Box3;foot:number}) {
    for(const box of openings(gate)) {
      const keeper=toll?.bar===box;
      // The buried part must not lower the seal behind the keeper's cleavers.
      this.f=barFrame(keeper?{min:{...box.min,y:toll.foot},max:box.max}:box,gate.court);
      const {x,y,z,w,h,d}=this.f;
      const r=Math.max(w,h)+d+1;
      this.bounds.expandByPoint(new T.Vector3(x-r,y-1,z-r));
      this.bounds.expandByPoint(new T.Vector3(x+r,y+h+1,z+r));
      switch(gate.look) {
        case 'doors': this.doors('heal' in gate && !!gate.heal,!!gate.shutsAtAlarm); break;
        case 'drawbridge': this.bridge(); break;
        case 'barricade': this.stakes(); break;
        default: this.grille(greatGrille(gate));
      }
      const size=Math.min(w*.61,h*.53,2.17)*(keeper?.88:1);
      for(const s of sides) {
        this.mode=gate.shutsAtAlarm?-7:7;
        this.part(badge,ink,0,h*(keeper?.696:.46),s*(d*.55+.11),size,size,gate.look==='drawbridge'?2:1);
      }
    }
  }

  mesh(clock:T.InstancedBufferAttribute, field:T.Texture, falls:boolean) {
    const g=new T.InstancedBufferGeometry(), cube=new T.BoxGeometry();
    g.setIndex(cube.index);
    g.setAttribute('position',cube.attributes.position);
    g.setAttribute('normal',cube.attributes.normal);
    g.instanceCount=this.count;
    const attribute=(a:number[],size=4)=>new T.InstancedBufferAttribute(new Float32Array(a),size);
    g.setAttribute('anchor',attribute(this.anchors));
    g.setAttribute('wash',attribute(this.colors,3));
    g.setAttribute('frame',attribute(this.frame));
    g.setAttribute('part',attribute(this.local));
    g.setAttribute('fit',attribute(this.sizes));
    g.setAttribute('clock',clock);
    g.boundingBox=this.bounds;
    g.boundingSphere=this.bounds.getBoundingSphere(new T.Sphere());
    const mesh=new T.Mesh(g,barMaterial(field,falls));
    mesh.name='Court bars';
    return mesh;
  }
}

// A way out and the next room's way in may be separate collision records
// for the same physical pocket doors. Match cloned boxes, not IDs or order.
function alarmDoors(gates:readonly BarredGate[]) {
  const doors=new Map<number,{entry:number; exit?:number; locked:Set<number>; shutTime:number}>();
  for(const g of gates) {
    if(!g.shutsAtAlarm || g.look!=='doors' || !g.bar.length)continue;
    const box=g.bar[0];
    const exit=g.bar.length===1?gates.find(e=>e.look==='doors' && !e.shutsBehind && e.bar.length===1 &&
      (['x','y','z'] as const).every(k=>e.bar[0].min[k]===box.min[k] && e.bar[0].max[k]===box.max[k])):undefined;
    const door={entry:g.id,exit:exit?.id,locked:new Set<number>(),shutTime:g.shutTime??.9};
    if(exit) {
      door.locked.add(exit.id);
      doors.set(exit.id,door);
    }
    doors.set(g.id,door);
  }
  return doors;
}

export class CourtBars {
  readonly mesh;
  private readonly unbind?:()=>void;
  constructor(gates:readonly BarredGate[],field:T.Texture,events?:EventBus<GameEvents>,eventTime?:()=>number,
              toll?:{bar:Box3;foot:number}) {
    const kit=new Bars(), spans=new Map<number,{start:number; end:number}>();
    const doors=alarmDoors(gates);
    for(const gate of gates) {
      if(doors.get(gate.id)?.exit===gate.id)continue;
      const start=kit.count;
      kit.add(gate,toll);
      if(kit.count>start) spans.set(gate.id,{start,end:kit.count});
    }
    // (0,0) locked; (simStart,duration) lifting; (0,-1) standing open;
    // (start,-1-duration) closing: sim time for rooms, shot time for grilles.
    const clock=new T.InstancedBufferAttribute(new Float32Array(2*kit.count),2).setUsage(T.DynamicDrawUsage);
    for(const [id,door] of doors) {
      const span=spans.get(id);
      if(span && !door.locked.size)for(let i=span.start;i<span.end;i++)clock.setY(i,-1);
    }
    const falls=doors.size>0 || gates.some(fallingGrille);
    this.mesh=kit.mesh(clock,field,falls);
    if(!events) return;
    // The garden replaces G5's drawbridge with the temple portcullis. Only
    // its opening shot delays the hardware until the camera leaves the stairs.
    const temple=gates.find(g=>g.id===4 && g.look==='portcullis')?.id;
    const {anchor,part}=this.mesh.geometry.attributes;
    // A reset writes the initial state, not a reverse animation. A restored
    // lift later in the same step can then settle an already-cleared court.
    const setClock=(id:number,duration:number)=>{
      const door=doors.get(id);
      if(door) {
        if(duration===0 || duration< -1)door.locked.add(id);
        else door.locked.delete(id);
        // A reset or snapshot for one side cannot unlock the other.
        if(door.locked.size && !door.locked.has(id))return;
        if(door.exit!==undefined && door.locked.has(door.exit))duration=0;
      }
      const span=spans.get(door?.entry??id);
      if(!span) return;
      const previous=clock.getY(span.start);
      if(duration>0 ? previous>=-1 && previous!==0 : Math.fround(duration)===previous) return;
      const {now,frameTime}=this.mesh.material.uniforms;
      let start=duration< -1 && !door?frameTime.value:duration>0 || duration< -1?(eventTime?.()??now.value):0;
      // Reverse an aborted close at its current travel, including re-entry
      // during the return stroke. smoothstep(1-x) = 1-smoothstep(x).
      if(door && ((duration>0 && previous< -1) || (duration< -1 && previous>0))) {
        const seconds=(d:number)=>d>0?d:-1-d;
        const progress=T.MathUtils.clamp((start-clock.getX(span.start))/seconds(previous),0,1);
        start-=(1-progress)*seconds(duration);
      }
      const opening=id===temple && duration< -1 && previous===-1;
      for(let i=span.start;i<span.end;i++) {
        const hardware=opening && (anchor.getW(i)===chain || part.getW(i)===7);
        clock.setXY(i,start,hardware?duration-1.8:duration);
      }
      clock.addUpdateRange(span.start*2,2*(span.end-span.start));
      clock.needsUpdate=true;
    };
    const offLift=events.on('barredGate',({gateId,liftIn,restored})=>{
      setClock(gateId,!restored&&liftIn>0?liftIn:-1);
    });
    const offShut=falls?events.on('barredGateShut',({gateId,state,shutIn=0,restored})=>{
      if(state==='open') setClock(gateId,restored?-1:doors.get(gateId)?.shutTime??-1);
      else if(state==='shutting'&&!restored&&shutIn>0) setClock(gateId,-1-shutIn);
      else setClock(gateId,0);
    }):undefined;
    const offReset=events.on('worldReset',({shut})=>{
      for(const id of shut) setClock(id,0);
    });
    this.unbind=()=>{ offLift(); offShut?.(); offReset(); };
  }
  update(time:number,dt=0) {
    const {now,frameTime}=this.mesh.material.uniforms;
    now.value=time;
    frameTime.value+=dt;
  }
  // InkWorldRenderer releases the shared batch along with the other opaque meshes.
  dispose() { this.unbind?.(); }
}

// A single opaque pass, including both faces of the seal and the brush flames.
// No new program, transparent replay or shadow variant when a gate opens.
function barMaterial(field:T.Texture,falls:boolean) {
  const great=(source:string)=>falls?source:'';
  const material=new T.ShaderMaterial({
    name:'Court bars',side:T.DoubleSide, fog:true,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),now:{value:0},frameTime:{value:0},field:{value:field}},
    vertexShader:`
      #include <fog_pars_vertex>
      uniform float now${great(`,frameTime`)};
      attribute vec4 part, frame, anchor, fit;
      attribute vec3 wash;
      attribute vec2 clock;
      varying vec3 dye;
      varying vec4 mark;
      varying float margin;
      varying vec2 grain;
      void main() {
        ${great(`// A fall can finish without a second event. At the sill it must
        // already look locked, never like a cleared court's green seal.
        bool falling=clock.y< -1.;
        // Negative modes are the room doors and their seal. They freeze
        // with the battle, not the garden shot.
        `)}float t=${great(`falling?1.-smoothstep(0.,-1.-clock.y,(part.w<0.?now:frameTime)-clock.x):
          `)}clock.y<0.?1.:(clock.y>0.?smoothstep(0.,clock.y,now-clock.x):0.);
        float w=frame.x,h=frame.y,d=frame.z;
        vec2 axis=abs(frame.w)>1.5?vec2(0.,sign(frame.w)):vec2(sign(frame.w),0.);
        vec3 p=position*fit.xyz;
        if(anchor.w==1. && position.y>0.) p.xz=vec2(0.); // pointed iron, stakes and flames
        if(anchor.w==3.) { // just the front quad of each seal
          p.z=0.;
          if(normal.z<.5) p.xy=vec2(0.);
        }
        float u=cos(fit.w), v=sin(fit.w);
        mat2 rot=mat2(u,v,-v,u);
        p.xy=rot*p.xy;
        p+=part.xyz;
        dye=wash*(part.w==6.?.83+.6*position.y:.8+dot(rot*normal.xy,vec2(.18,.32)));
        grain=(part.w==4.?p.yx:p.xy)*vec2(.78,.18)+.37*p.z;
        mark=vec4(0.);
        margin=1.;${great(`
        if(anchor.w==4.) mark=vec4(position.x*fit.x,-1.,position.y,0.);`)}
        if(part.w==1.) {
          // Lift into a slot, never up through the wall-walk floor.
          p.y+=h*t;
          margin=h-p.y;
        } else if(abs(part.w)==2. || abs(part.w)==3.) {
          float s=abs(part.w)==2.?-1.:1.;
          // A flush end stile stays visible inside the 6 cm jamb trim.
          p.x+=s*(part.w<0.?w*.5-.04:w*.51)*t;
          margin=w*.5-s*p.x;
        } else if(part.w==4.) {
          // Pivot about the sill's court face, out toward the garden.
          float a=t*1.57079633;
          float y=p.y, z=p.z-d*.5;
          p.y=y*cos(a)-z*sin(a);
          p.z=d*.5+y*sin(a)+z*cos(a);
          // The causeway already has collision. Flatten the timbers to
          // the painted surface as they settle; no step above the deck.
          p.y=mix(p.y,.032-.048*z/d,smoothstep(.95,1.,t));
        } else if(part.w==5. || part.w==6.) {
          if(part.w==6.) {
            float tip=position.y+.5;
            float phase=part.x*11.+now*6.;
            p.x+=tip*.09*sin(phase);
            p.y-=tip*fit.y*(.14+.12*cos(phase)+.69*smoothstep(0.,.42,t));
            mark=vec4(position.x*2.,tip,phase,0.);
            grain=vec2(part.x*.71+position.x*.33,tip*.42-now*.28);
            margin=.42-t;
          }
          p.y-=h*t*(1.05+.22*abs(part.x)/w);
          margin=min(margin,p.y);
        } else {
          // Leave the cleared seal by the header, not on the moving leaf.
          mark=vec4(p.x,p.y-part.y,sign(p.z),fit.x);
          mark.xy*=2./mark.w;
          if(clock.y!=0.${great(` && !falling`)}) mark.w=-mark.w;
          float rise=min(1.,t*1.7);
          p.x*=1.-.32*rise;
          p.y=mix(p.y,h-.44+(mark.y-1.)*abs(mark.w)*.34,rise);
          // Follow the outside of the falling timber until the check
          // clears its leading edge, then drift back to the header.
          if(fit.z==2. && p.z>0.) p.z+=h*.74*sin(t*3.14159265);
          // Opaque ink dissolves into the paper over half a second.
          if(clock.y<0.${great(` && !falling`)}) margin=0.;
          else if(clock.y>0.) margin=1.-smoothstep(0.,.5,now-clock.x-clock.y);
        }${great(`
        if(falling && t>0. && (anchor.w==4. || abs(part.w)==7.)) margin=0.;`)}
        vec3 world=anchor.xyz+vec3(dot(p.xz,axis.yx),p.y,dot(p.xz,axis*vec2(-1.,1.)));
        vec4 mvPosition=modelViewMatrix*vec4(world,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      #include <fog_pars_fragment>
      uniform sampler2D field;
      varying vec3 dye;
      varying vec4 mark;
      varying float margin;
      varying vec2 grain;
      float stroke(vec2 p, vec2 a, vec2 b) {
        vec2 v=b-a;
        return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.));
      }
      vec3 seal(vec2 p,bool cleared) {
        vec3 rim=vec3(.03,.011,.015), brass=vec3(1.,.53,.103), paper=vec3(1.,.91,.66);
        vec2 q=abs(p);
        float edge=q.x+q.y;
        if(edge>1.) discard;
        if(edge>.94) return rim;
        if(edge>.84 || (min(q.x,q.y)<.042 && abs(max(q.x,q.y)-.645)<.042)) return brass;
        vec3 lacquer=cleared?vec3(.004,.215,.14):vec3(.92,.019,.007);
        if(edge>.75) return lacquer*.55;
        float feather=clamp(fwidth(p.y)*.6,.005,.04);
        if(cleared) {
          float line=min(stroke(p,vec2(-.39,.01),vec2(-.13,-.25)),stroke(p,vec2(-.13,-.25),vec2(.39,.27)));
          return mix(paper,lacquer,smoothstep(.071-feather,.071+feather,line));
        }
        float loop=abs(length(vec2(p.x,max(0.,p.y-.12)))-.205)-.05;
        float body=max(q.x-.30,abs(p.y+.073)-.21);
        float key=min(length(p+vec2(0.,.018))-.07,max(q.x-.036,abs(p.y+.12)-.075));
        vec3 face=mix(paper,lacquer,smoothstep(-feather,feather,min(body,max(loop,-p.y))));
        return mix(rim,face,smoothstep(-feather,feather,key));
      }
      void main() {
        if(margin<=0.) discard;
        vec3 pigment=texture2D(field,grain).rgb;
        vec3 rgb=dye*(.66+.86*pigment.r-.24*pigment.b)+vec3(.032,.024,.014)*pigment.b;
        if(mark.w!=0.) {
          if((mark.z>0.)!=gl_FrontFacing) discard;
          if(margin<1. && pigment.g>margin) discard;
          rgb=seal(vec2(mark.x*mark.z,mark.y),mark.w<0.);
        }${great(` else if(mark.y<0.) {
          // Alternating face-on and edge-on lacquered links in the existing
          // opaque draw. A narrow bronze shoulder catches the stair light.
          vec2 p=vec2(fract(mark.x/.48+.5)-.5,mark.z);
          float ring=length(vec2(max(0.,abs(p.x)-.22),p.y*.65));
          bool bar=abs(p.x)>.25 && abs(p.y)<.14;
          if(!bar && (ring>.307 || ring<.128)) discard;
          rgb=bar?vec3(.29,.029,.008):mix(vec3(.7,.026,.006),vec3(1.,.48,.08),smoothstep(.22,.46,p.y));
        }`)} else if(mark.y>0.) {
          // Campfire's curling bristles and hot cores, cut by the field's
          // dry grain rather than replaying a second transparent pass.
          float t=mark.y;
          float edge=abs(mark.x+.57*t*sin(mark.z-5.*t));
          if(edge+.53*(.51-pigment.g)>.94*(1.-t*t)) discard;
          float heat=clamp(1.-t+.22*pigment.g-.34*edge,0.,1.);
          rgb=mix(vec3(.57,.024,.008),vec3(1.,.26,.021),smoothstep(.12,.58,heat));
          rgb=mix(rgb,vec3(1.,.82,.32),smoothstep(.6,1.,heat));
        }
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  lightWash(material,'gate');
  return material;
}
