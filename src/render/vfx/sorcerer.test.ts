import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, FireZoneView, GameEvents, ProjectileView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3, v3 } from '../../core/math';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { RainMarks } from './rainMarks';
import { fireDeck } from './fireDeck';
import { WATCH_V2 as W, WATCH_V2_TAGS as tags, watchV2Pieces } from '../../world/journey/watchV2';
import { InkVfx } from './index';
import { ROUND, Stamp } from './ink';
import { FLAMES, flameOf, handFlame, isTumbling, palmOf } from './sorcerer';

afterEach(() => vi.unstubAllGlobals());
const him = (o: Record<string, unknown> = {}) => ({ id: 5, kind: 'ninja', ninjaClass: 'sorcerer', pos: v3(0, 1.5, -6), vel: v3(0, 0, 0), yaw: 0, anim: 'levitate', height: 1.75, hp: 3, maxHp: 3, ...o }) as unknown as CharacterView;

/** The real InkVfx, and every colour in its batches this frame. */
function rig(palette?: string) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 2, 2); camera.updateMatrixWorld(true); if (palette) scene.userData.sorcererPalette = palette;
  vfx.attach(bus); vfx.init(scene, camera);
  const count = (color: T.Color) => ['Ink ribbons', 'Ink stamps', 'Ink drops', 'Ink decals'].reduce((n, name) => {
    const m = scene.getObjectByName(name) as T.InstancedMesh | undefined; if (!m?.instanceColor) return n;
    for (let i = 0; i < m.count; i++) if (Math.abs(m.instanceColor.getX(i) - color.r) + Math.abs(m.instanceColor.getY(i) - color.g) + Math.abs(m.instanceColor.getZ(i) - color.b) < 1e-4) n++;
    return n;
  }, 0);
  const player = { id: 1, kind: 'player', pos: v3(0, 0, 0), vel: v3(0, 0, 0), yaw: 0, anim: 'idle', height: 1.7, hp: 5, maxHp: 5, grounded: true } as CharacterView;
  let t = 0;
  const frame = (views: CharacterView[] = [], shots: ProjectileView[] = [], zones?: FireZoneView[]) => { t += 1 / 60; vfx.update(1 / 60, [player, ...views], t, shots, zones); };
  /** What burns on the ground (lowFire.ts): how many flames, how many of them his, and the colours his are drawn in. */
  const low = () => { const m = scene.getObjectByName('Low fire') as T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>, n = m.visible ? m.geometry.instanceCount : 0, a = m.geometry.getAttribute('aShape'), f = m.geometry.getAttribute('aFoot'); return { n, his: Array.from({ length: n }, (_, i) => a.getW(i)).filter(Boolean).length, at: Array.from({ length: n }, (_, i) => ({ x: f.getX(i), y: f.getY(i), z: f.getZ(i) })), u: m.material.uniforms }; };
  /** The small flames standing on the ground this frame, in one colour. */
  /** Is this (r, g, b) `color`, or `color` as it deepens toward his edge from afar? */
  const of = (r: number, g: number, b: number, color: T.Color) => { const e = flameOf(scene).edge, d = [e.r - color.r, e.g - color.g, e.b - color.b], l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, t = l > 0 ? Math.min(0.85, Math.max(0, ((r - color.r) * d[0] + (g - color.g) * d[1] + (b - color.b) * d[2]) / l)) : 0; return Math.abs(r - color.r - t * d[0]) + Math.abs(g - color.g - t * d[1]) + Math.abs(b - color.b - t * d[2]) < 1e-4; };
  const small = (color: T.Color, x = 0, z = 0, R = 99, top = 1) => { const m = scene.getObjectByName('Ink stamps') as T.InstancedMesh, tile = m.geometry.getAttribute('params'), q = new T.Matrix4(), out: { x: number; y: number; z: number }[] = []; for (let i = 0; i < m.count; i++) { if (tile.getY(i) !== Stamp.Bead || !of(m.instanceColor!.getX(i), m.instanceColor!.getY(i), m.instanceColor!.getZ(i), color)) continue; m.getMatrixAt(i, q); const [px, py, pz] = [q.elements[12], q.elements[13], q.elements[14]]; if (py < top && Math.hypot(px - x, pz - z) < R) out.push({ x: px, y: py, z: pz }); } return out; };
  return { bus, vfx, scene, count, frame, low, small, ctx };
}
it('shows only the overhead strike cue at the low spot, not on approach, during a spell or after departure', () => {
  const { frame, ctx, vfx, scene, count } = rig();
  const fill = vi.fn(); ctx.fillText = fill;
  const light = flameOf(scene);
  scene.userData.sorcererTips = new Map([[5, v3(0, 2, -5)]]);
  const draw = (view: CharacterView, visible = true) => {
    fill.mockClear(); frame([view]);
    vfx.drawScreen(ctx, 896, 414, 1, () => ({ visible, x: 440, y: 150 }));
    return fill.mock.calls.map(c => c[0]);
  };
  const charging = him({ castPhase: 'charge', castT: 0.9 });
  expect(draw(charging)).toEqual([]); expect(count(light.edge)).toBeGreaterThan(0);
  const objects = scene.children.length;
  expect(draw(him({ castPhase: 'land', castT: 0 }))).toEqual([]);
  const low = { castPhase: 'land', exposed: true, exposedLeft: 1, castT: 0.5 };
  expect(draw(him(low))).toEqual(['Strike now']);
  expect(ctx.lineWidth).toBe(5);
  expect(count(light.edge) + count(light.spark)).toBe(0);
  expect(scene.children.length).toBe(objects);
  expect((scene.getObjectByName('Ink stamps') as T.InstancedMesh).count).toBe(5);
  expect((scene.getObjectByName('Ink ribbons') as T.InstancedMesh).count).toBe(0);
  expect(draw(him(low), false)).toEqual([]);
  for (const other of [{ hp: 0 }, { presence: 0 }, { hidden: true }, { ninjaClass: 'archer' }]) {
    expect(draw(him({ ...low, ...other }))).toEqual([]);
  }
  expect(draw(charging)).toEqual([]); expect(count(light.edge)).toBeGreaterThan(0);
});

