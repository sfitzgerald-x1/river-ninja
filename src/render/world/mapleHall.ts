import * as T from 'three';
import type { Solid } from '../../core/contract';
import { MAPLE_HALL as H } from '../../world/journey/palace/mapleHallData';
import type { Sight } from '../ink/sight';
import { Forms } from './forms';
import { deckMaples } from './gardenAutumn';
import { maplePaper, scroll } from './maplePaper';
import { mapleRoof } from './mapleRoof';
import { WatchBrush } from './watchBrush';

const ink = '#23232b', beam = '#4e3832', cedar = '#83604a', red = '#aa3022', gold = '#eaa061';
const mid = (H.z0 + H.z1)/2, width = H.z1-H.z0, ridge = (H.x0 + H.x1)/2;
const sides = [-1, 1];
const boards = ['#c78b51', '#cf955c', '#bb8048', '#c78b51'];

/** The floor height comes from the installed shell, not the garden plan:
 * the whole palace can be lifted. +X looks out onto the autumn lawn. */
class Timber extends Forms {
  private readonly globe = new T.SphereGeometry(.5, 8, 6);
  private readonly upper: number;
  private readonly soffitY: number;
  private readonly sill: number;

  constructor(private readonly near: boolean, floor: number) {
    super();
    this.upper = floor + H.deck;
    this.soffitY = this.upper + H.roof.under;
    this.sill = floor + H.boards;
  }

  private lamp(x: number, y: number, z: number) {
    this.add(this.globe, '#ffd898', x,y,z, .24,.65,.42);
    for (const s of sides) {
      this.box(ink, x,y+s*.31,z, .19,.078,.26);
      if (this.near) {
        this.box(red, x,y+s*.257,z, .185,.035,.3);
        this.add(this.globe,gold, x,y+s*.13,z, .244,.036,.416);
      }
    }
    this.box(red, x,y-.438,z, .038,.18,.044);
  }

  private rail({box:{min:a,max:b}}: Solid) {
    const x = (a.x+b.x)/2, z = (a.z+b.z)/2, dx = b.x-a.x, dz = b.z-a.z;
    const across = dz > dx, length = Math.max(dx,dz), n = Math.ceil(length/2.65);
    if (a.y < this.upper) this.box(beam, x,this.upper-H.slab/2,z, dx,H.slab,dz);
    this.box(red, x,b.y-.057,z, across ? .092 : dx,.074,across ? dz : .092);
    // One thin bar at the waist, no crosswork in front of an archer.
    for (let i=0; i<=n; i++) {
      const u = (length-.106)*(i/n-.5), px = across?x:x+u, pz = across?z+u:z;
      this.box(beam, px,this.upper+H.rail.high/2,pz, .106,H.rail.high,.106);
      if (this.near) this.box(gold, px,b.y-.012,pz, .114,.032,.114);
    }
  }

  private post({box:{min:a,max:b}}: Solid) {
    const x = (a.x+b.x)/2, z = (a.z+b.z)/2, base = Math.max(a.y,this.sill);
    this.markProp(() => {
      this.box(beam, x,(base+b.y)/2,z, b.x-a.x,b.y-base,b.z-a.z);
      this.box('#ff2817', b.x+.005,(base+b.y)/2,z, .017,b.y-base,.112);
      if (base === this.upper && (a.z === H.post.z[0] || a.z === H.post.z[3])) {
        this.lamp(b.x+.017,b.y-.81,z);
      }
      if (!this.near) return;
      for (const y of [base+.126, b.y-.237]) {
        this.box(ink, x,y,z, .29,.24,.29);
        this.box('#d38236', x,y+.057,z, .308,.042,.31);
      }
      this.box(cedar, x,b.y-.065,z, .44,.13,.65);
      this.box('#ff2817', x,b.y-.168,z, .39,.095,.48);
      this.box(gold, b.x+.05,b.y-.065,z, .065,.078,.107);
    });
  }

  /** The paper's amber reflection falls off across the planks. Bake the
   * colour into their top faces; no extra light, shader or draw. */
  private terrace(a: Solid['box']['min'], b: Solid['box']['max'], n: number) {
    const paint = new WatchBrush(this.near), w = (b.x-a.x)/n;
    for (let i=0; i<n; i++) {
      const x = a.x+w*i, d = Math.abs(x+w/2-H.front);
      const color = new T.Color(boards[i%4]).lerp(new T.Color('#ffd790'), .94*Math.exp(-d*d*.65));
      const right = x+w-.004;
      paint.face('#'+color.getHexString(),1, [x,b.y,a.z],[x,b.y,b.z],[right,b.y,b.z],[right,b.y,a.z]);
    }
    this.litter(paint.geometry(),true);
  }

