// FORT VOLLEY — ORDER-FREE (the enemies reviewer's third read; its harness, the REAL Bandit King). The fort's volley is
// settled once per step after every actor has updated: (1) the turn does not depend on update order or on who is
// updating — a post that returns joins the queue behind those already waiting, and a culled or dead post's draw is the
// fort's to release; (2) a jump does not take the player out of the duel (the height is where he last stood); (3) the
// engagement alert is the fort's and lasts the fight — every post alerted on the step he engages, whatever the order,
// an already-alert post's position refreshed, and no post calms (or can be assassinated) while he is engaged.
import { describe,expect,it } from 'vitest';
import { FIXED_DT, type Action, type SimContext } from '../../core/contract';
import { ARCHER_AI } from './archer';
import { ARCHER } from '../shared/tuning';
import { KING_TEST } from '../bandit/king';
import { box3,type Vec3 } from '../../core/math';
import { makeBanditKing,type KingState } from '../bandit';
import { deliverHit,makeHit } from '../shared/damage';
import { arena,archerSpawn,at,flatLevel,solid,factory } from './testkit';
const F=15, watch=[at(0,1.2,0)], defaults=[at(13.5,10,-12.5),at(-19.5,6,0),at(11.5,7.5,12.5)];
type King=ReturnType<typeof makeBanditKing>;
type KingCtl={decideIn:number;setState(s:KingState,n:number):void;disengage(ctx:SimContext):void};
type ArcherCtl={shotT:number;seen:boolean;lastKnown:Vec3|null;sinceSeen:number;flourish:number;shot:string;returning:boolean;wantYaw:number;lastCtx:SimContext};
function prep(o:{posts?:Vec3[];start?:Vec3;bossAt?:Vec3;startEngaged?:boolean;initialStep?:boolean;engaged?:boolean;forts?:(number|undefined)[];groups?:number[];face?:number[];extra?:ReturnType<typeof solid>[];narrowThird?:boolean;noWatch?:boolean;activation?:boolean}={}){
 const posts=o.posts??defaults,home={...(o.bossAt??at(0,0,27))};
 const solids=posts.flatMap((p,i)=>{const r=o.narrowThird&&i===2?.4:1.5;return p.y>0?[solid(box3(p.x-r,0,p.z-r,p.x+r,p.y,p.z+r))]:[];});
 const level=flatLevel([...solids,...(o.extra??[])]);
 const w=arena(posts.map((p,i)=>archerSpawn(110+i,{...p},o.face?.[i]??Math.atan2(-p.x,-p.z),{groupId:o.groups?.[i]??10+i,fortId:o.forts?o.forts[i]:F,watch:o.noWatch?[]:[...watch]})),o.start??at(0,0,0),{level,player:'real'});
 if(o.activation)(w.sim as unknown as {activation:boolean}).activation=true;
 const king:King=makeBanditKing({id:990,kind:'shogun',boss:'banditKing',pos:{...home},yaw:0,groupId:990,fortId:F},level,{shuriken:w.kit.shuriken},{henchmen:false});
 w.sim.add(king);w.sim.actors.splice(w.sim.actors.indexOf(king),1);w.sim.actors.splice(1,0,king);
 const ctl=king as unknown as KingCtl;
 const step=(p?:Vec3,down:Action[]=[],pressed:Action[]=[])=>{
  Object.assign(king.pos,home);Object.assign(king.vel,at(0,0,0));ctl.decideIn=1e6;
  if(p){Object.assign(w.player.pos,p);Object.assign(w.player.vel,at(0,0,0));}
  w.step(w.input(down,pressed));
 };
 const engage=()=>{king.notice(w.ctx(),w.player.pos,'boss');expect(king.engaged).toBe(true);};
 if(o.startEngaged)engage();
 if(o.initialStep!==false)step();
 if(o.engaged!==false&&!king.engaged)engage();
 return {w,king,home,ctl,step,engage};
}
type W=ReturnType<typeof prep>['w'];
const priv=(a:W['archers'][number])=>a as unknown as ArcherCtl;
const drawers=(w:W)=>w.archers.filter(a=>a.debug().shot==='draw').map(a=>a.id);
const draws=(w:W)=>w.events('enemyTelegraph',p=>p.kind==='shoot');
const runTo=(fn:()=>boolean,step:()=>void,s=12)=>{for(let i=0;i<Math.round(s/FIXED_DT);i++){if(fn())return;step();}expect(fn()).toBe(true);};
const waver=(i:number)=>at(Math.sin(i*.09)*1.3,0,Math.cos(i*.09)*.07);
const rangePosts=[...defaults.slice(0,2),at(0,3,-33.1)];
function untilExpiry(w:W,tick:()=>void,n=1){runTo(()=>w.releases().length===n,tick);const exp=w.releases().at(-1)!.time+4;runTo(()=>w.sim.time>=exp-1e-8,tick);expect(drawers(w)).toHaveLength(0);return exp;}