type At = { x: number; y: number; z: number };
/** The places of a bolt's mark as its thrower sends them (contract.ts, `places`): a grid of 0.2 m over the disc at `a` and the strip from `b`, 5 cm within its edge; `on`: what he stands on there, NaN where it does not harm him. */
const placesOf = (a: At, b: At | undefined, r: number, half: number, on: (x: number, z: number) => number) => { r -= 0.05; half -= 0.05; const out: number[] = [], long = b ? Math.hypot(a.x - b.x, a.z - b.z) : 0, ux = b ? (a.x - b.x) / long : 0, uz = b ? (a.z - b.z) / long : 1, side = Math.max(r, b ? half : 0); for (let u = -r; u <= long + 1e-6; u += 0.2) for (let v = -side; v <= side + 1e-6; v += 0.2) if (u * u + v * v <= r * r || (b && u >= 0 && Math.abs(v) <= half + 1e-6)) { const x = a.x - ux * u - uz * v, z = a.z - uz * u + ux * v, y = on(x, z); if (!Number.isNaN(y)) out.push(x, y, z); } return out; };
const ring = (ownerId: number, x: number, z = -6) => ({ ownerId, kind: 'fireRing', a: v3(x, 0, z), radius: 2.2, halfWidth: 0.7, duration: 1.7, dangerStart: 1.2, tellId: 1, litEvent: true, hurtHeight: 0.6 }) as GameEvents['groundTell'];
describe('gallery fire', () => {
  function gallery(y: number, edge = 6) {
    const fx = rig(), terrain = terrainFromFn(-16, -16, 1, 33, 33, () => 0);
    const solids = [{ box: box3(-6, y-.3, -12, edge, y, 0), tag: y === 3 ? 'bridge' : 'gallery' },
      { box: box3(-.45, y, -4.65, .45, y+4, -3.5) },
      { box: box3(-2.7, y, -7, -.7, y+1, -5), shape: 'cylinder' }];
    const physics = new PhysicsWorld({ terrain, solids, zones: [], rivers: [] } as unknown as Level);
    fx.vfx.setPhysics(physics);
    fx.vfx.setGroundSampler((x, z, h) => ({ y: physics.groundHeight(x, z, h+.5).y, normal: v3(0, 1, 0) }));
    const a = v3(0, y, -6), caster = him({ pos: v3(4, y+1, -6) });
    const valid = ({x,z}: {x:number;z:number}) => x < edge && !(Math.abs(x) < .45 && z > -4.65 && z < -3.5) && Math.hypot(x+1.7,z+6) >= 1;
    fx.frame([caster]);
    return { ...fx, a, caster, valid };
  }
  it.each([[26,6], [3,6], [26,.55]])('ring warning and lit feet on a %i m deck ending at x=%s, excluding the post and well', (y,edge) => {
    const {bus,frame,small,low,a,caster,valid} = gallery(y,edge);
    // The lip case replays Fire(5).warnRing(ctx, a, 1.7) at t=1/60 on this exact
    // 26 m fixture, deckY=26, spells.ts 5894e4612. Keep mechanics out of the renderer.
    const lip = 0.07692307692307693;
    bus.emit('groundTell', edge === .55 ? {
      ownerId: 5, kind: 'fireRing', a, deckY:y, radius: 2, halfWidth: .7, duration: 2.2, dangerStart: 1.7,
      hurtHeight: .6, startTime: 1/60, tellId: 1, litEvent: true,
      reach: [...Array(10).fill(lip), 1.3976228435536118, 1.3616490967832058, 1.3499999999999996,
        1.3616490967832058, 1.3976228435536118, ...Array(24).fill(2), ...Array(9).fill(lip)],
    } : { ...ring(5,0), a, deckY:y, reach: Array(96).fill(2.2) });
    frame([caster]);
    const places = small(FLAMES.ochre.heart,0,-6,3,y+1);
    expect(places.length).toBeGreaterThan(6);
    expect(places.every(p => valid(p) && p.y > y)).toBe(true);
    bus.emit('groundTellLit', { ownerId:5, tellId:1 }); frame([caster]); frame([caster]);
    expect(low().n).toBeGreaterThan(6); expect(low().at.every(valid)).toBe(true);
  });
  it.each([9,26])('cage spans never bridge a drop or solid on a %i m deck', y => {
    const {bus,frame,scene,a,caster,valid,low} = gallery(y,.55);
    bus.emit('groundTell', { ...ring(5,0), a, deckY:y, kind:'fireCage', radius:2, halfWidth:.3, hurtHeight:2.8 });
    frame([caster]);
    expect(low().n).toBe(0);
    const g = (scene.getObjectByName('Fire cage') as T.Mesh).geometry, p = g.getAttribute('position');
    expect(g.drawRange.count).toBeGreaterThan(12); expect(g.drawRange.count).toBeLessThan(g.index!.count);
    for (let i=0; i<g.drawRange.count; i++) {
      const j=g.index!.getX(i); expect(p.getY(j)).toBeCloseTo(y); expect(valid({x:p.getX(j),z:p.getZ(j)})).toBe(true);
    }
  });
  it('never infers a deck from a solid, whatever its area or height', () => {
    const terrain = terrainFromFn(-16,-16,1,33,33,()=>0);
    for (const [width,depth,y] of [[10,10,8], [.8,.8,1], [.8,10,26], [10,10,26]]) {
      const solids = [{box:box3(-width/2,y-.3,-depth/2,width/2,y,depth/2)}];
      const physics = new PhysicsWorld({terrain,solids,zones:[],rivers:[]} as unknown as Level);
      expect(fireDeck(physics,v3(0,y,0),2.2)).toBeUndefined();
      for (const dy of [-.25,0,.25]) expect(fireDeck(physics,v3(0,y,0),1.2,y+dy)!.height(0,0)).toBe(y);
      for (const dy of [-.26,.26]) expect(fireDeck(physics,v3(0,y,0),1.2,y+dy)!.height(0,0)).toBeNaN();
    }
  });
  it('marks the Watch gallery, narrow stair head and lookout at their own heights, not the well cap or roof', () => {
    const solids = watchV2Pieces().map((s,id) => ({...s,id}));
    const terrain = terrainFromFn(W.x-20,W.z-20,1,41,41,()=>0);
    const physics = new PhysicsWorld({terrain,solids,zones:[],rivers:[]} as unknown as Level);
    const {vfx,scene,frame,low} = rig(); vfx.setPhysics(physics);
    const centre = (tag: string) => {
      const {min,max} = solids.filter(s => s.tag === tag).sort((a,b) => b.box.max.y-a.box.max.y)[0].box;
      return v3((min.x+max.x)/2,max.y,(min.z+max.z)/2);
    };
    const y = W.gallery.y, landing = centre(tags.landing), bay = centre(tags.bay);
    const floor = fireDeck(physics, v3(W.x,y,W.z), 16, y)!;
    expect(floor.height(W.x,W.z)).toBeNaN(); // well
    expect(floor.height(W.x+4,W.z)).toBe(y); // below roof
    expect(floor.height(landing.x,landing.z)).toBeNaN(); // stair head needs its own height
    expect(floor.height(bay.x,bay.z)).toBeNaN(); // 0.6 m lower: separate announcement
    const rim = centre(tags.cover);
    expect(fireDeck(physics,bay,2,bay.y)!.height(rim.x,rim.z)).toBeNaN();
    const marks = [v3(W.x+4,y,W.z),landing,bay].map(p => ({...p,deckY:p.y,radius:1.2,left:.5,of:1}));
    const caster = him({pos:marks[0],rainMarks:marks});
    const zones = marks.map((pos,id) => ({id,pos,deckY:pos.deckY,radius:1.2,age:.5,duration:2,faction:'enemy' as const}));
    frame([caster],[],zones);
    const discs = (scene.getObjectByName('Deck rain discs') as T.Mesh<T.InstancedBufferGeometry>).geometry;
    const foot = discs.getAttribute('foot'), feet = Array.from({length:discs.instanceCount},(_,i) => foot.getY(i)-.025);
    for (const p of marks) {
      expect(feet.some(h => Math.abs(h-p.y)<.001)).toBe(true);
      expect(low().at.some(f => Math.hypot(f.x-p.x,f.z-p.z)<1 && Math.abs(f.y-p.y)<.1)).toBe(true);
    }
    expect(feet.every(h => h < rim.y && h < centre(tags.well).y && h < centre(tags.roof).y)).toBe(true);
    for (const tag of [tags.rail,tags.breakRail]) {
      const rail = centre(tag);
      expect(fireDeck(physics,rail,1.2,rail.y)!.height(rail.x,rail.z)).toBeNaN();
      caster.rainMarks = [{...rail,deckY:rail.y,radius:1.2,left:.5,of:1}]; frame([caster]);
      for (let i=0; i<discs.instanceCount; i++) expect(foot.getY(i)-.025).not.toBeCloseTo(rail.y);
    }
    expect(scene.getObjectByName('Rain embers')!.visible).toBe(false);
    caster.rainMarks = marks.map(({deckY,...m}) => m); frame([caster]);
    expect(scene.getObjectByName('Rain embers')!.visible).toBe(true);
    expect(scene.getObjectByName('Deck rain discs')!.visible).toBe(false);
  });
  it('keeps the original rain tiles on both sides of the seed 1 bridge lip', () => {
    const physics = new PhysicsWorld(buildJourney(1));
    const {vfx,frame,scene} = rig(), a = v3(16.6, 6.02, -146.5); // 10 cm inside the first bridge
    expect(physics.groundHeight(a.x, a.z, a.y+.5).solid?.tag).toBe('bridge');
    const sample = (x: number, z: number, h: number) => {
      const g = physics.groundHeight(x, z, h+.5);
      return { y:g.y, normal:g.solid ? v3(0,1,0) : physics.terrain.normal(x,z) };
    };
    const caster = him({pos:a, rainMarks:[{...a, radius:1.2, left:.5, of:1}]});
    vfx.setPhysics(physics); vfx.setGroundSampler(sample); frame([caster]);
    const original = new RainMarks(new T.Scene());
    original.update([caster], sample); // main's ground sampler, without deck selection
    const tiles = scene.getObjectByName('Rain embers') as T.Mesh<T.InstancedBufferGeometry>;
    expect(tiles.visible).toBe(true);
    expect(tiles.geometry.instanceCount).toBe(169);
    for (const name of ['foot','corners','tileData','heat'])
      expect(tiles.geometry.getAttribute(name).array).toEqual(original.mesh.geometry.getAttribute(name).array);
    expect(scene.getObjectByName('Deck rain discs')).toBeUndefined();
    original.dispose();
  }, 120000);
  it('clips gallery rain at the lip, post and well', () => {
    const y = 26, {frame,scene,a,caster} = gallery(y,.55);
    caster.rainMarks = [{...a, deckY:y, radius:2, left:1, of:2}]; frame([caster]);
    const discs = scene.getObjectByName('Deck rain discs') as T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
    const feet = discs.geometry.getAttribute('foot');
    expect(discs.geometry.instanceCount).toBe(1);
    expect(feet.getY(0)).toBeCloseTo(y + .025); expect(feet.getW(0)).toBe(2);
    const bounds = discs.material.uniforms.bounds.value.image.data as Float32Array;
    const shapes = Array.from({ length: discs.geometry.getAttribute('state').getY(0) }, (_, i) => bounds.slice(i*4,i*4+4));
    expect(shapes.some(([x,,w,h]) => h>0 && Math.abs(x+w-.55)<.001)).toBe(true); // lip
    expect(shapes.some(([,z,w,h]) => h<0 && w>0 && z>-5)).toBe(true); // post
    expect(shapes.some(([,z,w,h]) => h<0 && w===-1 && z===-6)).toBe(true); // round well
    expect(scene.getObjectByName('Rain embers')!.visible).toBe(false);
    caster.rainMarks = []; frame([caster]); expect(discs.visible).toBe(false);
  });
});
const CRIMSON = new T.Color('#a3241a'), LINE_RED = new T.Color('#e3310b'), HER_GOLD = new T.Color('#ffbd42');
const WARM = ['#ff6721', '#ffbd42', '#ffce59', '#ff8121', '#d21e0a', '#e3310b'].map(c => new T.Color(c));
const SCARLET = new T.Color('#d21e0a'), HER_ORANGE = new T.Color('#ff6721');

