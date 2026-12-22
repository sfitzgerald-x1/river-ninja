import {Wash,ink,black,iron,ochre,gold,straw,russet,red,jade,spruce,umber,paper,wood,soot,pi,tau,r,circle,jag,line,crest,tooth,standard} from './brush';
function tread(c,w,h){
 c.fillStyle='#dcdde1';c.fillRect(0,0,w,h);
 function rub(x,y,a,b,rot=0){c.save();c.translate(x,y);c.rotate(rot);c.scale(a,b);const s=c.createRadialGradient(0,0,.01,0,0,1);s.addColorStop(0,'#796054ea');s.addColorStop(.61,'#967759ca');s.addColorStop(1,'#aa997b00');circle(c,0,0,1,s);c.restore();}
 rub(w/2,h*.67,w*.62,h*.33);for(let i=0;i<7;i++){const x=w*(.09+i*.136);rub(x,h*.44,110,310,.1);rub(x,h*.7,130,178,0);}
 for(let j=0;j<30000;j++){let x=w*r(),y=h*r();if(y<h*.2&&r()>.33)continue;c.fillStyle=r()<.5?'#64351a26':'#f2f5ff35';c.fillRect(x,y,1+25*r(),1+r()*2)}
 for(let j=0;j<4100;j++){let x=w*r(),y=h*r();c.fillStyle=r()<.5?'#3d22151e':'#ffffffe0';c.globalAlpha=y/h*r()*.64;c.beginPath();c.ellipse(x,y,2+r()*6,1+r()*2,r()*4,0,tau);c.fill()}
 c.globalAlpha=1;
 for(let i=0;i<7;i++){const x=w*(.09+i*.136);line(c,'#f1dfc2c0',3,[[x-52,h*.54],[x+44,h*.54]]);for(let j=0;j<13;j++){c.save();c.translate(x+(j%2?9:-9)+8*r(),h*.57-j*21);c.rotate(.33*r()*(j%2?1:-1));c.fillStyle='#3227232b';c.fillRect(-5,0,10,13);c.fillRect(-5,15,10,5);c.restore()}}
 for(let j=0;j<1900;j++){let x=r()*w,y=r()*h;c.clearRect(x,y,1+r()*9,2+r()*2)}
 for(let j=0;j<1300;j++){let x=r()*w,n=r()*35;c.clearRect(x,0,4,n+24*Math.sin(.04*x));c.clearRect(x,h-n,6,n)}
 tooth(c,w,h);
}
function shield(c,w,h){c.translate(w/2,h/2);for(let i=88;i>0;i--){circle(c,0,0,i*w/180,['#825129','#a1662d','#d7a55f','#b78140'][i%4]);}for(let i=0;i<400;i++){const a=r()*tau,k=w*(.33+r()*.15);line(c,'#5a301a8c',1,[[k*Math.cos(a),k*Math.sin(a)],[(k+15)*Math.cos(a+.01),(k+15)*Math.sin(a+.01)]])}
 for(const [f,col] of [[.39,black],[.368,paper],[.29,black],[.218,paper],[.156,black],[.122,paper],[.095,russet],[.025,red]])circle(c,0,0,w*f,col);
 for(let i=0;i<600;i++){const a=r()*tau,t=r()*w*.36;circle(c,t*Math.sin(a),t*Math.cos(a),r()*1.9,'#431d1560')}
}
function deck(c,w,h){for(let i=0;i<32;i++){c.fillStyle=['#744732','#895737','#825034','#946445'][Math.floor(r()*4)];c.fillRect(i*w/32,0,w/32,h);c.fillStyle='#301d1d';c.fillRect(i*w/32,0,2,h);for(let k=0;k<15;k++){c.fillStyle='#49211739';c.fillRect((i+r())*w/32,h*r(),1,r()*130)}}
 for(const rad of [229,216]){c.strokeStyle='#f9deb599';c.lineWidth=rad===229?5:2;c.beginPath();c.arc(w/2,h/2,rad,0,tau);c.stroke()}
 c.globalAlpha=.32;crest(c,w*.5,h*.5,122,'#eed18b');c.globalAlpha=1;for(const x of [w*.42,w*.58])line(c,'#fff6d2',7,[[x,h*.4],[x,h*.6]]);tooth(c,w,h);
}
export function yard(level){
 const b=new Wash(level),flag=b.swatch(0,0,248,792,standard),blue=b.swatch(254,0,248,792,(...p)=>standard(...p,false,true)),target=b.swatch(510,0,486,486,shield),
 circleDeck=b.swatch(1010,0,1024,560,deck),ground=b.swatch(0,806,1960,1170,tread);
 const crestTile=b.swatch(560,508,260,260,(c,w,h)=>crest(c,w/2,h/2,117));
 const training=b.swatch(1011,570,990,224,(c,w,h)=>{c.fillStyle='#66241e';c.fillRect(0,0,w,h);for(const y of [12,204]){c.fillStyle='#d29c5b';c.fillRect(0,y,w,4)}crest(c,w/2,h/2,83);for(let i=0;i<600;i++){c.fillStyle='#27172828';c.fillRect(w*r(),0,r()*3,h*r())}tooth(c,w,h,6000)});
 function standardAt(x,z,y,k=1,w=1.58,h=5.7,angle=0){let co=Math.cos(angle),si=Math.sin(angle);b.panel(k?flag:blue,x,y,z,w,h,angle);b.rod(ink,x-co*w*.66,y+h,z-si*w*.66,x+co*w*.66,y+h,z+si*w*.66,.075);for(let i of [-1,1])b.cyl(gold,x+i*co*w*.66,y+h,z+i*si*w*.66,.11,.17);}
 // All silk hung against masonry. Posts and weapon rests are the existing obstacles.
 for(let x of [-26,-17,-6,1,8.5,16,23,31,38,45,52,59])standardAt(x,821.92,73.3,![1,16,31,52].includes(x),1.87,5.93);
 for(let x of [-24,-14,-5,2,10,21,35,44,54])standardAt(x,788.7,73.4,1,1.83,5.4);
 for(const z of [796,802,811,815.2])standardAt(61.44,z,70.8,1,1.78,6.4,pi/2);
 for(const x of [-29,-15,-5,2,15,30,42,54]){b.box(umber,x,73.3,821.92,12,.22,.16);b.box(ink,x,77.45,821.89,12,.32,.19)}
 b.floor(ground,32,802,22,14.45,null,.5);
 for(const s of level.solids){const {min:a,max:m}=s.box,x=(a.x+m.x)/2,z=(a.z+m.z)/2,y=m.y;
 if(s.tag==='drill-post'){
  const foot=y-1.8;
  b.cyl(umber,x,foot+.245,z,.252,.49);b.cyl(ink,x,foot+.4,z,.265,.13);
  b.cyl(straw,x,y-.66,z,.245,1.30);b.cyl(ochre,x,y-.36,z,.277,.69);
  for(let j=0;j<27;j++){const a=j*tau/27,dx=.254*Math.sin(a),dz=.254*Math.cos(a);b.cyl([straw,'#d6b970','#b68b48',ochre][j%4],x+dx,y-.64+r()*.025,z+dz,.029,1.19+r()*.135)}
  for(const k of [.135,.223,.53,.78,1.11,1.19])b.cyl(k===.53?red:'#765433',x,y-k,z,.287,k===.53?.11:.046);
  const index=Math.round((x-34)/3);
  if(index%2===0){b.cyl(umber,x,y-.45,z-.25,.475,.16,pi/2);b.panel(target,x,y-.94,z-.342,.99,.99);for(let i=0;i<2;i++){const u=x+(i?-.13:.06),v=y-.46+.07*i;b.rod(ink,u,v,z-.35,u+.12,v+.058,z-.77,.012);b.box('#ebe3c9',u+.109,v+.056,z-.715,.028,.073,.127,-.09,-.265);}}
  else {b.box(wood,x,y-.44,z,1.05,.13,.14,0,0,-.078);for(let i of [-1,1]){b.cyl(straw,x+.41*i,y-.44-.03*i,z,.111,.276,0,0,pi/2-.078);b.cyl(red,x+.49*i,y-.44-.03*i,z,.114,.062,0,0,pi/2-.078)}b.panel(crestTile,x-.015,y-.68,z-.29,.26,.26)}
 }else if(s.tag==='weapon-rack'){
  for(const i of [-1,1])b.box(black,x+.92*i,y-.68,z,.135,1.58,.58);
  for(let i=0;i<6;i++){const k=x-.705+i*.282;b.rod(wood,k,y-1.42,z-.35,k+.12,y+.44,z-.35,.035);b.box(red,k+.106,y+.28,z-.35,.098,.25,.076,0,0,-.068);b.box(gold,k+.13,y+.39,z-.35,.15,.04,.12);b.cyl(iron,k+.14,y+.55,z-.35,.049,.29,0,0,-.06);b.box('#dbe0dc',k+.124,y+.57,z-.39,.072,.27,.027,0,0,-.04);b.box(ink,k+.115,y+.33,z-.348,.13,.047,.13)}
  for(let k of [.15,.95])b.box(ink,x,y-k,z-.397,2.1,.116,.118);
 }else if(s.tag==='dais'&&x>0&&z>800&&z<810){b.floor(circleDeck,a.x,a.z,m.x-a.x,m.z-a.z,y+.058,4);for(let side of [-1,1]){b.box(black,x,y-.45,z+side*3,11,.94,.126);b.panel(training,x,y-.86,z+3.07*side,4.1,.8);for(let dx=-5;dx<=5;dx++)b.cyl(ochre,x+dx,y-.18,z+side*3.074,.04,.04,pi/2);b.box(ink,x+side*5.51,y-.45,z,.12,.9,6);b.panel(training,x+side*5.58,y-.9,z,5,.82,pi/2)}
 }else if(s.tag==='stable-post'){b.box(red,x,y-1.73,z,.49,3.54,.48);for(let u of [y-3.2,y-.4])b.box(ink,x,u,z,.55,.27,.55);}
 }
 for(let j=0;j<4;j++)b.panel(training,-33.96,70.31,799.36+4.4*j,4.04,1.09,pi/2);
 return b.finish();
}