  private floorBoards({box:{min:a,max:b}, tag}: Solid) {
    const x = (a.x+b.x)/2, z = (a.z+b.z)/2, dx = b.x-a.x, dz = b.z-a.z;
    const porch = tag === 'garden-hall-boards';
    const base = porch ? this.sill-.164 : a.y;
    const joint = this.near ? .028 : 0;
    this.box(this.near ? beam : boards[0], x,(b.y+base-joint)/2,z, dx,b.y-base-joint,dz);
    if (this.near) {
      const n = Math.ceil(dx/.28);
      if (porch) this.terrace(a,b,n);
      else {
        for (let i=0; i<n; i++) this.box(boards[i%4], a.x+dx*(i+.5)/n,b.y-.021,z, dx/n-.005,.042,dz);
        const joists = Math.ceil(dz/.48);
        for (let i=0; i<joists; i++) this.box('#986f52', x,base-.038,a.z+(i+.5)*dz/joists, dx+.095,.092,.106);
      }
    }
    if (b.x !== H.x1) return;
    this.box(ink, H.x1+.014,b.y-.087,z, .045,.154,dz);
    this.box(gold, H.x1+.04,b.y-.059,z, .044,.083,dz);
    if (porch) return;
    const [l,r] = H.rail.gap;
    this.box('#ffd898', H.x1+.057,b.y-.075,(l+r)/2, .047,.128,r-l);
    this.box(red, H.x1+.004,b.y-.318,z, .03,.089,dz);
    for (const u of [H.z0+.2,l,r,H.z1-.2]) {
      this.box(ink, H.x1+.083,b.y-.16,u, .048,.32,.24);
      this.box(gold, H.x1+.11,b.y-.16,u, .032,.103,.103);
    }
  }

  private walls(parts: readonly Solid[]) {
    const {stair, front} = H;
    for (const s of parts) {
      const {min:a,max:b} = s.box;
      const x = (a.x+b.x)/2, y = (a.y+b.y)/2, z = (a.z+b.z)/2;
      const dx = b.x-a.x, dy = b.y-a.y, dz = b.z-a.z;
      switch (s.tag) {
        case 'garden-hall-wall': {
          const back = a.x === H.x0;
          this.box(back?'#f4eadd':cedar, x,y,z, dx,dy,dz);
          if (!this.near || back) break;
          for (let i=0; i<dx; i+=.47) this.box(beam, a.x+i+.06,y,z, .063,dy,dz+.042);
          break;
        }
        case 'garden-hall-divider': this.box(beam, x,y,z, dx,dy,dz); break;
        case 'garden-hall-boards': case 'garden-hall-floor': this.floorBoards(s); break;
        case 'garden-hall-rail': this.rail(s); break;
        case 'garden-hall-post': this.post(s); break;
        case 'garden-hall-stair': {
          const run = (stair.z1-stair.z0)/stair.steps;
          this.box(beam, x,y,a.z+run/2, dx,dy,run);
          this.box('#d09965', x,b.y-.022,a.z+run/2, dx+.012,.045,run+.012);
          if (this.near) this.box(gold, x,b.y-.022,a.z-.01, dx,.03,.021);
          break;
        }
        case 'garden-hall-screen': {
          // The fixed leaf has a paper light toward the centre and a cedar
          // end behind its lantern. The moving track slips into that pocket.
          const side = Math.sign(z-mid), edge = side>0?b.z:a.z;
          const span = Math.abs(edge-mid) - (H.post.z[2]-mid);
          this.box(beam, front-.154,y,edge-side*span/2, .096,dy,span);
          this.box(beam, front+.008,y,edge-side*span/2, .026,dy,span);
          if (this.near) {
            const n = Math.ceil(span/.16);
            for (let i=0; i<n; i++) this.box(i%3?'#844835':'#7d4934',front+.033,this.sill+1.49,edge-side*span*(i+.5)/n, .028,2.33,span/n-.012);
          }
          this.box(red, front+.032,this.sill+.31,edge-side*span/2, .044,.15,span);
          this.box(beam, front-.145,y,edge-side*span, .13,dy,.13);
          this.box(beam, front-.14,y,side>0?a.z:b.z, .13,dy,.083);
          break;
        }
      }
    }
    const under = this.upper-H.slab;
    this.box(beam, front-.117,under-.057,mid, .24,.116,width);
    this.box(ink, front-.096,this.sill+.032,mid, .263,.074,width);
    for (const h of [this.sill, this.upper]) {
      const top = h===this.upper ? this.soffitY : under;
      this.box(beam, H.x1-.278,top-.06,mid, .26,.138,width);
      if (h===this.sill) for (const s of sides) this.lamp(front+.024,top-.81,mid+s*5.63);
      if (!this.near) continue;
      for (let i=-3; i<=3; i++) this.box(beam, H.x0+H.wall/2,(h+top)/2,mid+i*2.23, H.wall+.104,top-h,.123);
      this.box(cedar, H.x0+H.wall/2,h+.327,mid, H.wall+.073,.652,width-.02);
      this.box(beam, H.x0+H.wall/2,h+.656,mid, H.wall+.103,.084,width);
    }
  }