describe('the sorcerer\'s fire', () => {
  it('his four flames are nobody else\'s: far from every orange, red and gold, and from the Ronin\'s pale blues', () => {
    const taken = ['#d21e0a', '#ff6721', '#ffce59', '#ff8121', '#ff3d12', '#e3310b', '#ffbd42', '#b8e6f2', '#69dafa', '#62e4ff'].map(c => new T.Color(c));
    for (const [name, f] of Object.entries(FLAMES)) for (const c of [f.edge, f.body]) for (const o of taken)
      expect(Math.hypot(c.r - o.r, c.g - o.g, c.b - o.b), `${name} against #${o.getHexString()}`).toBeGreaterThan(0.35);
  });
  it('wears the palette Characters publishes; the chosen black and violet until it does, or for a name it does not know', () => {
    const s = new T.Scene(); expect(flameOf(s)).toBe(FLAMES.ochre); expect(flameOf(undefined)).toBe(FLAMES.ochre);
    s.userData.sorcererPalette = 'mulberry'; expect(flameOf(s)).toBe(FLAMES.mulberry); s.userData.sorcererPalette = 'pink'; expect(flameOf(s)).toBe(FLAMES.ochre);
  });
  it('the flame in his hand grows through the charge, goes with the release, and is out while he is struck, open to a blow or dead', () => {
    const at = (castPhase: string, castT: number) => handFlame(him({ castPhase, castT }));
    const grow = [handFlame(him()), at('charge', 0), at('charge', 0.3), at('charge', 0.7), at('charge', 1)];
    for (let i = 1; i < grow.length; i++) expect(grow[i]).toBeGreaterThan(grow[i - 1]);
    expect(at('charge', 1)).toBe(1); expect(at('release', 1)).toBeCloseTo(handFlame(him()), 9);
    for (const o of [{ hp: 0 }, { presence: 0 }, { anim: 'hurt' }, { anim: 'stagger' }, { exposed: true }]) expect(handFlame(him(o)), JSON.stringify(o)).toBe(0);
  });
  it('sits just over his own published palm; beside him before one is published', () => {
    const s = new T.Scene(), out = new T.Vector3(); s.userData.sorcererPalms = new Map([[5, v3(1, 2, 3)]]);
    expect(palmOf(s, him(), out).toArray()).toEqual([1, 2.12, 3]);
    s.userData.sorcererPalms = new Map(); palmOf(s, him(), out); expect(Math.hypot(out.x, out.z + 6)).toBeLessThan(0.7); expect(out.y).toBeGreaterThan(2);
  });
  it.each(['plum', 'teal', 'mulberry', 'ochre'] as const)('%s: his hand, his bolts and his patch burn in it, never in the Empress\'s orange', palette => {
    const { bus, count, frame, low } = rig(palette), f = FLAMES[palette];
    frame([him({ castPhase: 'charge', castT: 1 })]); expect(count(f.body)).toBeGreaterThan(0); expect(count(f.heart)).toBeGreaterThan(0);
    frame([him({ hp: 0 })]); const cold = count(f.body); expect(cold).toBe(0);
    bus.emit('throw', { ownerId: 5, projectileId: 90, pos: v3(0, 1, -5), vel: v3(0, 0, 14), kind: 'fireBolt' });
    const shot = { id: 90, kind: 'fireBolt', owner: 'enemy', pos: v3(0, 1, -4), vel: v3(0, 0, 14) } as unknown as ProjectileView;
    frame([him({ hp: 0 })], [shot]); expect(count(f.body)).toBeGreaterThan(0); expect(count(HER_ORANGE)).toBe(0);
    bus.emit('fireZone', { id: 70, ownerId: 5, faction: 'enemy', pos: v3(1, 0, -4), radius: 0.75, duration: 2.5 } as GameEvents['fireZone']);
    const zone = { id: 70, pos: v3(1, 0, -4), radius: 0.75, duration: 2.5, age: 0.2, faction: 'enemy' } as FireZoneView;
    const his = () => { const l = low(); expect(l.n).toBeGreaterThan(8); expect(l.his).toBe(l.n); expect(l.u.uEdge.value.equals(f.edge)).toBe(true); expect(l.u.uBody.value.equals(f.body)).toBe(true); for (const c of [...WARM, SCARLET]) expect(count(c), c.getHexString()).toBe(0); };
    frame([him({ hp: 0 })], [], [zone]); his();
    // He dies while it burns, and leaves the scene: it is still his.
    for (let i = 0; i < 40; i++) frame([], [], [{ ...zone, age: 0.3 + i / 60 }]);
    his();
  });
  it('keeps all twelve half-metre balls above a ring and twelve patches; no spray on landing', () => {
    const { bus, frame, scene, vfx, low } = rig();
    const views = [him()]; frame(views);
    bus.emit('groundTell', { ...ring(5, 0), duration: 30, dangerStart: 29 });
    const shots = Array.from({ length: 12 }, (_, i) => {
      const pos = v3(i - 5.5, 1.5, -5), vel = v3(0, -1, 7);
      bus.emit('throw', { ownerId: 5, projectileId: 90 + i, pos, vel, kind: 'fireBolt' });
      return { id: 90 + i, kind: 'fireBolt', owner: 'enemy', pos, vel, spin: 0, stuck: false } as ProjectileView;
    });
    const zones = shots.map(({ pos }, i) => {
      const zone = { id: 200 + i, ownerId: 5, faction: 'enemy', pos: v3(pos.x, 0, -4 - (i % 3) * 3), radius: 1.5, duration: 30, hurtHeight: 0.6 } as GameEvents['fireZone'];
      bus.emit('fireZone', zone); return { ...zone, age: 0.4 } as FireZoneView;
    });
    frame(views, shots, zones);
    const m = scene.getObjectByName('Ink stamps') as T.InstancedMesh, tile = m.geometry.getAttribute('params'), q = new T.Matrix4();
    let heads = 0;
    for (let i = 0; i < m.count; i++) if (tile.getY(i) === Stamp.Orb) {
      m.getMatrixAt(i, q); if (Math.abs(Math.hypot(q.elements[0], q.elements[1], q.elements[2]) - 0.5) < 1e-6) heads++;
    }
    expect(heads).toBe(12); expect(low().his).toBeGreaterThan(0);
    const spray = vi.spyOn(vfx as unknown as { scatter(): void }, 'scatter');
    bus.emit('projectileImpact', { projectileId: 90, pos: zones[0].pos, normal: v3(0, 1, 0), onEntity: false });
    bus.emit('fireZone', { id: 500, ownerId: 5, faction: 'enemy', pos: zones[0].pos, radius: 1.5, duration: 3 } as GameEvents['fireZone']);
    expect(spray).not.toHaveBeenCalled();
  });
  it('his ring: small flames in his colours over the whole disc it will burn, none past it; lit, it burns in them; no red and no orange, before or after', () => {
    for (const palette of ['mulberry', 'ochre'] as const) {
      const { bus, count, frame, low, small } = rig(palette), f = FLAMES[palette], v = him({ castPhase: 'release', castT: 1, castPattern: 'ring' }), none = () => { for (const c of [...WARM, SCARLET, CRIMSON, LINE_RED, HER_GOLD]) expect(count(c), c.getHexString()).toBe(0); };
      frame([v]); bus.emit('groundTell', { ...ring(5, 3), radius: 2, reach: Array.from({ length: 96 }, () => 2) } as GameEvents['groundTell']);
      for (let i = 0; i < 60; i++) { frame([v]); const at = [...small(f.small, 3, -6, 6), ...small(f.spark, 3, -6, 6)]; expect(at.length, `frame ${i}`).toBeGreaterThan(20); for (const q of at) expect(Math.hypot(q.x - 3, q.z + 6)).toBeLessThan(2.05); expect(low().n).toBe(0); none();
        if (i % 20 === 0) for (let r = 0; r <= 1.9; r += 0.3) for (let k = 0; k < 16; k++) { const x = 3 + r * Math.cos(k * Math.PI / 8), z = -6 + r * Math.sin(k * Math.PI / 8); expect(Math.min(...at.map(q => Math.hypot(q.x - x, q.z - z))), `frame ${i}, ${r.toFixed(1)} m`).toBeLessThan(1.1); } }
      bus.emit('groundTellLit', { ownerId: 5, tellId: 1 }); frame([v]); frame([v]); const l = low(); expect(l.n).toBeGreaterThan(40); expect(l.his).toBe(l.n); for (const q of l.at) expect(Math.hypot(q.x - 3, q.z + 6)).toBeLessThan(2); none();
    }
  });
  it('a bolt of his that will leave a fire: small flames where it will land from the moment it is thrown, then his patch in the same places; cut, they go out', () => {
    const f = FLAMES.ochre, disc = { ownerId: 5, kind: 'fireDisc', tellId: 8, litEvent: true, a: v3(2, 0, -5), radius: 0.75, dangerStart: 0.5, duration: 0.5, hurtHeight: 0.6 } as GameEvents['groundTell'], v = him({ hp: 3 });
    for (const cut of [false, true]) {
      const { bus, frame, low, small } = rig(), there = () => [...small(f.small, 2, -5, 3), ...small(f.spark, 2, -5, 3)]; frame([v]); expect(there()).toHaveLength(0);
      bus.emit('groundTell', disc); frame([v]); expect(there().length).toBeGreaterThan(4); for (let i = 0; i < 20; i++) { frame([v]); for (const q of there()) expect(Math.hypot(q.x - 2, q.z + 5)).toBeLessThan(0.76); expect(low().n).toBe(0); }
      if (cut) { bus.emit('groundTellCancel', { ownerId: 5, tellId: 8 }); for (let i = 0; i < 14; i++) frame([v]); expect(there()).toHaveLength(0); expect(low().n).toBe(0); continue; }
      bus.emit('groundTellLit', { ownerId: 5, tellId: 8 }); bus.emit('fireZone', { id: 80, ownerId: 5, faction: 'enemy', pos: v3(2, 0, -5), radius: 0.75, duration: 2.5, dangerStart: 0.5, hurtHeight: 0.6 } as GameEvents['fireZone']); bus.emit('groundTellEnd', { ownerId: 5, tellId: 8 });
      frame([v]); expect(there().length).toBeGreaterThan(4); expect(low().n).toBe(0); for (let i = 0; i < 32; i++) frame([v]); expect(there()).toHaveLength(0); const l = low(); expect(l.n).toBeGreaterThan(8); expect(l.his).toBe(l.n);
    }
  });
  describe('a bolt of his that hits and sets nothing alight (`burns: false`)', () => {
    const f = FLAMES.ochre, v = him({ hp: 3 }), tell = (o: object = {}) => ({ ownerId: 5, kind: 'fireDisc', tellId: 8, litEvent: true, a: v3(2, 0, -5), radius: 0.6, dangerStart: 0.8, duration: 0.8, ...o }) as GameEvents['groundTell'];
    type Inside = { encounters: { water: (x: number, z: number) => number; clearTo: () => number }; sample: (x: number, z: number) => { y: number; normal: { x: number; y: number; z: number } } };
    const stage = (o: { water?: (x: number) => number; ground?: (x: number) => number } = {}) => { const r = rig(), i = r.vfx as unknown as Inside; r.frame([v]); if (o.water) i.encounters.water = x => o.water!(x); if (o.ground) i.sample = x => ({ y: o.ground!(x), normal: { x: 0, y: 1, z: 0 } }); return { ...r, there: () => [...r.small(f.small, 2, -5, 3), ...r.small(f.spark, 2, -5, 3)] }; };
    const land = (r: ReturnType<typeof stage>) => { r.bus.emit('groundTellLit', { ownerId: 5, tellId: 8 }); r.bus.emit('groundTellEnd', { ownerId: 5, tellId: 8 }); };
    it('until it lands it is the very same warning as one that will burn: every small flame of it, on every frame (the Lead)', () => {
      const a = stage(), b = stage(); a.bus.emit('groundTell', tell()); b.bus.emit('groundTell', tell({ burns: false }));
      for (let i = 0; i < 47; i++) { a.frame([v]); b.frame([v]); const now = b.there(); expect(now.length, `frame ${i}`).toBeGreaterThan(4); expect(now).toEqual(a.there()); }
    });
    it('it lands: one flare, no burning flame at any moment, and nothing left after a third of a second; called off, the same', () => {
      for (const off of [false, true]) { const r = stage(); r.bus.emit('groundTell', tell({ burns: false })); for (let i = 0; i < 20; i++) r.frame([v]); if (off) r.bus.emit('groundTellCancel', { ownerId: 5, tellId: 8 }); else land(r); r.frame([v]); expect(r.there().length).toBeGreaterThan(4); for (let i = 0; i < 20; i++) { r.frame([v]); expect(r.low().n, `frame ${i}`).toBe(0); } expect(r.there()).toHaveLength(0); }
    });
    it('over water it stands on the surface, and on both halves of a spot by a bank, whether the bank burns afterwards or not: the bolt hits there. The fire it leaves lies on the bank alone', () => {
      const water = (x: number) => (x < 2 ? 0.4 : NaN), ground = (x: number) => (x < 2 ? -1.2 : 0.45), at = v3(2, 0.4, -5);
      const r = stage({ water, ground }); r.bus.emit('groundTell', tell({ a: at, burns: false })); let wet = 0, dry = 0; for (let i = 0; i < 30; i++) { r.frame([v]); for (const q of r.there()) { if (q.x < 2) wet++; else dry++; expect(q.y).toBeGreaterThan(0.4); expect(q.y).toBeLessThan(1); } } expect(wet).toBeGreaterThan(60); expect(dry).toBeGreaterThan(60);
      const burns = stage({ water, ground }), same = stage({ water, ground }); burns.bus.emit('groundTell', tell({ a: at })); same.bus.emit('groundTell', tell({ a: at, burns: false })); for (let i = 0; i < 30; i++) { burns.frame([v]); same.frame([v]); expect(burns.there(), `frame ${i}`).toEqual(same.there()); }
      burns.bus.emit('groundTellLit', { ownerId: 5, tellId: 8 }); burns.bus.emit('fireZone', { id: 80, ownerId: 5, faction: 'enemy', pos: at, radius: 0.75, duration: 2, hurtHeight: 0.6 } as GameEvents['fireZone']); burns.bus.emit('groundTellEnd', { ownerId: 5, tellId: 8 }); for (let i = 0; i < 20; i++) { burns.frame([v]); expect(burns.low().n).toBeGreaterThan(3); for (const q of burns.there()) expect(q.x).toBeGreaterThan(1.9); }
    });
    it('it stands on the places its thrower sends and nowhere else, whether they burn or not: a wall across it, a stretch of water, a ledge at its side', () => {
      for (const burns of [true, false]) for (const b of [undefined, v3(2, 0, -8.2)]) { const r = stage(), radius = burns ? 0.75 : 0.6, places = placesOf(v3(2, 0, -5), b, radius, 0.6, (x, z) => (x > 2.3 ? NaN : z < -6 ? 0.4 : 0)); r.bus.emit('groundTell', tell({ radius, places, ...(burns ? {} : { burns }), ...(b ? { b, halfWidth: 0.6 } : {}) })); let n = 0;
        for (let i = 0; i < 30; i++) { r.frame([v]); const all = [...r.small(f.small), ...r.small(f.spark)]; for (const q of all) { n++; let best = 9, y = 0; for (let k = 0; k < places.length; k += 3) { const d = Math.hypot(places[k] - q.x, places[k + 2] - q.z); if (d < best) { best = d; y = places[k + 1]; } } expect(best).toBeLessThan(0.16); expect(q.x, 'none past the wall, however thin').toBeLessThan(2.3); expect(q.y - y).toBeGreaterThan(0); expect(q.y - y).toBeLessThan(0.6); }
          for (let k = 0; k < places.length; k += 3) expect(Math.min(...all.map(q => Math.hypot(places[k] - q.x, places[k + 2] - q.z))), `frame ${i}`).toBeLessThan(0.45); } expect(n).toBeGreaterThan(100); }
      const none = stage(); none.bus.emit('groundTell', tell({ places: [] })); for (let i = 0; i < 10; i++) { none.frame([v]); expect(none.there()).toHaveLength(0); }
    });
    it('each looks as his bolt does: ink round a deep violet body, a small light heart low in it, one of each on the very same place, no wider than it was (the captain)', () => {
      const r = stage(), inkOf = new T.Color('#1d1214'), body = f.spark.clone().lerp(f.edge, 0.85), all = (c: T.Color) => { const m = r.scene.getObjectByName('Ink stamps') as T.InstancedMesh, tile = m.geometry.getAttribute('params'), q = new T.Matrix4(), out: { x: number; y: number; z: number; w: number; h: number; at: number }[] = []; for (let i = 0; i < m.count; i++) { if (tile.getY(i) !== Stamp.Bead || Math.abs(m.instanceColor!.getX(i) - c.r) + Math.abs(m.instanceColor!.getY(i) - c.g) + Math.abs(m.instanceColor!.getZ(i) - c.b) > 1e-4) continue; m.getMatrixAt(i, q); const e = q.elements; if (Math.hypot(e[12] - 2, e[14] + 5) > 1.2 || e[13] > 1) continue; out.push({ x: e[12], y: e[13], z: e[14], w: Math.hypot(e[0], e[1], e[2]), h: Math.hypot(e[4], e[5], e[6]), at: i }); } return out; };
      r.bus.emit('groundTell', tell()); let n = 0; for (let i = 0; i < 30; i++) { r.frame([v]); const [a, b, c] = [all(inkOf), all(body), all(f.heart)]; expect(a).toHaveLength(b.length); expect(c).toHaveLength(b.length); n += b.length;
        b.forEach((q, k) => { expect(Math.hypot(a[k].x - q.x, a[k].z - q.z)).toBeLessThan(1e-5); expect(Math.hypot(c[k].x - q.x, c[k].z - q.z)).toBeLessThan(1e-5); expect(a[k].w).toBeGreaterThan(q.w); expect(q.w).toBeGreaterThan(2 * c[k].w); expect(c[k].y).toBeLessThan(q.y); expect(a[k].w, 'the widest it was before: 0.35').toBeLessThan(0.37); expect(q.h).toBeLessThan(0.75); });
        if (b.length) { expect(Math.max(...a.map(q => q.at))).toBeLessThan(Math.min(...b.map(q => q.at))); expect(Math.max(...b.map(q => q.at))).toBeLessThan(Math.min(...c.map(q => q.at))); } } expect(n).toBeGreaterThan(200);
    });
    it('a gate shuts in the throw (`groundTellPlaces`): on that very frame no flame is left behind it, all before it stay; it opens again and they are back; another mark keeps its own', () => {
      for (const burns of [true, false]) { const r = stage(), b = v3(2, 0, -8.2), radius = burns ? 0.75 : 0.6, all = placesOf(v3(2, 0, -5), b, radius, 0.6, () => 0), some = all.filter((_, k) => all[k - (k % 3)] < 2.1), seen = () => [...r.small(f.small), ...r.small(f.spark)], behind = () => seen().filter(q => q.x > 2.1).length;
        r.bus.emit('groundTell', tell({ b, halfWidth: 0.6, radius, places: all, ...(burns ? {} : { burns }) })); for (let i = 0; i < 20; i++) r.frame([v]); expect(behind()).toBeGreaterThan(4);
        r.bus.emit('groundTellPlaces', { ownerId: 5, tellId: 99, places: [] }); r.frame([v]); expect(behind(), 'not its own').toBeGreaterThan(4);
        r.bus.emit('groundTellPlaces', { ownerId: 5, tellId: 8, places: some }); for (let i = 0; i < 12; i++) { r.frame([v]); expect(behind(), `frame ${i + 1}`).toBe(0); expect(seen().length).toBeGreaterThan(8); }
        r.bus.emit('groundTellPlaces', { ownerId: 5, tellId: 8, places: all }); for (let i = 0; i < 8; i++) r.frame([v]); expect(behind()).toBeGreaterThan(4);
        r.bus.emit('groundTellPlaces', { ownerId: 5, tellId: 8, places: [] }); r.frame([v]); expect(r.there()).toHaveLength(0); }
    });
    it('a thin leaf shuts right across the spot where it lands, close behind the last places left: no flame stands past it, by not so much as a hand (Sol on 1fba6aee)', () => {
      for (const burns of [true, false]) { const r = stage(), b = v3(2, 0, -8.2), radius = burns ? 0.75 : 0.6, all = placesOf(v3(2, 0, -5), b, radius, 0.6, () => 0), leaf = burns ? -5.66 : -5.61, some = all.filter((_, k) => all[k - (k % 3) + 2] < leaf); expect(some.length).toBeGreaterThan(30); expect(Math.max(...some.filter((_, k) => k % 3 === 2))).toBeCloseTo(leaf - 0.04, 6); expect(all.length).toBeGreaterThan(some.length);
        r.bus.emit('groundTell', tell({ b, halfWidth: 0.6, radius, places: all, ...(burns ? {} : { burns }) })); for (let i = 0; i < 7; i++) r.frame([v]); r.bus.emit('groundTellPlaces', { ownerId: 5, tellId: 8, places: some });
        for (let i = 0; i < 40; i++) { r.frame([v]); const now = [...r.small(f.small), ...r.small(f.spark)]; expect(now.length, `frame ${i}`).toBeGreaterThan(4); expect(Math.max(...now.map(q => q.z)), `burns ${burns}, frame ${i}`).toBeLessThan(leaf + 1e-6); } }
    });
    describe('and its slant: the strip on which it hits as it comes in (`b`, `halfWidth`; the captain has approved its look)', () => {
      const a = v3(2, 0, -5), H = 0.6, slants: [string, ReturnType<typeof v3>][] = [['short', v3(2.6, 0, -6.1)], ['as mostly', v3(1, 0, -8.2)], ['the longest', v3(-3, 0, -10.7)]];
      const strip = (b: ReturnType<typeof v3>, o: object = {}) => tell({ a, b, halfWidth: H, ...o }), flames = (r: ReturnType<typeof rig>, top?: number) => [...r.small(f.small, 0, 0, 99, top), ...r.small(f.spark, 0, 0, 99, top)];
      const at = (b: ReturnType<typeof v3>) => { const long = Math.hypot(a.x - b.x, a.z - b.z), ux = (a.x - b.x) / long, uz = (a.z - b.z) / long; return { long, of: (q: { x: number; z: number }) => ({ u: (q.x - b.x) * ux + (q.z - b.z) * uz, v: (q.z - b.z) * ux - (q.x - b.x) * uz }), point: (u: number, v: number) => ({ x: b.x + ux * u - uz * v, z: b.z + uz * u + ux * v }) }; };
      it.each([['level ground', () => 0], ['a slope of 30 %', z => 0.3 * (z + 5)], ['a stair, 0.25 m a step, down to where it lands', z => -0.25 * Math.floor((z + 5) / 0.4)], ['a stair up', z => 0.25 * Math.floor((z + 5) / 0.4)]] as [string, (z: number) => number][])('%s: wherever he stands on it he touches a flame, on every frame (the Lead: no gap wider than his body)', (name, ground) => {
        const worst: number[] = []; for (const long of [1.3, 2.2, 3.3]) for (const burns of [undefined, false]) { const b = v3(2, ground(-5 - long), -5 - long), r = rig(), i = r.vfx as unknown as Inside; r.frame([v]); i.sample = ((_x: number, z: number) => ({ y: ground(z), normal: { x: 0, y: 1, z: 0 } })) as Inside['sample'];
          const at = v3(2, ground(-5), -5), radius = burns === false ? 0.6 : 0.75; r.bus.emit('groundTell', strip(b, { a: at, radius, places: placesOf(at, b, radius, 0.6, (_x, z) => ground(z)), ...(burns === false ? { burns } : {}) })); let far = 0; for (let k = 0; k < 46; k++) { r.frame([v]); const all = flames(r, 9); for (const q of all) { const v = Math.abs(q.x - 2), u = q.z + 5; expect(Math.min(Math.hypot(v, u) - radius, Math.max(v - 0.6, u)), 'none on the very edge, where a bolt may pass him').toBeLessThan(-0.03); } if (k < 6) continue; for (let u = 0; u <= long; u += 0.1) for (const off of [-0.55, -0.3, 0, 0.3, 0.55]) far = Math.max(far, Math.min(...all.map(q => Math.hypot(q.x - 2 - off, q.z + 5 + u)))); } worst.push(far); }
        console.log(`${name}: the nearest drawn flame at worst ${worst.map(q => q.toFixed(2)).join(' ')} m off`); expect(Math.max(...worst)).toBeLessThan(0.6);
      });
      it('wherever he stands on it there is a flame beside him, on every frame; none stands outside it; more of them toward the landing', () => {
        for (const [name, b] of slants) for (const burns of [undefined, false]) { const r = stage(), s = at(b); r.bus.emit('groundTell', strip(b, burns === false ? { burns } : {})); let far = 0, near = 0, first = 0, last = 0, sum = 0, n = 0; const where: number[] = [];
          for (let i = 0; i < 46; i++) { r.frame([v]); const all = flames(r); expect(all.length, `${name}, frame ${i}`).toBeGreaterThan(8);
            for (const q of all) { const { u, v: off } = s.of(q); if (Math.hypot(q.x - a.x, q.z - a.z) < 0.9) continue; expect(Math.abs(off), `${name}: beside it`).toBeLessThan(H); expect(u, `${name}: before it`).toBeGreaterThan(-0.05); expect(u).toBeLessThan(s.long); (u < s.long / 3 ? () => first++ : u > s.long / 3 * 2 ? () => last++ : () => {})(); where.push(off); }
            for (let u = 0; u <= s.long; u += 0.25) for (const off of [-0.45, 0, 0.45]) { const p = s.point(u, off), d = Math.min(...all.map(q => Math.hypot(q.x - p.x, q.z - p.z))); far = Math.max(far, d); sum += d; n++; if (d < 0.6) near++; } }
          console.log(`the slant, ${name} (${s.long.toFixed(1)} m${burns === false ? ', burns nothing' : ''}): the nearest flame ${(sum / n).toFixed(2)} m off, at worst ${far.toFixed(2)}, within 0.6 m ${(100 * near / n).toFixed(1)} %; first third ${first}, last third ${last}`);
          expect(far, name).toBeLessThan(1.2); expect(near / n, name).toBeGreaterThan(0.85); if (s.long > 5) expect(last / (s.long / 3 - 0.9), 'per metre').toBeGreaterThan(1.3 * first / (s.long / 3)); if (s.long > 2) { const sides = [-1, -0.33, 0.33].map(k => where.filter(q => q >= k * H && q < (k + 0.67) * H).length / where.length); for (const part of sides) expect(part, `${name}: strewn over its whole width, in no row`).toBeGreaterThan(0.18); } }
      });
      it('it goes with the hit, whether the ground then burns or not; and called off, with the rest', () => {
        for (const how of ['burns', 'burns nothing', 'called off']) { const b = slants[1][1], s = at(b), r = stage(), on = () => flames(r).filter(q => s.of(q).u < s.long - 0.95).length; r.bus.emit('groundTell', strip(b, how === 'burns nothing' ? { burns: false } : {})); for (let i = 0; i < 30; i++) r.frame([v]); expect(on(), how).toBeGreaterThan(3);
          if (how === 'called off') r.bus.emit('groundTellCancel', { ownerId: 5, tellId: 8 }); else land(r); r.frame([v]); if (how !== 'called off') expect(on(), how).toBe(0); for (let i = 0; i < 14; i++) r.frame([v]); expect(on(), how).toBe(0); }
      });
      it('without one the spot is what it was, flame for flame; on the water the strip stands on the surface', () => {
        const x = stage(), y = stage(); x.bus.emit('groundTell', tell()); y.bus.emit('groundTell', tell({ b: v3(1.9, 0, -5.1), halfWidth: H })); for (let i = 0; i < 40; i++) { x.frame([v]); y.frame([v]); expect(flames(y)).toEqual(flames(x)); }
        const w = stage({ water: () => 0.4, ground: () => -1 }), b = v3(1, 0.4, -8.2); w.bus.emit('groundTell', tell({ a: v3(2, 0.4, -5), b, halfWidth: H, burns: false })); let n = 0; for (let i = 0; i < 40; i++) { w.frame([v]); for (const q of flames(w)) { expect(q.y).toBeGreaterThan(0.4); n++; } } expect(n).toBeGreaterThan(400);
      });
    });
  });
  it('the same for anyone else\'s thrown fire, in the fire\'s own colours; it goes out by itself if nothing is ever heard of it', () => {
    const { bus, frame, small, low } = rig(), boss = { ...him({ id: 3 }), kind: 'shogun', ninjaClass: undefined, boss: 'shogun' } as unknown as CharacterView, spark = new T.Color('#ffce59'), there = () => small(spark, 2, -5, 3).length; frame([boss]);
    bus.emit('groundTell', { ownerId: 3, kind: 'fireDisc', tellId: 1, litEvent: true, a: v3(2, 0, -5), radius: 2.2, dangerStart: 0.3, duration: 0.3 } as GameEvents['groundTell']); frame([boss]); expect(there()).toBeGreaterThan(12); expect(small(FLAMES.ochre.small, 2, -5, 3)).toHaveLength(0);
    for (let i = 0; i < 48; i++) frame([boss]); expect(there()).toBe(0); expect(low().n).toBe(0);
  });
  it('his wind-up glints in his violet, never in the fire orange', () => {
    const { bus, count, frame } = rig(), v = him({ castPhase: 'charge', castT: 0.5, telegraph: 'fire', grounded: false }); frame([v]); const calm = count(FLAMES.ochre.spark);
    bus.emit('enemyTelegraph', { enemyId: 5, pos: v.pos, kind: 'fire', duration: 1.2 }); for (let i = 0; i < 20; i++) frame([v]);
    expect(count(FLAMES.ochre.spark)).toBeGreaterThan(calm); for (const c of WARM) expect(count(c), c.getHexString()).toBe(0);
  });
  it('rain follows the throw through hang, casts only the player shadow, and splashes only on ground impact', () => {
    const { bus, scene, vfx, frame } = rig(), caster = him({ castPattern: 'fan' });
    vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) }));
    const decals = scene.getObjectByName('Ink decals') as T.InstancedMesh;
    const stamps = scene.getObjectByName('Ink stamps') as T.InstancedMesh;
    const shot: ProjectileView = { id: 123, pos: v3(0, 4, -6), vel: v3(0, 16, 0), kind: 'fireBolt', owner: 'enemy', spin: 0, stuck: false };
    frame([caster]); const before = decals.count;
    bus.emit('throw', { ownerId: 5, projectileId: shot.id, kind: shot.kind, pos: shot.pos, vel: shot.vel });
    for (let i = 0; i < 40; i++) { shot.pos.y += .25; frame([caster], [shot]); }
    shot.vel.y = 0;
    for (let i = 0; i < 48; i++) frame([caster], [shot]);
    expect(decals.count).toBe(before + 1);
    expect(decals.geometry.getAttribute('params').getY(before)).toBe(Stamp.Bead);
    const hanging = stamps.count; shot.vel.y = -9;
    for (let i = 0; i < 26; i++) { shot.pos.y -= .15; frame([caster], [shot]); }
    expect(stamps.count).toBeGreaterThan(hanging + 10);
    bus.emit('projectileImpact', { projectileId: shot.id, pos: v3(0, 0, -6), normal: v3(0, 1, 0), onEntity: false });
    frame([caster], []); expect(decals.count).toBe(before);
    const splash = () => Array.from({ length: stamps.count }, (_, i) => stamps.geometry.getAttribute('params').getY(i)).filter(k => k === Stamp.Orb).length;
    expect(splash()).toBe(9);
    for (let i = 0; i < 22; i++) frame([caster], []);
    expect(splash()).toBe(0);
  });
  it('a lit storm pool has taller central flames, a short rim and one wind', () => {
    const { bus, frame, scene, low } = rig(), v = him();
    const patch = { id: 70, ownerId: 5, faction: 'enemy', pos: v3(0, 0, -5), radius: 1.5, duration: 9, hurtHeight: 0.6 } as GameEvents['fireZone'];
    frame([v]); bus.emit('fireZone', patch);
    for (let i = 0; i < 5; i++) frame([v], [], [{ ...patch, age: 1 } as FireZoneView]);
    const shape = (scene.getObjectByName('Low fire') as T.Mesh).geometry.getAttribute('aShape');
    const { at } = low(); expect(at.length).toBeGreaterThan(12); expect(at.length).toBeLessThan(21);
    let peak = 0;
    at.forEach(({ x, z }, i) => {
      const h = shape.getY(i); peak = Math.max(peak, h);
      expect(h).toBeGreaterThanOrEqual(0.5); expect(h).toBeLessThanOrEqual(1.1);
      if (Math.hypot(x, z + 5) > 1.25) expect(h).toBeLessThan(0.61);
      expect(shape.getZ(i) / h).toBeCloseTo(shape.getZ(0) / shape.getY(0), 5);
    });
    expect(peak).toBeGreaterThan(0.85);
  });
  it('seven casters at once: every ring is warned and every ring is lit; the pool never takes a live one', () => {
    const { bus, vfx, scene, frame, low } = rig(), all = Array.from({ length: 7 }, (_, i) => him({ id: 20 + i, pos: v3(6 * i - 18, 1.5, -14) }));
    const live = () => (vfx as unknown as { warnings: { remaining: number; owner: number }[] }).warnings.filter(w => w.remaining > 0).map(w => w.owner).sort();
    frame(all); for (const v of all) bus.emit('groundTell', ring(v.id, v.pos.x, -14)); const ink = scene.getObjectByName('Ink stamps') as T.InstancedMesh; for (let i = 0; i < 70; i++) { frame(all); expect(ink.count, `frame ${i}`).toBeLessThan(ink.instanceMatrix.count); }
    expect(live()).toEqual(all.map(v => v.id));
    for (const v of all) bus.emit('groundTellLit', { ownerId: v.id, tellId: 1 }); frame(all); frame(all);
    expect(live()).toEqual(all.map(v => v.id)); expect(low().n).toBeGreaterThan(7 * 40); expect(low().n).toBeLessThan(1500);
    const stamps = scene.getObjectByName('Ink stamps') as T.InstancedMesh; // (and none of their strokes were cut off)
    expect(stamps.count).toBeLessThan(stamps.instanceMatrix.count);
  });
  it('struck in the air: his flame bursts once and ink whirls round him; the whirl ends with it, and the flame comes back', () => {
    const { bus, scene, count, frame } = rig(), f = FLAMES.ochre, ribbons = () => (scene.getObjectByName('Ink ribbons') as T.InstancedMesh).count;
    frame([him({ castPhase: 'charge', castT: 0.6 })]); const calm = ribbons(); expect(count(f.heart)).toBeGreaterThan(0); expect(count(f.spark)).toBe(0);
    const hurt = him({ anim: 'hurt', grounded: false }); expect(isTumbling(hurt)).toBe(true);
    bus.emit('enemyTelegraph', { enemyId: 5, pos: v3(0, 1.5, -6), kind: 'fire', duration: 0 }); frame([hurt]);
    expect(count(f.heart)).toBe(0); expect(ribbons()).toBe(calm + 6); const burst = count(f.spark); expect(burst).toBeGreaterThan(10);
    frame([hurt]); expect(count(f.spark)).toBeLessThanOrEqual(burst); // (one burst, not one a frame)
    frame([him()]); expect(ribbons()).toBe(calm); expect(count(f.heart)).toBeGreaterThan(0);
    expect(isTumbling(him({ anim: 'hurt', grounded: true }))).toBe(false); expect(isTumbling(him({ anim: 'hurt', grounded: false, hp: 0 }))).toBe(false);
    // A light blow while he charges only sets him back: no whirl, and his fire stays; a heavy one throws him out of it.
    const light = him({ anim: 'hurt', grounded: false, castPhase: 'charge', castT: 0.6 }); expect(isTumbling(light)).toBe(false); expect(handFlame(light)).toBe(handFlame(him({ castPhase: 'charge', castT: 0.6 }))); expect(handFlame(light)).toBeGreaterThan(0);
    const heavy = him({ anim: 'stagger', grounded: false, castPhase: undefined }); expect(isTumbling(heavy)).toBe(true); expect(handFlame(heavy)).toBe(0);
  });
  it('killed in the air: his fire goes out, and he lands in one puff of dust', () => {
    const { scene, count, frame } = rig(), all = () => ['Ink stamps', 'Ink drops', 'Ink ribbons'].reduce((n, m) => n + (scene.getObjectByName(m) as T.InstancedMesh).count, 0);
    frame([him({ grounded: false })]); frame([him({ grounded: false, hp: 0 })]); expect(count(FLAMES.ochre.heart)).toBe(0); const falling = all();
    const down = him({ grounded: true, hp: 0 }); frame([down]); const puff = all(); expect(puff).toBeGreaterThan(falling + 10);
    for (let i = 0; i < 5; i++) frame([down]); expect(all()).toBeLessThanOrEqual(puff);
  });
  it.each([['deep water: a splash', 0.8, 0, true], ['water too shallow to float him: dust', 0.25, 0, false], ['a deck over deep water: dust', 0.8, 3, false], ['dry ground: dust', NaN, 0, false]])('killed over %s', (_, depth, over, wet) => {
    const { vfx, scene, frame } = rig(), all = () => ['Ink stamps', 'Ink drops', 'Ink ribbons'].reduce((n, m) => n + (scene.getObjectByName(m) as T.InstancedMesh).count, 0);
    vfx.setPhysics({ waterAt: () => (depth === depth ? { surfaceY: 0, depth } : null), querySolids: () => [], groundHeight: () => ({ y: over, solid: null }) } as never);
    frame([him({ grounded: false })]); frame([him({ grounded: false, hp: 0 })]); const falling = all();
    frame([him({ grounded: true, hp: 0, pos: v3(0, over, -6) })]); const marks = all() - falling; if (wet) expect(marks).toBeGreaterThan(130); else { expect(marks).toBeGreaterThan(10); expect(marks).toBeLessThan(60); }
  });
  it('anyone else\'s bolt and patch keep the fire\'s own colours', () => {
    const { bus, count, frame, low } = rig('plum'), red = { ...him({ id: 6 }), ninjaClass: 'blade' } as CharacterView;
    frame([red]); bus.emit('throw', { ownerId: 6, projectileId: 91, pos: v3(0, 1, -5), vel: v3(0, 0, 14), kind: 'fireBolt' });
    bus.emit('fireZone', { id: 71, ownerId: 6, faction: 'enemy', pos: v3(1, 0, -4), radius: 0.75, duration: 2.5 } as GameEvents['fireZone']);
    frame([red], [{ id: 91, kind: 'fireBolt', owner: 'enemy', pos: v3(0, 1, -4), vel: v3(0, 0, 14) } as unknown as ProjectileView], [{ id: 71, pos: v3(1, 0, -4), radius: 0.75, duration: 2.5, age: 0.2, faction: 'enemy' } as FireZoneView]);
    expect(count(FLAMES.plum.body)).toBe(0); expect(count(HER_ORANGE)).toBeGreaterThan(0); expect(low().n).toBeGreaterThan(8); expect(low().his).toBe(0);
  });
});

