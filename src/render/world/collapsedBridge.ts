import * as T from 'three';

// The two banks share a pattern. Local +Z always points into the break;
// the village batch scales this 4 × .47 × 2.4 m piece onto the actual box.
type Stamp=(g:T.BufferGeometry, ink:string)=>void;
const pitch='#182630', beam='#4e3832', cut='#aa7445';

export function snappedBank(stamp:Stamp) {
  function block(ink:string,x:number,y:number,z:number,w:number,h:number,d:number,lean=0) {
    const g=new T.BoxGeometry(w,h,d).rotateZ(lean).translate(x,y,z);
    stamp(g,ink);g.dispose();
  }
  // A split, tapered stave. Map the two rings of the box independently:
  // the small end is always a broken point, never another foothold.
  function sliver(ink:string,x:number,y:number,z:number,w:number,d:number,dx:number,dy:number,dz:number) {
    const g=new T.BoxGeometry(),p=g.attributes.position;
    for(let i=0;i<p.count;i++) {
      const t=(dy<0 ? -1 : 1)*p.getY(i)+.5, k=1-t*.94;
      p.setXYZ(i,x+p.getX(i)*w*k+dx*t,y+dy*t,z+p.getZ(i)*d*k+dz*t);
    }
    stamp(g,ink);g.dispose();
  }
  // Recess the dark backing beneath the last plank. The joint is fully
  // supported, but a single bright unbroken stripe no longer caps the gap.
  block(pitch,0,.25,-.008,3.98,.20,2.38);
  for(let j=0;j<8;j++) {
    const z=-1.05+j*.3;
    block(['#93694d','#725242','#986f51'][j%3],0,.405,z,4,.13,.284);
    for(const side of [-1,1]) block(pitch,side*1.72,.466,z,.051,.012,.049);
  }
  for(const x of [-1.76,-.58,.58,1.76]) {
    block(beam,x,.085,-.05,.285,.25,2.30);
    for(let j=-1;j<=1;j++) sliver(j===0?cut:beam,x+j*.083,.15,1.06,.094,.26,j*.055,-.16-.09*j,.24+.15*Math.sin(x*4+j));
  }
  // Paired hanging boards, still nailed to the outermost cross timber.
  // Never run a broad face across the water or past the top of the deck.
  for(const [x,len,lean] of [[-1.69,2.44,-.24],[-1.39,1.57,-.22],[.54,1.2,.12],[1.76,3.07,.19]]) {
    const half=len/2;
    block(beam,x+Math.sin(lean)*half,.28-Math.cos(lean)*half,1.16,.256,len,.115,lean);
    block(pitch,x,.202,1.225,.049,.049,.045,lean);
    sliver(cut,x+Math.sin(lean)*len,.34-Math.cos(lean)*len,1.16,.13,.093,lean,-.31,.07);
  }
  // A raked, snapped railing upright and its heel on opposite shoulders.
  // The long diagonal and open fork read even from the approach, where
  // the steep drop behind the deck is heavily foreshortened.
  for(const side of [-1,1]) {
    const tall=side<0, h=tall?1.42:.66, tilt=tall?.28:-.18;
    const x=side*1.91, z=tall?.63:.95;
    block(beam,x,.18,z,.34,.27,.36);
    block(beam,x-Math.sin(tilt)*h*.5,.19+Math.cos(tilt)*h*.5,z,.235,h,.235,tilt);
    const tip=x-Math.sin(tilt)*h, y=.19+Math.cos(tilt)*h;
    for(let j=-1;j<=1;j++) sliver(j?beam:cut,tip+.069*j,y-.09,z,.083,.20,-tilt*.5+.09*j,
      (tall?.49:.26)+.18*j,.13*j);
    for(const u of [.34,.4]) block('#302a27',tip+Math.sin(tilt)*u,y-Math.cos(tilt)*u,z,.27,.046,.267,tilt);
    if(tall) sliver(beam,tip+.07,y-.25,z,.2,.2,-.82,.52,.27);
    // Remaining rail runs back along the bank from the cracked upright.
    // A strip of old snow clings to it; the raw tan fracture stays bare.
    const railX=x-Math.sin(tilt)*(h-.32), railY=y-Math.cos(tilt)*.32;
    const slope=tall?.16:-.31;
    for(const snow of [false,true]) {
      const g=new T.BoxGeometry(snow?.123:.147,snow?.039:.145,snow?1.04:1.48)
        .translate(0,snow?.089:0,snow?-.77:-.70).rotateX(slope).translate(railX,railY,z);
      stamp(g,snow?'#e9f2f7':beam);g.dispose();
    }
    sliver(cut,railX,railY,z,.114,.1,.06,-.23,.31);
    for(const [at,length] of [[-.91,.42],[-.47,.27],[-.08,.21]])
      block('#d0dbe6',side*1.86,.477,at,.247,.027,length);
  }
}