  private room() {
    const x = H.stair.x1 + H.stair.divider, y = this.sill + scroll.bottom + scroll.height/2;
    for (const s of sides) {
      this.box(cedar, x+.05,y,mid+s*scroll.width/2, .09,scroll.height+.067,.082);
      this.box(cedar, x+.05,y+s*scroll.height/2,mid, .09,.085,scroll.width);
      if (!this.near) continue;
      // Shallow lacquer shelves and small tea bowls, not furniture across the way.
      this.box(beam, x+.063,this.sill+.332,mid+s*2.17, .126,.113,3.08);
      this.box(red, x+.073,this.sill+.405,mid+s*2.17, .145,.042,3.12);
      for (const u of [1.5, 2.75]) this.add(this.globe,ink,x+.078,this.sill+.46,mid+s*u,.121,.081,.15);
      this.lamp(x+.024,y+.37,mid+s*3.67);
    }
    for (let i=-2; i<=2; i++) this.box(cedar, x+.046,y,mid+i*scroll.width/5, .028,scroll.height,.026);
    // The round window above the painting, fitted to the back wall.
    const back = H.x0+H.wall, high = this.upper+1.53;
    this.add(new T.CircleGeometry(.94,32).rotateY(Math.PI/2),'#ffd898',back+.062,high,mid,1,1,1);
    if (this.near) {
      this.add(new T.TorusGeometry(.948,.058,5,32).rotateY(Math.PI/2),beam,back+.077,high,mid,1,1,1);
      for (const s of sides) this.box(beam, back+.091,high,mid+s*.59, .035,1.455,.04);
      for (const v of [-.48,-.35,.49]) this.box(beam,back+.096,high+v,mid,.032,.04,1.65);
    }
  }

  draw(parts: readonly Solid[], material: T.Material) {
    this.walls(parts);
    this.room();
    const half = H.roof.ridge/2+H.roof.wide*H.roof.courses;
    const length = width + H.roof.over*2;
    this.box('#a77c57',ridge,this.soffitY+.035,mid, half*2-1.3,.074,length-1.38);
    if (this.near) {
      for (let i=-14; i<=14; i++) this.box(beam,ridge,this.soffitY-.047,mid+i*.48, half*2-1.24,.103,.088);
      const leaves = deckMaples().rotateY(Math.PI/2);
      for (const z of [-5.1,-3.1,1.9,4.34]) {
        this.add(leaves,'#e29f42', H.x1-.61,this.sill+.009,mid+z, .9,1,1);
        this.add(leaves,'#e29f42', H.x1-1.27,this.sill+.009,mid+z+.63, .7,1,.69);
      }
    }
    this.litter(mapleRoof(this.near).translate(ridge,this.soffitY,mid),true);
    const mesh = this.mesh(material);
    mesh.name = this.near ? 'Maple hall · timber' : 'Maple hall · distant';
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.geometry.computeBoundingBox();
    return mesh;
  }
}

/** Both tiers and the entire room stand before the warm-up draw. No
 * material, asset or geometry is created by a camera or battle cue. */
export function mapleHall(parts: readonly Solid[], material: T.Material, sight: Sight) {
  const boards = parts.find(s => s.tag === 'garden-hall-boards');
  if (!boards) return;
  const floor = boards.box.max.y - H.boards;
  const timber = new Timber(true, floor);
  const near = timber.draw(parts, material), far = new Timber(false, floor).draw(parts, material);
  sight.staticBatch(near, timber.props);
  far.visible = false;
  const paper = maplePaper(floor);
  // One roof footprint shelters both floors from weather and drifting leaves.
  const bounds = near.geometry.boundingBox!;
  const cover = bounds.clone();
  cover.min.y = floor + H.deck + H.roof.under;
  return { near, far, bounds, cover, paper };
}