const f0 = FLAMES.ochre;
/** Her rings on a28513b2, which the user approved: after 0.5, 1 and 1.5 s, how many pictures and how far they lie from the middle of the world, summed. */
const APPROVED = [[1906, 15486, 1749, 14501, 48, 308], [550, 3385, 340, 2116, 48, 289], [1212, 10946, 1096, 10168, 36, 254]];
describe('his fire says where it will burn, and nothing else does (Sol on caea3f9d)', () => {
  /** What lies flat on the ground this frame: decals, and stamps laid on the stone. */
  const laid = (scene: T.Scene) => { const m = scene.getObjectByName('Ink stamps') as T.InstancedMesh, q = new T.Matrix4(); let n = (scene.getObjectByName('Ink decals') as T.InstancedMesh).count; for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, q); const e = q.elements; if (Math.abs(e[9]) > 0.8 * Math.hypot(e[8], e[9], e[10])) n++; } return n; };
  const floor = () => ({ y: 0, normal: v3(0, 1, 0) }), all = (scene: T.Scene) => (scene.getObjectByName('Ink stamps') as T.InstancedMesh).count;
  it('nothing is laid on the ground while a bolt, its patch or his ring only warns: the small flames alone', () => {
    const f = FLAMES.ochre, { bus, vfx, scene, frame, small } = rig(); vfx.setGroundSampler(floor); frame([him()]);
    bus.emit('groundTell', { ownerId: 5, kind: 'fireDisc', a: v3(1, 0, -4), radius: 0.75, duration: 0.7, dangerStart: 0.7, tellId: 3, litEvent: true } as GameEvents['groundTell']); let seen = 0;
    for (let i = 0; i < 40; i++) { frame([him()]); expect(laid(scene), `bolt, frame ${i}`).toBe(0); seen += small(f.spark).length; } expect(seen).toBeGreaterThan(200);
    bus.emit('groundTellLit', { ownerId: 5, tellId: 3 } as GameEvents['groundTellLit']); bus.emit('fireZone', { id: 70, ownerId: 5, faction: 'enemy', pos: v3(1, 0, -4), radius: 0.75, duration: 2.5, dangerStart: 0.5 } as GameEvents['fireZone']);
    for (let i = 0; i < 25; i++) { frame([him()], [], [{ id: 70, pos: v3(1, 0, -4), radius: 0.75, duration: 2.5, age: i / 60, dangerStart: 0.5, faction: 'enemy' } as FireZoneView]); expect(laid(scene), `its grace, frame ${i}`).toBe(0); }
    const other = rig(); other.vfx.setGroundSampler(floor); other.frame([him()]); other.bus.emit('groundTell', ring(5, 0)); seen = 0;
    for (let i = 0; i < 60; i++) { other.frame([him()]); expect(laid(other.scene), `ring, frame ${i}`).toBe(0); seen += other.small(f.small).length; } expect(seen).toBeGreaterThan(500);
  });
  it('his great ring warns in the look of his bolt too: ink, a deep violet body and a light heart to every small flame, and from no place in it is the next more than 0.6 m off, with one ring of 8 m and with two (the captain, the Lead)', () => {
    const inkOf = new T.Color('#1d1214'), body = f0.spark.clone().lerp(f0.edge, 0.85);
    for (const rings of [1, 2]) { const { bus, vfx, frame, scene } = rig(); vfx.setGroundSampler(floor); const all = Array.from({ length: rings }, (_, i) => him({ id: 5 + i })); frame(all); for (let i = 0; i < rings; i++) bus.emit('groundTell', { ...ring(5 + i, 30 * i), radius: 8, halfWidth: 0.7, duration: 2, dangerStart: 1.5 } as GameEvents['groundTell']);
      const seen = (c: T.Color) => { const m = scene.getObjectByName('Ink stamps') as T.InstancedMesh, par = m.geometry.getAttribute('params'), e = m.instanceMatrix.array, out: number[][] = []; for (let i = 0; i < m.count; i++) if (par.getY(i) === Stamp.Bead && Math.abs(m.instanceColor!.getX(i) - c.r) + Math.abs(m.instanceColor!.getY(i) - c.g) + Math.abs(m.instanceColor!.getZ(i) - c.b) < 1e-4 && all.some((_, o) => Math.abs(Math.hypot(e[16 * i + 12] - 30 * o, e[16 * i + 14] + 6) - 8) < 1.3)) out.push([e[16 * i + 12], e[16 * i + 14], par.getX(i)]); return out; }; let worst = 0; // (his hand and his staff have the same ink and light)
      for (let k = 0; k < 88; k++) { frame(all); if (k < 40 || k % 6) continue; const b = seen(body); expect(b.length).toBeGreaterThan(400 * rings); expect(seen(inkOf)).toHaveLength(b.length); expect(seen(f0.heart)).toHaveLength(b.length); expect(seen(f0.small), 'none of the pale ones').toHaveLength(0);
        for (let w = 0; w < 160; w++) { const th = w * 2.399, r = 7.3 + 1.4 * ((w * 0.618) % 1), x = 30 * (w % rings) + r * Math.cos(th), z = -6 + r * Math.sin(th); worst = Math.max(worst, Math.min(...b.filter(q => q[2] > 0.25).map(q => Math.hypot(q[0] - x, q[1] - z)))); } }
      console.log(`${rings} ring(s) of 8 m: the next small flame at most ${worst.toFixed(2)} m off`); expect(worst).toBeLessThan(0.6); }
  });
  it('his ring as he really casts it (2 m, closing in to its middle): from no place on the whole disc is the next small flame more than 0.6 m off', () => {
    const { bus, vfx, frame, scene } = rig(), body = f0.spark.clone().lerp(f0.edge, 0.85); vfx.setGroundSampler(floor); frame([him()]); bus.emit('groundTell', { ...ring(5, 0), radius: 2, halfWidth: 0.7, duration: 1.7, dangerStart: 1.2 } as GameEvents['groundTell']); let worst = 0;
    for (let k = 0; k < 70; k++) { frame([him()]); if (k < 24) continue; const m = scene.getObjectByName('Ink stamps') as T.InstancedMesh, par = m.geometry.getAttribute('params'), e = m.instanceMatrix.array, b: number[][] = []; for (let i = 0; i < m.count; i++) if (par.getX(i) > 0.25 && Math.abs(m.instanceColor!.getX(i) - body.r) + Math.abs(m.instanceColor!.getY(i) - body.g) + Math.abs(m.instanceColor!.getZ(i) - body.b) < 1e-4) b.push([e[16 * i + 12], e[16 * i + 14]]);
      for (let w = 0; w < 200; w++) { const th = w * 2.399, r = 2.65 * Math.sqrt((w + 0.5) / 200), x = r * Math.cos(th), z = -6 + r * Math.sin(th); worst = Math.max(worst, Math.min(...b.map(q => Math.hypot(q[0] - x, q[1] - z)))); } }
    console.log(`his ring of 2 m: the next small flame at most ${worst.toFixed(2)} m off, over the whole disc`); expect(worst).toBeLessThan(0.6);
  });
  it('three rings of 8 m at once, his or hers, and seven: a bolt that comes last still has every small flame, and every ring its part, all round it', () => {
    const f = FLAMES.ochre, bolt = (bus: EventBus<GameEvents>) => bus.emit('groundTell', { ownerId: 5, kind: 'fireDisc', a: v3(1, 0, -4), radius: 0.75, duration: 0.8, dangerStart: 0.8, tellId: 30, litEvent: true } as GameEvents['groundTell']);
    let most = 0; for (const [many, whose] of [[3, 'his'], [3, 'hers'], [7, 'his'], [5, 'hers']] as const) { const [one, two] = whose === 'his' ? [f.small, f.spark] : [new T.Color('#ffb340'), new T.Color('#ff7a2a')], { bus, vfx, frame, small, scene } = rig(); vfx.setGroundSampler(floor); const casters = Array.from({ length: many }, (_, i) => him({ id: 5 + i, ...(whose === 'hers' && i ? { ninjaClass: 'red' } : {}) })); frame(casters); if (whose === 'hers') casters.push(him({ id: 5 + many, ninjaClass: 'red' })); const rings = whose === 'hers' ? casters.slice(1) : casters; frame(casters); for (const v of rings) bus.emit('groundTell', { ...ring(v.id, 40 * (v.id - 4), -40), radius: 8, halfWidth: 1.1 }); bolt(bus); const lone = rig(); lone.vfx.setGroundSampler(floor); lone.frame([him()]); bolt(lone.bus);
      for (let i = 0; i < 40; i++) { frame(casters); lone.frame([him()]); const mine = [...small(f.small, 1, -4, 1), ...small(f.spark, 1, -4, 1)]; expect(mine.length, `${many} rings (${whose}), frame ${i}`).toBe([...lone.small(f.small, 1, -4, 1), ...lone.small(f.spark, 1, -4, 1)].length); expect(mine.length).toBeGreaterThan(4);
        if (i > 6) for (const v of rings) { const x = 40 * (v.id - 4), at = [...small(one, x, -40, 9.2), ...small(two, x, -40, 9.2)]; for (let q = 0; q < 4; q++) expect(at.filter(o => Math.floor((Math.atan2(o.z + 40, o.x - x) / Math.PI + 1) * 2) % 4 === q).length, `${many} rings (${whose}), ring ${v.id}, quarter ${q}, frame ${i}`).toBeGreaterThan(5); } }
      most = Math.max(most, all(scene)); } expect(most).toBeLessThan(6500);
  });
  it('ground that burns already takes nothing from a warning elsewhere; and with seven rings and 440 other landings at once, the last bolt is never dark', () => {
    const f = FLAMES.ochre, own = (r: ReturnType<typeof rig>) => [...r.small(f.small, 1, -4, 1), ...r.small(f.spark, 1, -4, 1)].length, bolt = (r: ReturnType<typeof rig>) => r.bus.emit('groundTell', { ownerId: 5, kind: 'fireDisc', a: v3(1, 0, -4), radius: 0.75, duration: 0.8, dangerStart: 0.8, tellId: 9000, litEvent: true } as GameEvents['groundTell']);
    const lone = rig(), amid = rig(), full = rig(); for (const r of [lone, amid, full]) { r.vfx.setGroundSampler(floor); r.frame([him()]); }
    for (let i = 0; i < 24; i++) amid.bus.emit('fireZone', { id: 100 + i, ownerId: 5, faction: 'enemy', pos: v3(-60 + 5 * i, 0, -30), radius: 2.2, duration: 9 } as GameEvents['fireZone']); const zones = Array.from({ length: 24 }, (_, i) => ({ id: 100 + i, pos: v3(-60 + 5 * i, 0, -30), radius: 2.2, duration: 9, age: 0.2, faction: 'enemy' }) as FireZoneView);
    const casters = Array.from({ length: 7 }, (_, i) => him({ id: 5 + i })); full.frame(casters); for (const v of casters) full.bus.emit('groundTell', { ...ring(v.id, 40 * (v.id - 4), -40), radius: 8, halfWidth: 1.1 });
    for (let i = 0; i < 440; i++) full.bus.emit('groundTell', { ownerId: 6, kind: 'fireDisc', a: v3(-50 + 2.5 * (i % 40), 0, -70 - 2.5 * Math.floor(i / 40)), radius: 0.75, duration: 0.8, dangerStart: 0.8, tellId: 100 + i, litEvent: true } as GameEvents['groundTell']);
    for (const r of [lone, amid, full]) bolt(r); let least = Infinity; for (let i = 0; i < 46; i++) { lone.frame([him()]); amid.frame([him()], [], zones.map(z => ({ ...z, age: 0.2 + i / 60 }))); full.frame(casters); expect(own(amid), `beside burning ground, frame ${i}`).toBe(own(lone)); least = Math.min(least, own(full)); }
    console.log('LEAST of the last bolt, among 440 landings and seven rings: ' + least); expect(least).toBeGreaterThan(0);
  });
  it('once it burns, the ground under his fire is that of the Empress\'s, which the user approved: nothing on it that hers has not, burning, burnt out and in the ring', () => {
    const phases: Record<string, number[]> = {}; for (const [who, v] of [['hers', him({ ninjaClass: 'red' })], ['his', him()]] as const) { const { bus, vfx, scene, frame } = rig(); vfx.setGroundSampler(floor); frame([v]); const most = { burning: 0, 'burnt out': 0, ring: 0 };
      bus.emit('fireZone', { id: 70, ownerId: 5, faction: 'enemy', pos: v3(1, 0, -4), radius: 0.75, duration: 0.8 } as GameEvents['fireZone']); for (let i = 0; i < 260; i++) { frame([v]); const k = i < 45 ? 'burning' : i < 52 ? undefined : 'burnt out'; if (k) most[k] = Math.max(most[k], laid(scene)); } expect(laid(scene), `${who}: gone`).toBe(0);
      bus.emit('groundTell', ring(5, 0)); for (let i = 0; i < 71; i++) frame([v]); bus.emit('groundTellLit', { ownerId: 5, tellId: 1 } as GameEvents['groundTellLit']); for (let i = 0; i < 28; i++) { frame([v]); most.ring = Math.max(most.ring, laid(scene)); } phases[who] = Object.values(most); }
    console.log('LAID burning, burnt out, ring: ' + JSON.stringify(phases)); expect(phases.hers).toEqual([2, 1, 48]); phases.his.forEach((n, i) => expect(n).toBeLessThanOrEqual(phases.hers[i]));
  });
  it('the run is over: he stands frozen in his charge, and neither his staff nor his palm burns under the results', () => {
    const f = FLAMES.ochre, { bus, vfx, scene, count, frame } = rig(), tips = new Map([[5, new T.Vector3(0.9, 3.4, -14)]]), over = () => { const x = vfx as unknown as { charges: unknown[]; farSigns: unknown[] }; return x.charges.length + x.farSigns.length; }, v = him({ pos: v3(0, 1.5, -14), castPhase: 'charge', castT: 1, telegraph: 'fire' });
    for (const staff of [true, false]) { scene.userData.sorcererTips = staff ? tips : new Map(); bus.emit('runStart', {} as GameEvents['runStart']); frame([v]); expect(count(f.edge) + over()).toBeGreaterThan(0); if (staff) expect(over()).toBe(2); bus.emit('runEnd', {} as GameEvents['runEnd']); expect(over()).toBe(0); for (let i = 0; i < 5; i++) { frame([v]); expect(count(f.edge) + count(f.body) + over()).toBe(0); } }
  });
  it('a gate opens beside his burning ground: flames stand behind it on that frame, and none when it has shut', () => {
    const { bus, vfx, frame, low } = rig(); vfx.setGroundSampler(floor); let shut = true, version = 1; const at = 1.2;
    vfx.setPhysics({ raycast: (a: { x: number }, b: { x: number }) => (shut && (a.x - at) * (b.x - at) < 0 ? { t: (at - a.x) / (b.x - a.x) } : null), waterAt: () => null, lineOfSight: () => true, dynamicVersion: () => version, dynamicSolids: () => [] } as unknown as Parameters<InkVfx['setPhysics']>[0]);
    bus.emit('fireZone', { id: 70, ownerId: 5, faction: 'enemy', pos: v3(1, 0, -4), radius: 0.75, duration: 9 } as GameEvents['fireZone']); let age = 0;
    const behind = () => { frame([him()], [], [{ id: 70, pos: v3(1, 0, -4), radius: 0.75, duration: 9, age: age += 1 / 60, faction: 'enemy' } as FireZoneView]); return low().at.filter(q => q.x > at + 0.1).length; };
    for (let i = 0; i < 20; i++) expect(behind()).toBe(0); shut = false; version++; expect(behind()).toBeGreaterThan(3); shut = true; version++; expect(behind()).toBe(0);
  });
  it('the Empress\'s narrow ring, and one that a wall cuts short, warn and close exactly as approved', () => {
    const sum = (halfWidth: number, radius: number, reach?: number[]) => { const { bus, vfx, scene, frame } = rig(), q = new T.Matrix4(), out: number[] = []; vfx.setGroundSampler(floor); frame(); bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', a: v3(0, 0, -6), radius, halfWidth, duration: 1.7, dangerStart: 1.2, tellId: 1, hurtHeight: 0.6, reach } as GameEvents['groundTell']);
      for (let i = 1; i <= 90; i++) { frame(); if (i % 30) continue; const m = scene.getObjectByName('Ink stamps') as T.InstancedMesh; let at = 0; for (let k = 0; k < m.count; k++) { m.getMatrixAt(k, q); at += Math.hypot(q.elements[12], q.elements[13], q.elements[14]); } out.push(all(scene), Math.round(at)); } return out; };
    const cut = Array.from({ length: 96 }, (_, i) => (i < 24 ? 3 : 8));
    expect([sum(0.4, 8), sum(0.7, 2.2), sum(1.1, 8, cut)]).toEqual(APPROVED);
  });
  it('from frame to frame his light uses its own records again, and is asked for in sight once', () => {
    const { vfx, scene, frame } = rig(); scene.userData.sorcererTips = new Map([[5, new T.Vector3(0.9, 3.4, -30)]]); let asked = 0; vfx.setPhysics({ raycast: () => null, waterAt: () => null, lineOfSight: () => { asked++; return true; }, dynamicVersion: () => 0, dynamicSolids: () => [] } as unknown as Parameters<InkVfx['setPhysics']>[0]);
    const v = him({ pos: v3(0, 1.5, -30), castPhase: 'charge', castT: 1, telegraph: 'fire' }), x = vfx as unknown as { charges: object[]; farSigns: object[] }; frame([v]); const [a, b] = [x.charges[0], x.farSigns[0]]; expect(a && b).toBeTruthy(); asked = 0; frame([v]); expect(x.charges[0]).toBe(a); expect(x.farSigns[0]).toBe(b); expect(asked).toBe(1);
  });
});
describe('where the plants must lie flat for his flames to be seen (`scene.userData.pressed`, World Art\'s groundCover.ts)', () => {
  type Flat = { count: number; list: { a: T.Vector3; b: T.Vector3; radius: number; strength: number }[] };
  it('from the throw until it is out: the spot and its strip, then the ground that burns; nothing before, nothing after', () => {
    const { bus, vfx, scene, frame } = rig(), flat = () => scene.userData.pressed as Flat, a = v3(2, 0, -5), b = v3(1, 0, -8.2); vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) })); frame([him()]); expect(flat().count).toBe(0);
    bus.emit('groundTell', { ownerId: 5, kind: 'fireDisc', a, b, halfWidth: 0.85, radius: 0.75, duration: 0.5, dangerStart: 0.5, tellId: 3, litEvent: true } as GameEvents['groundTell']);
    for (let i = 0; i < 29; i++) { frame([him()]); expect(flat().count).toBe(1); const p = flat().list[0]; expect([p.a.x, p.a.z, p.b.x, p.b.z, p.radius, p.strength]).toEqual([2, -5, 1, -8.2, 0.85, 1]); }
    bus.emit('groundTellLit', { ownerId: 5, tellId: 3 } as GameEvents['groundTellLit']); bus.emit('fireZone', { id: 70, ownerId: 5, faction: 'enemy', pos: a, radius: 0.75, duration: 1 } as GameEvents['fireZone']); bus.emit('groundTellEnd', { ownerId: 5, tellId: 3 } as GameEvents['groundTellEnd']);
    frame([him()]); expect(flat().count).toBe(1); expect(flat().list[0].b.z).toBe(-5); expect(flat().list[0].radius).toBe(0.75); for (let i = 0; i < 70; i++) frame([him()]); expect(flat().count).toBe(0);
    bus.emit('fireZone', { id: 71, ownerId: 1, faction: 'player', pos: a, radius: 2, duration: 1 } as GameEvents['fireZone']); frame([him()]); expect(flat().count, 'his own fire warns nobody').toBe(0);
  });
  it.each(['playerRespawn', 'runEnd', 'runStart'] as const)('%s empties it at once, before any further frame, and it stays empty', what => {
    const { bus, vfx, scene, frame } = rig(), flat = () => scene.userData.pressed as Flat; vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) })); frame([him()]);
    bus.emit('groundTell', { ownerId: 5, kind: 'fireDisc', a: v3(2, 0, -5), radius: 0.75, duration: 1, dangerStart: 1, tellId: 3, litEvent: true } as GameEvents['groundTell']); bus.emit('fireZone', { id: 70, ownerId: 5, faction: 'enemy', pos: v3(-2, 0, -5), radius: 0.75, duration: 3 } as GameEvents['fireZone']);
    frame([him()]); expect(flat().count).toBe(2); bus.emit(what, { pos: v3(), at: 0, result: {}, rank: null } as never); expect(flat().count).toBe(0); for (let i = 0; i < 5; i++) { frame([him()]); expect(flat().count).toBe(0); }
  });
  it.each(['playerRespawn', 'runEnd', 'runStart'] as const)('%s: a patch from before it, still in the game\'s list on the frames after, presses nothing', what => {
    const { bus, vfx, scene, frame } = rig(), flat = () => scene.userData.pressed as Flat, old = { id: 70, ownerId: 5, faction: 'enemy', pos: v3(-2, 0, -5), radius: 0.75, duration: 9, age: 1 } as unknown as FireZoneView; vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) })); frame([him()], [], [old]); expect(flat().count).toBe(1);
    bus.emit(what, { pos: v3(), at: 0, result: {}, rank: null } as never); expect(flat().count).toBe(0); for (let i = 0; i < 5; i++) { frame([him()], [], [old]); expect(flat().count, `frame ${i + 1}`).toBe(0); }
    // (gone from the list once, its number may be another patch's: that one presses them again; under the results nothing does)
    frame([him()], [], []); frame([him()], [], [{ ...old, age: 0 }]); expect(flat().count).toBe(what === 'runEnd' ? 0 : 1);
  });
  it('under the results no patch burns again, though the game hands its frozen list in on every frame; the next run\'s burn as ever', () => {
    const { bus, vfx, frame, low } = rig(), patch = { id: 70, ownerId: 5, faction: 'enemy', pos: v3(-2, 0, -5), radius: 0.75, duration: 9, age: 1 } as unknown as FireZoneView; vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) })); for (let i = 0; i < 5; i++) frame([him()], [], [patch]); expect(low().n).toBeGreaterThan(8);
    bus.emit('runEnd', { result: {}, rank: null } as never); for (let i = 0; i < 30; i++) { frame([him()], [], [patch]); expect(low().n, `frame ${i + 1} of the results`).toBe(0); }
    bus.emit('runStart', { at: 0 } as never); frame([him()], [], [{ ...patch, id: 71 }]); frame([him()], [], [{ ...patch, id: 71 }]); expect(low().n).toBeGreaterThan(8);
  });
  it('the 24 nearest to him and no more, in the same records from frame to frame', () => {
    const { bus, vfx, scene, frame } = rig(), flat = () => scene.userData.pressed as Flat; vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) })); frame([him()]);
    for (let i = 0; i < 40; i++) bus.emit('groundTell', { ownerId: 5, kind: 'fireDisc', a: v3(0, 0, -50 + i), radius: 0.75, duration: 2, dangerStart: 2, tellId: i, litEvent: true } as GameEvents['groundTell']); frame([him()]); const list = flat().list, first = list[0]; expect(flat().count).toBe(24); expect(Math.min(...list.slice(0, 24).map(p => p.a.z))).toBe(-34); frame([him()]); expect(flat().list[0]).toBe(first); expect(list).toHaveLength(24);
  });
});

