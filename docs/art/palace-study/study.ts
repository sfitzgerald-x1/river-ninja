import { EventBus } from '/src/core/events';
import { createStage } from '/src/core/three';
import { InkPost } from '/src/render/ink';
import { InkWorldRenderer } from '/src/render/world';
import { InkCharacterRenderer } from '/src/render/characters';
import { buildJourney } from '/src/world/ascent/journey';
import { GARRISON } from '/src/world/journey/palace/garrison';
import { yard } from './drill';
const drill=location.search.includes('yard');
const stage=createStage(document.body,new AbortController().signal),{scene,camera,renderer}=stage;
stage.canvas.style.width='100%';stage.canvas.style.height='100%';
const level=buildJourney(1), world=new InkWorldRenderer(), post=new InkPost(), bus=new EventBus(), cast=new InkCharacterRenderer();
world.init(level,scene,renderer,bus,()=>2);cast.init(scene);
const n=level.solids.length,mesh=drill?yard(level):(await import('./hall')).hall(level);scene.add(mesh);
if(n!==level.solids.length)throw Error('study must be visual only');
await Promise.all([world.ready,cast.ready]);
const actors=GARRISON.filter(g=>g.group===(drill?501:508)).map(({id,at:[x,y,z],yaw,class:k})=>({id,kind:'ninja',ninjaClass:k,pos:{x,y,z},vel:{x:0,y:0,z:0},yaw,anim:'idle',animTime:1.1,animProgress:.12,comboIndex:0,charge:0,grounded:true,wallNormal:null,climbDir:{x:0,y:0},height:k==='heavy'?1.95:1.7,hp:5,maxHp:5,invulnerable:false,hitFlash:0,awareness:'unaware',hidden:false,aim:{x:Math.sin(yaw),y:0,z:Math.cos(yaw)},targetId:null}));
for(let t=0;t<8;t++)cast.sync(actors,1/60,2-(7-t)/60);
for(const g of level.barredGates)if(g.id===1||(!drill&&[2,3,4,14].includes(g.id)))bus.emit('barredGate',{gateId:g.id,pos:g.bar[0].min,liftIn:1.2,restored:true});
const views=drill?[
 [[34.1,70.18,807.5],[39.4,69.5,812.6],48],
 [[46,73.7,799.5],[42.5,69.26,812],49],
 [[15.4,72,796.8],[8,69.85,805.5],49]
]:[
 [[-35.65,70.48,850.2],[-35.5,70.64,838],57],
 [[-30,72.7,836.3],[-37.3,70.46,844],62],
 [[-37.45,70.64,854.2],[-34.55,71.55,865.25],60]
];
const w=872,h=472;renderer.setSize(w,h,false);camera.aspect=w/h;post.setSize(w,h,1);renderer.info.autoReset=false;
const c=stage.ctx2d;c.fillStyle='#f5f0e5';c.fillRect(0,0,stage.width,stage.height);
function text(t,x,y,size,col='#3b2c2a',align='left',font='Georgia'){c.textAlign=align;c.font=`${size}px ${font}`;c.fillStyle=col;c.fillText(t,x,y)}
text(drill?'The drill yard':'The ruined audience hall',18,42,33);text('RIVER NINJA     /     PALACE STUDY     '+(drill?'01':'02'),1764,39,16,'#945341','right','Arial');
c.fillStyle='#ac9c85';c.fillRect(18,56,1746,1);
text('Before',18,87,23);text(drill?'Study    /    The training ground':'Study    /    Ash and gold',898,87,23,'#9e3525');
const calls=[];
for(const [row,[eye,look,fov]] of views.entries()){
 camera.fov=fov;camera.position.set(...eye);camera.lookAt(...look);camera.updateProjectionMatrix();camera.updateMatrixWorld();world.update(camera,2,0,actors);
 const pair=[];for(let col=0;col<=1;col++){
   mesh.visible=!!col;renderer.info.reset();post.render(renderer,scene,camera,2);pair.push(renderer.info.render.calls);
   c.drawImage(stage.canvas,14+col*(w+9),100+row*(h+8));
 } calls.push(pair);
}
text('Journey 01     /     '+(drill?'Practice posts, range and sparring platform':'Covered floor, gallery and open stair')+'     •     Matched cameras',17,1580,18);
text('Draw calls    '+calls.map(([a,b])=>a+' → '+b).join('     /     '),1762,1580,18,'#813627','right');
if(!calls.every(([a,b])=>b-a===1))throw Error('Unexpected draw deltas '+JSON.stringify(calls));
