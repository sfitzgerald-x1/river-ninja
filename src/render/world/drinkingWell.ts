import * as T from 'three';
import type { BattleView, Decor, GameEvents, Level } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { Forms } from './forms';
import seal from './gateSeal.glsl?raw';

// Same event clock and hand-off as VFX's WellLights. No light in this renderer.
const UNCOVER=1.2;
const oak='#764533', pine='#9b623e', ink='#30282a', iron='#34363d', copper='#b17a41';
const stone=['#9c9a91','#83847e','#a8a494','#767779','#96988d','#8a8983','#9a958b'];

// Local +Z is the face of the well. No base across the opening: the water
// sits below the inner rim, with a clear centre for the column of light.
class WellPieces extends Forms {
  private course(n:number,y:number,h:number,outer:number,inner:number,row:number) {
    const angle=Math.PI*2/n;
    const g=new T.BoxGeometry(), p=g.attributes.position;
    for(let i=0;i<p.count;i++) {
      const radius=p.getZ(i)>0?outer:inner, a=Math.sign(p.getX(i))*(angle/2-.006);
      p.setXYZ(i,radius*Math.sin(a),p.getY(i),radius*Math.cos(a));
    }
    for(let j=0;j<n;j++) {
      this.yaw=(j+.5*(row%2))*angle;
      this.add(g,stone[(row*3+j*5)%stone.length],0,y,0,1,h,1);
    }
    g.dispose(); this.yaw=0;
  }
  head() {
    const cylinder=new T.CylinderGeometry(.5,.5,1,16), water=new T.CylinderGeometry(.5,.5,1,40);
    this.add(water,'#22262e',0,-.08,0,2.04,1,2.04);
    water.dispose();
    this.course(13,-.184,.81,1.12,.78,0);
    this.course(13,.358,.25,1.09,.78,1);
    this.course(13,.62,.25,1.09,.78,2);
    this.course(16,.89,.32,1.15,.79,3);
    for(const s of [-1,1]) {
      const x=s*.975;
      this.box(oak,x,1.7,0,.176,1.74,.185);
      this.box(ink,x,1.036,0,.208,.185,.216);
      for(const y of [1.125,1.96,2.27]) this.box(copper,x,y,0,.198,.035,.209);
      for(const end of [-1,1]) this.box(oak,x,2.405,.39*end,.16,.15,.96);
      this.box(pine,.786*s,2.243,0,.14,.67,.145,s*-.74);
      this.box(ink,x,2.5,0,.27,.08,2.08);
    }
    this.box(ink,0,2.49,0,2.74,.15,.21);
    this.add(cylinder,oak,0,2.072,0,.236,2.46,.236,Math.PI/2);
    for(let i=0;i<9;i++) this.add(cylinder,i%2?'#a47c4c':'#b49162',.351+i*.049,2.072,0,.302,.046,.302,Math.PI/2);
    // Double bridle to the two sides of the bucket. Keep the seal clear.
    for(const side of [-1,1]) this.box('#b49162',.648+side*.094,1.875,.139,.034,.408,.034,side*.19);
    this.add(cylinder,pine,.648,1.535,.117,.335,.362,.335);
    for(const y of [1.385,1.66]) this.add(cylinder,iron,.648,y,.117,.353,.044,.353);
    this.add(cylinder,ink,.648,1.717,.117,.274,.012,.274);
    // Swept tiles: the pitch softens toward the drip line and curls up at
    // the gable ends. The thin black fascia under each row hides the joints.
    for(const side of [-1,1]) {
      const pitch=(u:number)=>3.48-.996*(1.32*u-.32*u*u);
      for(let i=0;i<7;i++) {
        const u=i/7,v=(i+1)/7,dx=(v-u)*1.45,dy=pitch(v)-pitch(u);
        const tilt=side*Math.atan2(dy,dx),x=side*(u+v)*.725,y=(pitch(u)+pitch(v))/2;
        const w=Math.hypot(dx,dy)+.017;
        this.box(ink,x,y-.065,0,w,.099,2.32,tilt);
        for(let j=-7;j<=7;j++) {
          const lift=.135*(j/7)**4*v*v;
          this.box((j+i)%3?'#475360':'#515d68',x,y+lift,j*.16,w,.082,.158,tilt);
          this.add(cylinder,'#303e49',x,y+.049+lift,j*.16+.075,.070,w+.007,.070,tilt+Math.PI/2);
        }
        for(const end of [-1,1]) this.box(oak,x,y-.048+.066*v*v,end*1.203,w,.17+.12*v*v,.078,tilt);
      }
    }
    this.box(iron,0,3.521,0,.206,.158,2.63);
    for(const s of [-1,1]) this.box(copper,0,3.516,1.31*s,.225,.146,.065);
    cylinder.dispose();
  }
  water() {
    const disk=new T.CylinderGeometry(.81,.81,.02,40);
    this.add(disk,'#34676a',0,.75,0,1,1,1);
    disk.dispose();
  }
  lid() {
    for(let j=-6;j<=6;j++) {
      const z=j*.128;
      this.box(j%2?oak:pine,0,0,z,2*Math.sqrt(.87**2-z*z),.074,.124);
    }
    for(const side of [-1,1]) this.box(iron,side*.38,.044,0,.074,.026,1.51);
  }
  chain(side:number) {
    // Rotate each link, not its centre: Forms.yaw would swing the entire
    // chain away from the seal. Each tail ends at z=1.185 after placement.
    const yaw=Math.atan2(-1.625,-side*.89);
    const link=new T.TorusGeometry(.043,.014,5,10).scale(1.35,1,1);
    const turned=link.clone().rotateX(Math.PI/2).rotateY(yaw);
    link.rotateY(yaw);
    for(let i=0;i<22;i++) {
      const t=i/21;
      this.add(i%2?turned:link,i%2?'#262930':'#53555b',side*.89*(1-t),.025*Math.sin(t*Math.PI),1.625*t,1,1,1);
    }
    link.dispose();turned.dispose();
  }
}