describe('his small flames far from the camera (the Lead: the outer streaks must be found as easily as the middle one)', () => {
  type Flame3 = { x: number; foot: number; z: number; wide: number; tall: number };
  /** The small flames of one mark `m` metres before the camera (which stands at z 2 and looks along -z), of every colour, frame by frame. */
  const mark = (m: number, ownerId = 5) => { const { bus, vfx, scene, frame } = rig(), q = new T.Matrix4(), out: Flame3[][] = []; vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) })); frame([him()]); bus.emit('groundTell', { ownerId, kind: 'fireDisc', a: v3(2, 0, 2 - m), radius: 0.6, burns: false, duration: 1, dangerStart: 1, tellId: 3, litEvent: true } as GameEvents['groundTell']);
    for (let i = 0; i < 40; i++) { frame([him()]); const mesh = scene.getObjectByName('Ink stamps') as T.InstancedMesh, tile = mesh.geometry.getAttribute('params'), now: Flame3[] = []; for (let k = 0; k < mesh.count; k++) { if (tile.getY(k) !== Stamp.Bead) continue; mesh.getMatrixAt(k, q); const e = q.elements, x = e[12], z = e[14]; if (Math.hypot(x - 2, z - 2 + m) > 1) continue; const wide = Math.hypot(e[0], e[1], e[2]), tall = Math.hypot(e[4], e[5], e[6]); now.push({ x, z, wide, tall, foot: e[13] - tall / 2 }); } out.push(now); } return out; };
  const mean = (f: Flame3[][], of: (q: Flame3) => number) => { const all = f.flat(); return all.reduce((a, q) => a + of(q), 0) / all.length; };
  it('up to 9 m they are as small as approved; from 16 m on more than twice as tall, no wider, on the same places and feet', () => {
    const near = mark(6), eight = mark(8), far = mark(18); expect(near.flat().length).toBeGreaterThan(200); expect(far.flat().length / near.flat().length).toBeGreaterThan(0.85);
    const size = (f: Flame3[][]) => [mean(f, q => q.wide), mean(f, q => q.tall)]; const [w, t] = size(near), [w8, t8] = size(eight), [W, H] = size(far); expect(Math.abs(t8 / w8 - t / w)).toBeLessThan(0.15); expect(H / W).toBeGreaterThan(2 * t / w); expect(H / W).toBeLessThan(2.6 * t / w); expect(W).toBeLessThan(1.1 * w);
    for (const q of far.flat()) expect(Math.hypot(q.x - 2, q.z + 16)).toBeLessThan(0.61); expect(Math.abs(mean(far, q => q.foot) - mean(near, q => q.foot))).toBeLessThan(0.08);
  });
});