const ring=()=>[solid(box3(-3,0,-3,3,20,-2.5)),solid(box3(-3,0,2.5,3,20,3)),solid(box3(-3,0,-3,-2.5,20,3)),solid(box3(2.5,0,-3,3,20,3))];

describe('(1) the turn does not depend on update order', () => {
  it.each(['first', 'last'] as const)('a never-fired post returning on the expiry tick (actor order %s) joins behind the waiting post', (order) => {
    const { w, step } = prep({ activation: true });
    w.alertAll();
    let i = 0;
    const tick = () => step(waver(i++));
    const off = w.archers[2];
    for (let j = 0; j < 36; j++) tick();
    w.sim.actors.splice(w.sim.actors.indexOf(off), 1);
    untilExpiry(w, tick, 2);
    expect(w.releases().map((e) => e.p.ownerId)).toEqual([110, 111]);
    if (order === 'first') w.sim.actors.splice(w.sim.actors.indexOf(w.archers[0]), 0, off);
    else w.sim.add(off);
    tick();
    console.log(`[order] returning post updates ${order}: drawing ${drawers(w)}`);
    expect(drawers(w)).toEqual([110]);
  });
  it.each(['culled at expiry', 'dead at expiry'] as const)('a member that stops updating (%s) costs no tick: the next post draws on the expiry tick', (how) => {
    const { w, step } = prep({ posts: rangePosts, narrowThird: true, activation: true });
    w.alertAll();
    let i = 0;
    const tick = () => step(waver(i++));
    const gap = untilExpiry(w, tick);
    const gone = w.archers[1];
    if (how === 'culled at expiry') w.sim.actors.splice(w.sim.actors.indexOf(gone), 1);
    else {
      deliverHit(w.ctx(), gone, makeHit(w.player, gone, { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
      expect(gone.alive()).toBe(false);
    }
    tick();
    expect(drawers(w)).toEqual([110]);
    expect(draws(w).at(-1)!.time).toBeCloseTo(gap, 8);
  });
  it('a post culled MID-DRAW does not hold the fort: the next able post draws within one gap', () => {
    const { w, step } = prep();
    w.alertAll();
    runTo(() => drawers(w).length === 1, () => step());
    const [id] = drawers(w);
    const off = w.archers.find((a) => a.id === id)!;
    w.sim.actors.splice(w.sim.actors.indexOf(off), 1);
    const t = w.sim.time;
    let i = 0;
    runTo(() => draws(w).some((e) => e.p.enemyId !== id && e.time >= t), () => step(waver(i++)), ARCHER_AI.fortVolleyGap + 1);
    const next = draws(w).find((e) => e.p.enemyId !== id && e.time >= t)!;
    console.log(`[order] ${id} culled mid-draw at ${t.toFixed(2)}: ${next.p.enemyId} draws at ${next.time.toFixed(2)}`);
    expect(next.time - t).toBeLessThanOrEqual(ARCHER_AI.fortVolleyGap);
  });
});

describe('(2) a jump does not take the player out of the duel (the height is where he last stood)', () => {
  it('a held jump from a 2.4 m crate beside the King draws nothing', () => {
    const crate = [solid(box3(-2, 0, -1.5, 2, 2.4, 1.5))];
    const { w, king, step } = prep({ bossAt: at(0, 0, 4), start: at(0, 2.4, 0), extra: crate });
    w.alertAll();
    for (let i = 0; i < 60; i++) step();
    let peak = 0;
    for (let i = 0; i < 100; i++) {
      step(undefined, i < 45 ? ['jump'] : [], i === 0 ? ['jump'] : []);
      peak = Math.max(peak, w.player.pos.y - king.pos.y);
    }
    console.log(`[jump] from 2.4 m: peak ${peak.toFixed(2)} m over his feet, draws ${draws(w).length}`);
    expect(peak).toBeGreaterThan(3.5);
    expect(draws(w)).toHaveLength(0);
  });
  it('standing above the band draws (at the volley pace); landing back inside ends the draw on that step', () => {
    const block = [solid(box3(3, 0, -1.5, 6, 4.5, 1.5))];
    const { w, step } = prep({ bossAt: at(0, 0, 4), extra: block });
    w.alertAll();
    for (let i = 0; i < 300; i++) step(at(0, 0, 0)); // on the floor beside him: in the duel
    expect(draws(w)).toHaveLength(0);
    const up = w.sim.time;
    runTo(() => drawers(w).length > 0, () => step(at(4.5, 4.5, 0)), 8); // standing on the 4.5 m block, 4.6 m from him
    console.log(`[height] standing 4.5 m up: a draw ${(w.sim.time - up).toFixed(2)} s after he stood there`);
    step(at(0, 0, 0)); // back on the floor beside him: the draw ends on that step
    expect(drawers(w)).toHaveLength(0);
    const n = w.releases().length;
    const d = draws(w).length;
    for (let i = 0; i < 360; i++) step(at(0, 0, 0)); // 6 s on the floor: nothing drawn, nothing loosed
    expect(draws(w).length).toBe(d);
    expect(w.releases().length).toBe(n);
  });
});

describe('(3) the engagement alert is the fort\'s and lasts the fight', () => {
  it('the King engaging on the very first update alerts every post of his fort, whatever the order', () => {
    const blinds = [solid(box3(-14, 0, -3, -13, 20, 3)), solid(box3(2, 0, 4, 12, 20, 5)), solid(box3(3, 0, -9, 9, 20, -3))];
    const { w, king, step } = prep({ extra: blinds, initialStep: false, engaged: false, bossAt: at(0, 0, -12), forts: [F, F, F] });
    expect(king.engaged).toBe(false);
    step();
    expect(king.engaged).toBe(true);
    expect(w.archers.map((a) => a.awareness())).toEqual(['alert', 'alert', 'alert']);
  });
  it('an engagement alerts every living post of that fort (not another fort\'s), and refreshes an alert post\'s position', () => {
    const { w, engage, step } = prep({ extra: ring(), initialStep: false, engaged: false, forts: [F, F, F + 1] });
    const a = w.archers[0];
    step();
    a.notice(w.ctx(), at(4, 0, 3), 'group');
    engage();
    step();
    expect(w.archers.map((x) => x.awareness())).toEqual(['alert', 'alert', 'unaware']);
    expect(priv(a).lastKnown?.x).toBeCloseTo(w.player.pos.x, 3);
    expect(priv(a).lastKnown?.z).toBeCloseTo(w.player.pos.z, 3);
  });
  it('while he is engaged a post that lost the player SEARCHES (no assassination); after the fight it calms by its timer and can be', () => {
    const cacheWall = solid(box3(-3, 0, -13, 3, 8, -12));
    const { w, king, ctl, engage, step } = prep({ posts: [at(0, 0, 0)], bossAt: at(0, 0, 38), start: at(0, 0, -1.25), extra: [cacheWall], face: [0], noWatch: true, engaged: false });
    const a = w.archers[0];
    const p = w.player;
    step(undefined, ['sneak']);
    expect(a.canBeAssassinatedBy(p)).toBe(true); // before the fight: a stealth target
    engage();
    step(undefined, ['sneak']);
    expect(a.canBeAssassinatedBy(p)).toBe(false);
    for (let i = 0; i < 720; i++) step(at(0, 0, -19), ['sneak']);
    expect(king.engaged).toBe(true);
    expect(a.awareness()).toBe('searching');
    const facing = a.yaw;
    step(at(a.pos.x - Math.sin(facing) * 0.9, a.pos.y, a.pos.z - Math.cos(facing) * 0.9), ['sneak']);
    expect(a.canBeAssassinatedBy(p)).toBe(false);
    // the fight ends: the ordinary timer calms it
    ctl.disengage(w.ctx());
    for (let i = 0; i < 720 && a.awareness() !== 'unaware'; i++) step(at(0, 0, -19), ['sneak']);
    console.log(`[stealth] during the fight: searching, not assassinable; after it: ${a.awareness()}`);
    expect(a.awareness()).toBe('unaware');
  });
});

describe('the review\'s fourth read', () => {
  it.each([1, 10, 60])('(1) a post culled MID-DRAW and returned %s ticks later: one release only, the other post\'s', (k) => {
    const { w, step } = prep();
    w.alertAll();
    runTo(() => drawers(w).length === 1, () => step());
    const [id] = drawers(w);
    const off = w.archers.find((a) => a.id === id)!;
    const i0 = w.sim.actors.indexOf(off);
    w.sim.actors.splice(i0, 1);
    const n0 = w.releases().length;
    let i = 0;
    for (let j = 0; j < k; j++) step(waver(i++));
    w.sim.actors.splice(i0, 0, off);
    for (let j = 0; j < 180; j++) step(waver(i++)); // 3 s: less than a gap plus a draw
    const rel = w.releases().slice(n0).map((e) => e.p.ownerId);
    console.log(`[cull-draw] back after ${k} ticks: releases ${rel.join(',')}; ${id}'s volley aborts ${off.aborts.volley}`);
    expect(rel).toHaveLength(1);
    expect(rel[0]).not.toBe(id);
  });
  it.each(['first', 'last'] as const)('(2) a hold the King takes in his update on the expiry tick (he updates %s): no draw starts on the held step', (order) => {
    const { w, king, step, ctl } = prep({ posts: rangePosts, narrowThird: true });
    w.alertAll();
    let i = 0;
    const tick = () => step(waver(i++));
    untilExpiry(w, tick);
    w.sim.actors.splice(w.sim.actors.indexOf(king), 1);
    if (order === 'first') w.sim.actors.splice(1, 0, king);
    else w.sim.add(king);
    const old = king.update.bind(king);
    king.update = (c) => {
      old(c);
      ctl.setState('stun', 6);
    };
    tick();
    expect(king.holdsAllies()).toBe(true);
    expect(drawers(w)).toHaveLength(0);
  });
  it('(3a) a post added after the engagement, blind, takes the engagement\'s SNAPSHOT (not where he is now)', () => {
    const { w, engage, step } = prep({ extra: ring(), engaged: false });
    const order = w.sim.actors.indexOf(w.archers[1]);
    const a = factory(archerSpawn(700, at(-19.5, 6, 0), Math.PI / 2, { fortId: F, groupId: 700, watch: [...watch] }), w.sim.level, { shuriken: w.kit.shuriken });
    engage();
    const snap = { ...w.player.pos };
    step(undefined, ['sneak']);
    for (let i = 0; i < 40; i++) step(at(1.3, 0, 0.6), ['sneak']);
    w.sim.actors.splice(order, 0, a);
    step(undefined, ['sneak']);
    const st = a as unknown as ArcherCtl;
    expect(st.seen).toBe(false);
    expect(a.awareness()).toBe('alert');
    expect(st.lastKnown?.x).toBeCloseTo(snap.x, 3);
    expect(st.lastKnown?.z).toBeCloseTo(snap.z, 3);
  });
  it('(3b) the whole roster culled across a disengage and a re-engagement: back, they take the NEW engagement\'s snapshot', () => {
    const { w, king, engage, step, ctl } = prep({ engaged: false, extra: ring() });
    engage();
    step();
    const a = w.archers[0];
    expect(a.awareness()).toBe('alert');
    for (const m of w.archers) w.sim.actors.splice(w.sim.actors.indexOf(m), 1);
    ctl.disengage(w.ctx());
    step(at(1.3, 0, 0.6), ['sneak']);
    expect(king.engaged).toBe(false);
    engage(); // the player is at (1.3, 0.6) now
    step(undefined, ['sneak']);
    for (const m of w.archers) w.sim.add(m);
    step(undefined, ['sneak']);
    expect(priv(a).seen).toBe(false);
    expect(priv(a).lastKnown?.x).toBeCloseTo(1.3, 3);
    expect(priv(a).lastKnown?.z).toBeCloseTo(0.6, 3);
  });
  // (3c) DELIBERATE (the lead's ruling): the fort alert changes nothing about the Phase vanish — a vanished player may
  // assassinate an alert post during the fight exactly as he may any alert light enemy on main (it costs him the charge
  // and takes him out of the duel). Without the vanish an alert or searching post cannot be assassinated in the fight.
  it('(3c) during the fight: no assassination of an alert post — unless the player has vanished (the Phase rule, as on main)', () => {
    const { w, king, engage, step } = prep({ posts: [at(0, 0, 0)], bossAt: at(0, 0, 38), start: at(0, 0, -1.25), face: [0], noWatch: true, engaged: false });
    const [a] = w.archers;
    const p = w.player;
    (p as unknown as { grantAbility(id: 'phase'): void }).grantAbility('phase');
    engage();
    step();
    expect(a.awareness()).toBe('alert');
    expect(a.canBeAssassinatedBy(p)).toBe(false); // alert, no vanish: no
    step(undefined, ['ability3'], ['ability3']);
    expect(p.view().phased).toBe(true);
    expect(a.canBeAssassinatedBy(p)).toBe(true); // vanished: the Phase rule
    step(undefined, ['attack'], ['attack']);
    for (let i = 0; i < 50; i++) step();
    expect(king.engaged).toBe(true);
    expect(a.alive()).toBe(false);
  });
});

describe('the review\'s fifth read', () => {
  // the draws under way, each due on the tick after he engages (they started before the fight: no fort limit then)
  for (const n of [2, 3])
    for (const order of ['first', 'last'] as const)
      it(`(1) ${n} draws due on the tick after he engages (the King updates ${order}): at most one is loosed, and no two inside a gap`, () => {
        const { w, king, step, engage } = prep({ engaged: false, posts: defaults.slice(0, n) });
        if (order === 'last') {
          w.sim.actors.splice(w.sim.actors.indexOf(king), 1);
          w.sim.add(king);
        }
        w.alertAll();
        const due = () => w.archers.filter((a) => a.debug().shot === 'draw' && priv(a).shotT >= ARCHER.drawTelegraph - FIXED_DT - 1e-9).length;
        runTo(() => due() >= 2, () => step(), 3);
        expect(w.releases()).toHaveLength(0);
        engage();
        step();
        const first = w.releases().length;
        for (let i = 0; i < 600; i++) step(waver(i)); // 10 s
        const ts = w.releases().map((e) => e.time);
        const gaps = ts.slice(1).map((t, k) => t - ts[k]);
        console.log(`[edge-release] ${n} due, King ${order}: ${first} loosed on the edge tick; then gaps ${gaps.map((g) => g.toFixed(2)).join(' ')}; volley aborts ${w.archers.map((a) => a.aborts.volley).join('/')}`);
        expect(first).toBeLessThanOrEqual(1);
        if (gaps.length) expect(Math.min(...gaps)).toBeGreaterThanOrEqual(ARCHER_AI.fortVolleyGap - 1e-6);
      });
  it('(2) a fort whose posts never registered before he engaged: a blind post added mid-fight is alerted WITHOUT the player\'s live position', () => {
    const { w, king, step, engage } = prep({ engaged: false, posts: [], extra: ring() });
    const a = factory(archerSpawn(700, at(-19.5, 0, 0), Math.PI / 2, { fortId: F, groupId: 700, watch: [...watch] }), w.sim.level, { shuriken: w.kit.shuriken });
    engage();
    for (let i = 0; i < 20; i++) step(at(1.3, 0, 0.6), ['sneak']);
    expect(king.engaged).toBe(true);
    w.sim.add(a);
    step(undefined, ['sneak']);
    const st = a as unknown as ArcherCtl;
    expect(st.seen).toBe(false);
    expect(a.awareness()).toBe('alert');
    const k = st.lastKnown;
    expect(k === null || Math.hypot(k.x - 1.3, k.z - 0.6) > 1).toBe(true); // never the hidden player's live position
  });
  it('(1, minor) a culled draw returning during a hold is aborted as \'volley\' (no longer the fort\'s), not \'hold\'', () => {
    const { w, king, step, ctl } = prep();
    w.alertAll();
    runTo(() => drawers(w).length === 1, () => step());
    const [id] = drawers(w);
    const off = w.archers.find((x) => x.id === id)!;
    const i = w.sim.actors.indexOf(off);
    w.sim.actors.splice(i, 1);
    step();
    ctl.setState('stun', 6);
    expect(king.holdsAllies()).toBe(true);
    w.sim.actors.splice(i, 0, off);
    step();
    expect(off.aborts.volley).toBe(1);
    expect(off.aborts.hold).toBe(0);
    expect(w.releases()).toHaveLength(0);
  });
});

describe('the review\'s sixth read: the gap is the fort\'s, not one engagement\'s', () => {
  const keepAlive = (w: W) => {
    (w.player as unknown as { health: { invuln: number } }).health.invuln = 90;
  };
  it.each(['reset', 'legacy leash'] as const)('rapid %s and re-engage, twice: no two arrows loosed while he is engaged closer than the gap', (mode) => {
    const was = KING_TEST.legacyCamp;
    try {
      KING_TEST.legacyCamp = mode === 'legacy leash';
      const { w, king, step, engage, ctl } = prep({ bossAt: at(0, 0, 21) });
      keepAlive(w);
      w.alertAll();
      const engagedArrows: number[] = [];
      w.sim.events.on('throw', (e) => {
        if (e.kind === 'arrow' && king.engaged) engagedArrows.push(w.sim.time);
      });
      let i = 0;
      const tick = () => step(waver(i++));
      runTo(() => engagedArrows.length === 1, tick, 6);
      for (let cycle = 0; cycle < 2; cycle++) {
        if (mode === 'legacy leash') step(at(0, 0, -30), ['sneak']);
        else ctl.disengage(w.ctx());
        expect(king.engaged).toBe(false);
        Object.assign(w.player.pos, waver(i));
        engage();
        for (let j = 0; j < 180; j++) tick(); // 3 s
      }
      for (let j = 0; j < 600; j++) tick(); // 10 s more, engaged
      const gaps = engagedArrows.slice(1).map((t, k) => t - engagedArrows[k]);
      console.log(`[rapid] ${mode}: engaged arrows at ${engagedArrows.map((t) => t.toFixed(2)).join(' ')}; gaps ${gaps.map((g) => g.toFixed(2)).join(' ')}`);
      expect(engagedArrows.length).toBeGreaterThan(1);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(ARCHER_AI.fortVolleyGap - 1e-6);
    } finally {
      KING_TEST.legacyCamp = was;
    }
  });
  it('the first arrow of a first engagement is not delayed by arrows loosed before he ever engaged (unengaged releases do not count)', () => {
    const { w, king, step, engage } = prep({ engaged: false, bossAt: at(0, 0, 21) });
    keepAlive(w);
    w.alertAll();
    let i = 0;
    runTo(() => w.releases().length >= 1, () => step(waver(i++)), 6); // free, as on main
    expect(king.engaged).toBe(false);
    const lastFree = w.releases().at(-1)!.time;
    engage();
    const t0 = w.sim.time;
    runTo(() => w.events('enemyTelegraph', (p) => p.kind === 'shoot').some((e) => e.time >= t0), () => step(waver(i++)), 6);
    const first = w.events('enemyTelegraph', (p) => p.kind === 'shoot').find((e) => e.time >= t0)!;
    console.log(`[first] last free release ${lastFree.toFixed(2)}, engaged ${t0.toFixed(2)}, first engaged draw ${first.time.toFixed(2)}`);
    expect(first.time - lastFree).toBeLessThan(ARCHER_AI.fortVolleyGap);
  });
});