function wellKit(material:T.Material) {
  const kit=new WellPieces();
  kit.head(); const body=kit.mesh(material); body.name='Ring and roof';
  body.castShadow=body.receiveShadow=true;
  kit.water(); const water=kit.mesh(material); water.name='Well water';
  kit.lid(); const lid=kit.mesh(material); lid.name='Well lid';
  const chains=[-1,1].map(side=>{
    kit.chain(side); const chain=kit.mesh(material); chain.name='Well chain'; return chain;
  });
  const mark=new T.Mesh(new T.PlaneGeometry(1.05,1.05),new T.ShaderMaterial({
    side:T.DoubleSide,
    vertexShader:`varying vec2 face; void main(){ face=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`varying vec2 face;
      ${seal}
      void main(){
        gl_FragColor=vec4(seal(face*2.-1.,false),1.);
        #include <colorspace_fragment>
      }`,
  }));
  mark.name='Well seal';
  return {body,water,lid,chains,mark};
}

function place(marker:Decor,kit:ReturnType<typeof wellKit>) {
  const root=new T.Group(), lid=kit.lid.clone(), chains=kit.chains.map(c=>c.clone());
  const mark=kit.mark.clone(), water=kit.water.clone();
  root.name='Drinking well'; root.position.copy(marker.pos); root.rotation.y=marker.yaw;
  root.add(kit.body.clone(),water,lid,...chains,mark);
  function pose(elapsed:number,drunk=false) {
    water.visible=!drunk;
    const fall=T.MathUtils.smoothstep(elapsed,0,.82);
    mark.visible=fall<1;
    mark.position.set(0,1.19+.12*Math.sin(Math.PI*fall)-1.79*fall*fall,1.185+.42*fall);
    mark.rotation.set(-1.4*fall,0,.52*fall);
    const free=T.MathUtils.smoothstep(elapsed,.06,.88);
    chains.forEach((c,i)=>{
      const side=i?1:-1;
      c.visible=free<1;
      c.position.set(side*1.14*free,1.19+.16*Math.sin(Math.PI*free)-1.64*free*free,-.44+.71*free);
      c.rotation.set(.97*free,side*.52*free,0);
    });
    // Slide the solid planks across the rear coping, then tip off its edge.
    const slide=T.MathUtils.smoothstep(elapsed,.32,1.04);
    const drop=T.MathUtils.smoothstep(elapsed,.84,UNCOVER);
    lid.visible=elapsed<UNCOVER;
    lid.position.set(0,1.09-2.1*drop*drop,-1.32*slide-.46*drop);
    lid.rotation.x=-1.25*drop;
  }
  pose(0);
  return {root,pose};
}

interface Well {
  pose:ReturnType<typeof place>['pose'];
  state?: 'locked'|'opening'|'open'|'drunk';
  start?:number;
}

/** The marker carries the face yaw; Battle.well identifies its own marker
 * even if the list is reordered or the ground was rounded to millimetres. */
export function drinkingWells(root:T.Group, markers:Decor[], battles:Level['battles'], material:T.Material,
                              events?:EventBus<GameEvents>, eventTime?:()=>number) {
  const kit=wellKit(material), byGroup=new Map<number,Well>();
  for(const marker of markers) {
    const well=place(marker,kit);
    root.add(well.root);
    const battle=battles?.find(b=>b.well && Math.hypot(b.well.x-marker.pos.x,b.well.z-marker.pos.z)<.5);
    if(battle) byGroup.set(battle.groupId,{pose:well.pose});
  }
  for(const b of battles??[]) if(b.well && !byGroup.has(b.groupId))
    console.warn(`Missing heart-well marker for battle ${b.groupId}`);
  const off=events?.on('wellOpened',({groupId})=>{
    const w=byGroup.get(groupId);
    if(!w || w.state==='opening')return;
    w.state='opening'; w.start=eventTime?.();
  });
  return {
    setBattles(list:readonly BattleView[]) {
      for(const b of list) {
        const w=byGroup.get(b.groupId);
        if(!w)continue;
        if(b.state!=='won') {
          if(w.state!=='locked') w.pose(0);
          w.state='locked'; w.start=undefined;
        } else if(b.drunk) {
          if(w.state!=='drunk') w.pose(UNCOVER,true);
          w.state='drunk';
        } else if(w.state==='locked' && !events) {
          // A POC without an event bus can still play a live transition.
          w.state='opening';
        } else if(w.state!=='opening' && w.state!=='open') {
          // A save already won: no falling pieces, even on the first frame.
          w.pose(UNCOVER); w.state='open';
        }
      }
    },
    update(time:number) {
      for(const w of byGroup.values()) if(w.state==='opening') {
        w.start??=time;
        const done=time>=w.start+UNCOVER;
        w.pose(done?UNCOVER:time-w.start);
        if(done) w.state='open';
      }
    },
    dispose() {
      off?.();
      for(const m of [kit.body,kit.water,kit.lid,...kit.chains,kit.mark]) m.geometry.dispose();
      kit.mark.material.dispose(); // body wash is owned by InkWorldRenderer
    },
  };
}