describe('a mark at the feet of a player whose own cover hides it from the camera (`scene.userData.hiddenMark`; the Lead: 15 of 40 hits in the stables\' yard with no flame seen)', () => {
  /** He stands at the origin (`rig`); `hides` = where something solid stands between the camera and the ground. */
  const yard = (hides: (x: number, z: number) => boolean) => {
    const { bus, vfx, scene, frame } = rig(); (vfx as unknown as { cameraClear: (p: { x: number; z: number }) => boolean }).cameraClear = p => !hides(p.x, p.z); vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) }));
    return { bus, step: () => frame([him()]), sign: scene.userData.hiddenMark as { on: boolean; at: { x: number; y: number; z: number } } };
  };
  const at = (x: number, z: number, tellId = 3) => ({ ownerId: 5, kind: 'fireDisc', a: v3(x, 0, z), radius: 0.6, burns: false, duration: 1, dangerStart: 1, tellId, litEvent: true }) as GameEvents['groundTell'];
  it('it is said from the first frame of the mark to its last, without a break, and where; called off or under the results, no more', () => {
    for (const end of ['groundTellCancel', 'runEnd'] as const) { const r = yard(() => true); r.step(); expect(r.sign.on).toBe(false); r.bus.emit('groundTell', at(0.3, 0.2)); for (let i = 0; i < 50; i++) { r.step(); expect(r.sign.on, `frame ${i}`).toBe(true); expect(Math.hypot(r.sign.at.x - 0.3, r.sign.at.z - 0.2)).toBeLessThan(0.2); }
      r.bus.emit(end, (end === 'runEnd' ? {} : { ownerId: 5, tellId: 3 }) as never); r.step(); expect(r.sign.on, end).toBe(false); }
  });
  it('nothing opens where it need not: a mark in the open, one of which enough is seen past the edge of the crate, one 3 m from him', () => {
    for (const [name, hides, z] of [['open', () => false, 0], ['the edge', (x: number) => x > 0.35, 0], ['3 m off', () => true, -3.7]] as [string, (x: number) => boolean, number][]) { const r = yard(hides); r.step(); r.bus.emit('groundTell', at(0, z)); for (let i = 0; i < 40; i++) { r.step(); expect(r.sign.on, `${name}, frame ${i}`).toBe(false); } }
    const most = yard(x => x > -0.3); most.step(); most.bus.emit('groundTell', at(0, 0)); most.step(); expect(most.sign.on).toBe(true); expect(most.sign.at.x).toBeGreaterThan(0);
  });
});

