import {Wash,ink,black,iron,ochre,gold,straw,russet,red,jade,spruce,umber,paper,wood,soot,pi,tau,r,circle,jag,line,crest,tooth,standard} from './brush';
function wash(c,x,y,a,b,ink){c.save();c.translate(x,y);c.scale(a,b);let g=c.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,ink);g.addColorStop(1,ink.slice(0,7)+'00');circle(c,0,0,1,g);c.restore()}
function cedar(c,w,h){
 for(let i=0;i<34;i++){
 const u=w/34,x=i*u;let y=-r()*370;
 while(y<h){const dy=280+r()*300;c.fillStyle=['#775442','#785140','#825b45','#89644d','#876450','#714c3d'][~~(r()*6)];c.fillRect(x,y,u+1,dy+1);c.fillStyle='#452d24';c.fillRect(x,y,u,2);c.fillRect(x,y,1.7,dy);c.fillStyle='#b49370';c.fillRect(x+2,y,.8,dy);
 for(let k=0;k<46;k++){const t=x+4+r()*(u-6),z=y+r()*dy;line(c,k%2?'#15111620':'#edd69914',r()*2,[[t,z],[t+r()*2,z+28],[t+1,z+120*r()]])}
 for(const t of [x+5,x+u-5])circle(c,t,y+7,1.5,'#201814ca');y+=dy}
 }
 const sx=w*.34,end=w*.66;
 c.fillStyle='#572427';c.fillRect(sx,0,end-sx,h);
 for(let x of [sx+7,sx+15,end-7,end-15])line(c,'#c99050',3,[[x,0],[x,h]]);
 for(let i=0;i<32;i++)for(let x of [sx+29,end-29]){const y=i*51;line(c,'#c68b53',2,[[x,y],[x-10,y+24],[x,y+48],[x+10,y+24],[x,y]])}
 c.globalAlpha=.42;for(let i=0;i<4;i++){const y=i*h/4+h/9;crest(c,w*.5,y,86,'#c99760');for(const rad of [99,105]){c.strokeStyle='#c89864';c.lineWidth=2;c.beginPath();c.arc(w*.5,y,rad,0,tau);c.stroke()}}c.globalAlpha=1;
 for(let k=0;k<3500;k++){const x=sx+r()*(end-sx),y=r()*h;c.fillStyle='#f3c99117';c.fillRect(x,y,r()*4,r()*18)}
 for(let i=0;i<2;i++){const x=[0,w][i];for(const y of [100,500,900,1300])wash(c,x,y,385,490,'#180e1ae0');}
 for(let j=0;j<105;j++){const x=r()*w,y=r()*h;if(x>285&&x<w-285&&r()<.88)continue;const a=r()*tau;for(let i=0;i<4;i++)line(c,i?'#25141259':'#201816',r()*3,[[x,y],[x+Math.cos(a)*(24+30*r()),y+Math.sin(a)*44],[x+Math.cos(a)*120,y+Math.sin(a)*130]])}
 wash(c,w*.54,h,690,610,'#f6dbc189');tooth(c,w,h,82000);
}
function pine(c,x,y,a,len,tier){const X=x+Math.cos(a)*len,Y=y+Math.sin(a)*len;const width=1.25+Math.pow(tier,2)*.52;line(c,'#252427',width,[[x,y],[x+(X-x)*.48+6,y+(Y-y)*.56],[X,Y]]);
 if(tier>0){pine(c,X,Y,a*.8-.44,len*.78,tier-1);pine(c,X,Y,a+(r()>.46?.98:-.95),len*.7,tier-1)}
 else for(let i=0;i<45;i++){const t=r()*pi,rad=r();c.fillStyle=i%3?'#20272aaf':'#2e3b3788';c.beginPath();c.ellipse(X+52*rad*Math.cos(t),Y-19*rad*Math.sin(t),3+r()*18,1+r()*4,.13*r(),0,tau);c.fill()}}
