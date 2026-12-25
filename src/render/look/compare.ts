import * as T from 'three';
import { createStage } from '../../core/three';
import { cemeterySolids } from '../world/cemetery';
import { ThirdPersonCamera,cameraPasses,tunnelHeadroom } from '../../core/camera';
import { PhysicsWorld } from '../../core/physics';
import type { CharacterView } from '../../core/contract';
import { buildJourney } from '../../world';
import { InkWorldRenderer } from '../world';
import { InkCharacterRenderer } from '../characters';
import { InkPost } from '../ink';
import { prepareLook } from './state';

const query=new URLSearchParams(location.search);
const stops:Record<string,[string|[number,number,number],number]>={
  spawn:['spawn',-.085], cherry:[[53,-260,-1.10],-.09], fort:['A1-entry',-.1],
  graveyard:[[104,557,.93],-.11], bamboo:['leg4-forest',-.16], falls:[[63,259,-.54],.07],
  maple:[[52,247,1.48],.01], snow:['leg4-forecourt',-.12], bridge:['reveal',-.14],
};
stops.camp=stops.cherry; stops.tree=stops.maple; stops.falls2=stops.falls;
const place=query.get('place')??'spawn';
const frame=()=>new Promise(requestAnimationFrame);
const ready=()=>{document.documentElement.dataset.ready='true';Object.assign(window,{lookReady:true});};

async function pane(){
  const stage=createStage(),level=buildJourney(1), physics=new PhysicsWorld(level);
  await prepareLook(stage.renderer,level);
  const world=new InkWorldRenderer(), chars=new InkCharacterRenderer(), post=new InkPost();
  world.init(level,stage.scene,stage.renderer);
  chars.init(stage.scene);
  stage.onResize((w,h,dpr)=>post.setSize(w,h,dpr));
  chars.setGroundSampler((x,z,y)=>{
    const g=physics.groundHeight(x,z,y+.5);
    return {y:g.y,normal:g.solid?{x:0,y:1,z:0}:physics.terrain.normal(x,z)};
  });
  await Promise.all([world.ready,chars.ready]);
  // The packed terrain contact worker resolves separately from forest streaming.
  const pending=new Set<T.IUniform>();
  stage.scene.traverse(o=>{
    if(o instanceof T.Mesh && o.material.uniforms?.rawContact) pending.add(o.material.uniforms.rawContact);
  });
  while([...pending].some(u=>u.value)) await frame();
  const [where,pitch]=stops[place]??stops.spawn;
  const section=level.sections?.find(s=>s.id===where);
  const [x,z,yaw]=typeof where==='string'?[0,0,section?.yaw??level.spawns.playerYaw]:where;
  const pos=typeof where==='string'?section?.pos??level.spawns.player:
    {x,z,y:physics.groundHeight(x,z,physics.terrainHeight(x,z)+1.4).y};
  const hero:CharacterView={id:1,kind:'player',pos,vel:{x:0,y:0,z:0},yaw,anim:'idle',animTime:0,
    animProgress:0,comboIndex:0,charge:0,grounded:true,wallNormal:null,climbDir:null,height:1.7,
    hp:5,maxHp:5,invulnerable:false,hitFlash:0,awareness:'unaware',hidden:false,aim:null,targetId:null};
  const rig=new ThirdPersonCamera();
  rig.pitch=pitch;
  const trees=cemeterySolids(level.solids);
  rig.snap(pos,yaw);rig.follow(pos,1,physics,{passes:s=>cameraPasses(s)&&!trees?.has(s),headroom:tunnelHeadroom(level.decor)??undefined});
  stage.applyCamera(rig);
  for(let i=0;i<=36;i++){
    hero.animTime=2.15+i/60;
    chars.sync([hero],1/60,hero.animTime);
  }
  world.update(stage.camera,2.75,1/60,[hero]);
  const draw=()=>post.render(stage.renderer,stage.scene,stage.camera,2.75);
  stage.onResize(draw);
  await frame();draw();
  const label=document.createElement('header');
  label.textContent=query.get('look')+'  ·  '+place;
  document.body.append(label);
  await frame();ready();
}

if(window===window.parent){
  const panes=['today','aaa'].map(mode=>{
    const iframe=document.createElement('iframe'),url=new URL(location.href);
    url.searchParams.set('look',mode);
    iframe.src=url.href;
    document.body.append(iframe);
    return iframe;
  });
  while(!panes.every(p=>p.contentDocument?.documentElement?.dataset.ready==='true')) await frame();
  ready();
}else await pane();