describe('the feet of his small flames, seen from near (the captain, on a phone)', () => {
  const fires: [string, GameEvents['groundTell']][] = [
    ['a mark', { ownerId: 5, kind: 'fireDisc', a: v3(2, 0, -4), radius: 0.6, burns: false, duration: 1, dangerStart: 1, tellId: 3, litEvent: true } as GameEvents['groundTell']],
    ['his ring', { ownerId: 5, kind: 'fireRing', a: v3(2, 0, -4), radius: 2, halfWidth: 0.7, duration: 1.7, dangerStart: 1.2, tellId: 4, litEvent: true } as GameEvents['groundTell']]];
  it.each(fires)('%s: none is cut off by the ground, all of them end in a round heel', (_name, e) => {
    const { bus, vfx, scene, frame } = rig(), q = new T.Matrix4(), body = f0.spark.clone().lerp(f0.edge, 0.85); let seen = 0, low = 9, blunt = 0; vfx.setGroundSampler(() => ({ y: 0, normal: v3(0, 1, 0) })); frame([him()]); bus.emit('groundTell', e);
    for (let i = 0; i < 50; i++) { frame([him()]); const m = scene.getObjectByName('Ink stamps') as T.InstancedMesh, par = m.geometry.getAttribute('params'); for (let k = 0; k < m.count; k++) {
      if (par.getY(k) !== Stamp.Bead || Math.abs(m.instanceColor!.getX(k) - body.r) + Math.abs(m.instanceColor!.getY(k) - body.g) + Math.abs(m.instanceColor!.getZ(k) - body.b) > 1e-4) continue;
      m.getMatrixAt(k, q); const o = q.elements; if (Math.hypot(o[12] - 2, o[14] + 4) > 3) continue; seen++; low = Math.min(low, o[13] - Math.abs(o[5]) / 2); if (par.getZ(k) !== ROUND) blunt++; } }
    expect(seen).toBeGreaterThan(200); expect(low).toBeGreaterThan(-0.005); expect(blunt).toBe(0);
  });
});