function silk(c,w,h){
 const g=c.createLinearGradient(0,0,0,h);for(const [t,col] of [[0,'#754638'],[.15,'#d1994f'],[.5,'#d9b579'],[.67,'#f2d496'],[1,'#63432f']])g.addColorStop(t,col);c.fillStyle=g;c.fillRect(0,0,w,h);
 for(let i=0;i<350;i++){const x=w*r(),y=h*r();c.fillStyle=i%2?'#fff1bb15':'#67291d12';c.fillRect(x,y,35+r()*75,7*r())}
 wash(c,w*.52,h*.424,204,190,'#fce490d0');circle(c,w*.52,h*.424,98,'#a73728');
 for(let j=0;j<5;j++){const pts=[[0,h],[0,h*.62]];for(let i=0;i<w;i+=5){let v=Math.sin(i/143+j)+.54*Math.sin(i/55+j*3.75)+.26*Math.sin(i/20)+.1*r();pts.push([i,h*(.53+j*.09)+v*(50-j*3)])}pts.push([w,h]);jag(c,['#59443c52','#5444415a','#54505370','#262c349e','#141f23c7'][j],pts);}
 pine(c,34,h,-1.44,185,5);pine(c,10,h*.7,-.5,127,4);pine(c,w-14,h,-1.83,124,5);
 for(let j=0;j<90;j++){const x=w*r(),y=h*(.45+.48*r());line(c,'#fff4c842',r()*5,[[x-110*r(),y],[x+100*r(),y]])}
 for(let i=0;i<6;i++){let x=i*w/6;c.fillStyle=i%2?'#1c171337':'#ffcd7709';c.fillRect(x,0,w/6,h);c.fillStyle='#30201a';c.fillRect(x,0,6,h);c.fillStyle='#c89353';c.fillRect(x+6,0,3,h)}
 for(let y of [9,h-10])line(c,ink,18,[[0,y],[w,y]]);tooth(c,w,h,45000);
 for(let [x,y,l] of [[80,0,189],[328,h,-340],[782,0,117],[935,h,-190],[1095,0,306],[487,h,-67],[32,h,-203]]){
 const dir=(r()-.45)*.24;const p=[];for(let k=0;k<=15;k++)p.push([x+dir*k*10+Math.sin(k)*7+Math.pow(1-k/15,1.9)*(40+r()*50),y+k/15*l]);for(let k=15;k>=0;k--)p.push([x+dir*k*10+Math.sin(k)*7-Math.pow(1-k/15,1.4)*(19+r()*55),y+k/15*l]);line(c,'#3c221cc2',9,p);c.save();c.globalCompositeOperation='destination-out';jag(c,black,p);c.restore()}
}
function burned(c,w,h){
 for(let j=0;j<12000;j++){let x=r()*w,y=r()*h;const t=Math.sin(x/42)*.06+.1*Math.sin(x/130)+r()*.15+y/h-((x-w*.53)/w)**2*2;if(t<.38)continue;c.fillStyle=t>.68?'#241e1c':'#534540';c.beginPath();c.ellipse(x,y,r()*16,r()*23,.35,0,tau);c.fill()}
 for(let j=0;j<67;j++){let x=w*(.24+r()*.54),y=h*(.49+r()*.5);line(c,'#17151b',6*r(),[[x,y],[x+13,y-17],[x+3,y-25],[x+49*r(),y-77*r()]])}tooth(c,w,h,8000);
}
export function hall(level){
 const b=new Wash(level);const floor=b.swatch(0,0,1024,1560,cedar),screen=b.swatch(0,1570,1012,474,silk),flag=b.swatch(1030,0,246,830,(...p)=>standard(...p,true)),royal=b.swatch(1281,0,735,735,(c,w,h)=>{circle(c,365,365,360,'#321918');circle(c,365,365,349,'#bd8442');circle(c,365,365,338,'#361e1a');crest(c,365,365,306,'#dfad5a');tooth(c,w,h,14000)}),ash=b.swatch(1030,850,956,563,burned),side=b.swatch(1030,1420,956,580,silk);
 // Actual roof's underside and rafters, all above the mantle limit. No hanging crosspieces over play.
 const R=level.drawn.find(d=>d.tag==='palace-hall-roof').box;
 if(R.max.z!==851||R.min.z!==833)throw Error('check shelter');
 b.box(soot,-35,80.97,842,12,.46,18);for(let i=0;i<10;i++)b.box(umber,-35,80.58,833.27+i*1.91,12,.36,.29);
 b.floor(floor,-41,833,12,18,68.03);b.floor(ash,-40.3,858.25,11.16,5.76,null,.5);
 for(const s of level.solids){const {min:a,max:m}=s.box,x=(a.x+m.x)/2,z=(a.z+m.z)/2,w=m.x-a.x,d=m.z-a.z;
 if(x< -41||x> -29||z<833||z>870)continue;
 if((s.tag==='walk-stair'||s.tag==='walk-deck')&&z<836.6){b.box(wood,x,m.y+.017,z,w,.045,d);b.box(soot,x,m.y-.15,m.z,.993*w,.345,.056);b.box(ochre,x,m.y-.025,m.z+.033,w,.036,.011);b.box(black,a.x,m.y-.11,z,.043,.235,d)}
 if(s.tag==='walk-stair'&&z>=864){b.box(z>865?black:soot,x,m.y+.015,z,w,.049,d);b.box(soot,x,m.y-.104,a.z,w,.244,.038);for(let j=0;j<7;j++)b.box('#594238',x+(r()-.5)*4.25,m.y+.046,z,.23*r(),.009,d*r())}
 }
 // Silks span only the vertical wall faces. The end screen hangs above the actual gallery.
 b.box('#392a29',-35,74.1,833.015,12,12.4,.088);b.panel(screen,-35,70.76,833.09,11.45,5.46);
 for(const y of [68.44,70.59,76.35,79.92]){b.box(ink,-35,y,833.14,12,.32,.21);b.box(ochre,-35,y,833.26,12,.047,.027)}
 b.panel(royal,-35,76.65,833.12,2.86,2.86);
 for(let x of [-40.7,-37.65,-32.32,-29.32]){b.box(red,x,69.21,833.126,.3,2.41,.22);b.box(ochre,x,70.24,833.13,.315,.12,.24)}
 for(const k of [-1,1]){
 const x=-35+k*6,X=x-k*.105;
 for(const z of [838.7,844.58,850.46,859,865.6]){b.box(red,x,74.1,z,.34,12.35,.44);for(const y of [68.45,72.77,76.96,79.7]){b.box(ink,x,y,z,.4,.48,.49);b.box(ochre,x,y+.15,z,.437,.063,.52)}b.box(soot,x,79.11,z,.51,.49,1.45)}
 for(const z of [841.6,847.51,...(k===-1?[853.5,862.4]:[])]){
 b.panel(side,X,68.91,z,5.4,3.62,pi/2,z>851?'#958a77':'#d7cabe');for(const y of [68.82,72.58,77.32]){b.box(ink,x,y,z,.31,.21,5.76);b.box(ochre,x,y+.052,z,.326,.037,5.7)}
 b.panel(flag,X,73.04,z-.33,1.71,6.14,pi/2);
 }
 for(let z of [838.7,844.58,850.46,859]){const xp=x-k*.266;b.cyl('#64341b',xp,73.32,z,.213,.89);b.cyl('#f2ad59',xp,73.32,z,.237,.72);for(const y of [72.95,73.69])b.cyl(black,xp,y,z,.248,.117);for(let i=0;i<6;i++)b.cyl('#a95224',xp,73.05+i*.106,z,.24,.018)}
 }
 for(let x of [-39.08,-30.53]){b.panel(flag,x,71.5,865.86,2.1,7.05);b.box(umber,x,78.56,865.85,2.63,.14,.16);}
 for(let x of [-37.33,-31.68]){b.box('#342022',x,73.64,865.92,.59,10.42,.28);for(let y of [71.14,76.26,77.34])b.box('#91603c',x,y,865.875,.62,.19,.31)}
 b.box(ink,-34.5,77.86,865.91,6.84,.71,.28);b.box(ochre,-34.5,77.97,865.736,6.66,.066,.105);
 // Splintered wall timbers: no ledge or diagonal ramp extends into the room.
 for(const [z,y,a,len] of [[860.6,70.86,.56,8.1],[861.1,69.73,-.39,6.9],[854,73.64,.36,5.72],[845,74.7,.41,4.63]]){b.box(soot,-40.82,y,z,.18,.32,len,a);b.box(wood,-40.72,y+.06,z,.047,.064,len*.88,a)}
 for(let i=0;i<78;i++){const x=-40.91+r()*.87,z=852+r()*13;b.box(i%4?soot:wood,x,68.044,z,.05+r()*.103,.057,r()*.65,0,r()*pi)}
 return b.finish();
}