describe('his bolt meets the player where no mark had told of it (`harmless`): it goes out on him, and does not look like a hit', () => {
  type Fleck = { pos: T.Vector3; vel: T.Vector3; age: number; life: number; color: T.Color }; type Stroke = { type: string; life: number; radius: number };
  const met = (harmless: boolean, palette?: string) => {
    const { bus, vfx, frame, scene } = rig(palette), v = vfx as unknown as { flecks: Fleck[]; strokes: Stroke[] }, at = v3(0, 1.4, -0.4); let shaken = 0; bus.on('shake', () => { shaken++; }); frame([him()]);
    bus.emit('throw', { ownerId: 5, projectileId: 40, pos: v3(0, 4, -8), vel: v3(0, -4, 12), kind: 'fireBolt' }); frame([him()]); const before = new Set(v.flecks.filter(f => f.life > f.age)), strokes = v.strokes.filter(q => q.life).length;
    bus.emit('projectileImpact', { projectileId: 40, pos: at, normal: v3(0, 0, -1), onEntity: true, ...(harmless ? { harmless: true } : {}) } as GameEvents['projectileImpact']);
    const fresh = v.flecks.filter(f => f.life > f.age && !before.has(f)); return { fresh, frame, scene, strokes: v.strokes.filter(q => q.life).slice(strokes), live: () => v.flecks.filter(f => f.life > f.age && fresh.includes(f)), shaken: () => shaken };
  };
  it('two small flames of it that gutter, a few flecks that rise, nothing thrown off him; less than half of where a bolt lands', () => {
    const out = met(true), splash = met(false); expect(out.fresh).toHaveLength(8); expect(splash.fresh.length).toBeGreaterThan(2 * out.fresh.length); expect(out.strokes.map(q => q.type)).toEqual(['gutter']);
    const far = Math.max(...out.fresh.map(f => Math.hypot(f.vel.x, f.vel.z))); expect(far).toBeLessThan(2.2); for (const f of out.fresh) expect(f.vel.y).toBeGreaterThan(0); expect(out.shaken()).toBe(0);
  });
  it('seen from behind him: the flames on his near side, and half of the sparks to either side of his body, none hidden by it', () => {
    const r = met(true), flare = (r.strokes[0] as unknown as { pos: T.Vector3 }).pos; expect(flare.z).toBeGreaterThan(0.4); expect(flare.y).toBeGreaterThan(0.9); expect(flare.y).toBeLessThan(1.6); // (the camera stands at z 2, he at 0, and it met him at -0.4)
    for (const f of r.fresh) expect(Math.abs(f.pos.x)).toBeGreaterThan(0.3); expect(r.fresh.filter(f => f.pos.x > 0)).toHaveLength(4);
  });
  it('over within 0.6 s, and only ever upward', () => { const r = met(true), y = r.fresh.map(f => f.pos.y); for (let i = 0; i < 10; i++) r.frame([him()]); r.fresh.forEach((f, i) => expect(f.pos.y).toBeGreaterThan(y[i])); for (let i = 0; i < 27; i++) r.frame([him()]); expect(r.live()).toHaveLength(0); });
  it.each(Object.keys(FLAMES))('%s: in his own colours, and nothing red among it', robe => {
    const r = met(true, robe), f = FLAMES[robe as keyof typeof FLAMES]; expect(r.fresh.filter(q => q.color === f.edge)).toHaveLength(8); for (const q of r.fresh) expect(q.color.r - Math.max(q.color.g, q.color.b), 'red').toBeLessThan(0.25);
  });
});
