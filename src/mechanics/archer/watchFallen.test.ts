// FALLEN (archer.ts isFallen): a posted lookout knocked off the Watch's tower keeps fighting from the meadow, and once he
// has lost the player he is not left standing at the tower's foot. The real archer on the real journey (seed 1); the player
// is the stub, held where the test wants him (healed every step: his death would stand the archer down).
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { angleDiff, box3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { bodyBox, PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH, watchAt, watchPost } from '../../world/journey/watchTower';
import { hazardAt } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { ABILITY, ARCHER, NINJA } from '../shared/tuning';
import { FALLEN_SWITCH, type ArcherActor } from './archer';
import { arena, archerSpawn, solid, type Arena } from './testkit';

type Who = 'upper' | 'lower';
const POSTS: Who[] = ['upper', 'lower'];
const WATCHED: Record<Who, [number, number][]> = {
  upper: [[80, 286], [77, 291], [84, 292]],
  lower: [[82, 281], [78, 284], [84, 286]],
};
const ID = 9101;
const GROUP = 9100;
const C = WATCH.c;
const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;
/** the tower's outermost piece, from its middle */
const OUT = WATCH.rail.at + WATCH.rail.r;
/** the hardest knock the player deals (a full Fire bolt) */
const HARDEST = Math.max(...ABILITY.fire.levels.map((l) => l.knockback));

let L: Level;
let phys: PhysicsWorld;
beforeAll(() => {
  L = buildJourney(1);
  phys = new PhysicsWorld(L);
}, 300_000);

const ground = (x: number, z: number): Vec3 => ({ x, y: phys.terrainHeight(x, z), z });
/** his distance from the tower's outermost piece */
const toWall = (p: Vec3): number => Math.hypot(p.x - C.x, p.z - C.z) - OUT;
const f2 = (v: number): string => v.toFixed(2);
const where = (p: Vec3): string => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const say = (what: string): void => console.log(`[watch-fallen] ${what}`);
/** the meadow, where the player waits at first */
const START = (): Vec3 => ground(77, 291);

/** Hold the player at `p` (x / z; his height is his own but for a jump there), unhurt. */
function pin(w: Arena, p: Vec3): void {
  if (distXZ(w.player.pos, p) > 1) {
    w.player.pos.y = p.y + 0.02;
    w.player.vel.y = 0;
  }
  w.player.pos.x = p.x;
  w.player.pos.z = p.z;
  w.player.vel.x = 0;
  w.player.vel.z = 0;
  w.player.heal?.(99);
}
/** Run with the player held at `at()`; `each` may end it. */
const play = (w: Arena, seconds: number, at: () => Vec3, each?: () => boolean | void): void =>
  w.run(seconds, () => {
    pin(w, at());
    return w.input();
  }, each);

/** The archer at his post, settled; the player on the meadow. */
function posted(who: Who, level: Level = L): { w: Arena; a: ArcherActor; post: Vec3 } {
  const p = watchPost(who);
  const [x, z] = watchAt(p.a, p.r);
  const spot = { x, y: phys.terrainHeight(C.x, C.z) + p.y + 0.02, z };
  const w = arena([archerSpawn(ID, spot, (p.a * Math.PI) / 180, { groupId: GROUP, watch: WATCHED[who].map(([wx, wz]) => ground(wx, wz)) })], START(), { level, player: 'stub' });
  const a = w.archers[0];
  play(w, 0.3, START);
  expect(distXZ(a.pos, spot)).toBeLessThan(0.1);
  expect(Math.abs(a.pos.y - spot.y)).toBeLessThan(0.1);
  return { w, a, post: { ...a.pos } };
}

/** Alerted, struck from behind with the hardest knock; if that leaves him up there, put in the air just outside the wall. */
function knockedOff(who: Who) {
  const { w, a, post } = posted(who);
  w.alertAll();
  play(w, 0.5, START);
  const heading = watchPost(who).a;
  const out = forwardFromYaw((heading * Math.PI) / 180);
  const from = { x: a.pos.x - out.x * 1.5, y: a.pos.y, z: a.pos.z - out.z * 1.5 };
  const hit = deliverHit(w.ctx(), a, makeHit({ id: w.player.id, pos: from }, a, { kind: 'fire', damage: 1, knockback: HARDEST, heavy: true }));
  expect(hit.applied).toBe(true);
  let carried = 0;
  play(w, 1.5, START, () => {
    carried = Math.max(carried, distXZ(a.pos, post));
  });
  const byHit = post.y - a.pos.y >= ARCHER.perchHeight;
  if (!byHit) {
    const [x, z] = watchAt(heading, OUT + 0.8);
    a.pos = { x, y: post.y, z };
  }
  play(w, 4, START, () => a.view().grounded && post.y - a.pos.y >= ARCHER.perchHeight);
  return { w, a, post, out, byHit, carried, landed: { ...a.pos } };
}

/** Open meadow `d` m from him, the bearing nearest `yaw` and at most `within` off it: free ground in the field, a clear line
 *  from his eyes and his bow, nothing that hides a man there, and no archer's no-draw zone. */
function meadow(w: Arena, a: ArcherActor, d: number, yaw: number, within = Math.PI): Vec3 | null {
  const F = WATCH.field;
  let best: Vec3 | null = null;
  let bestOff = Infinity;
  for (let k = 0; k < 72; k++) {
    const b = (k * Math.PI) / 36;
    const off = Math.abs(angleDiff(b, yaw));
    if (off > within || off >= bestOff) continue;
    const f = forwardFromYaw(b);
    const x = a.pos.x + f.x * d;
    const z = a.pos.z + f.z * d;
    if (x < F.x0 + 1 || x > F.x1 - 1 || z < F.z0 + 1 || z > F.z1 - 1) continue;
    const p = ground(x, z);
    const body = bodyBox({ pos: { x, y: p.y + 0.3, z }, radius: R, height: H });
    if (phys.groundHeight(x, z).solid || phys.waterAt(x, z) || !phys.isFree(body) || hazardAt(phys, p)) continue;
    if (phys.inZone(body, 'thicket') || phys.inZone(body, 'shadow') || a.inNoDrawZone(w.ctx(), p)) continue;
    const chest = { x, y: p.y + 1.0, z };
    if (![NINJA.eyeHeight, 1.35].every((h) => phys.lineOfSight({ x: a.pos.x, y: a.pos.y + h, z: a.pos.z }, chest))) continue;
    best = p;
    bestOff = off;
  }
  return best;
}
/** Dry, free ground 100 m from him (a hazard would put the stub back at his start, on the meadow). */
function farAway(a: ArcherActor): Vec3 {
  const B = L.bounds;
  for (let k = 0; k < 72; k++) {
    const f = forwardFromYaw((k * Math.PI) / 36);
    const x = a.pos.x + f.x * 100;
    const z = a.pos.z + f.z * 100;
    if (x < B.min.x + 2 || x > B.max.x - 2 || z < B.min.z + 2 || z > B.max.z - 2) continue;
    const p = ground(x, z);
    if (phys.groundHeight(x, z).solid || phys.waterAt(x, z) || hazardAt(phys, p, 1) || phys.terrain.normal(x, z).y < 0.9) continue;
    if (phys.isFree(bodyBox({ pos: { x, y: p.y + 0.3, z }, radius: R, height: H }))) return p;
  }
  throw new Error('no free ground 100 m off');
}

/** Knocked off and alert, the player held on open meadow 15 m from him. */
function fighting(who: Who) {
  const k = knockedOff(who);
  const spot = meadow(k.w, k.a, 15, Math.atan2(k.out.x, k.out.z));
  if (!spot) throw new Error(`${who}: no open meadow 15 m from ${where(k.a.pos)}`);
  play(k.w, FIXED_DT, () => spot); // (the stub's jump there reads as a respawn: the archer drops him, then is alerted afresh)
  k.w.alertAll();
  return { ...k, spot };
}
/** The fight, then the player 100 m off for 60 s. Kept per post: the return (5) goes on from it. */
function leave(who: Who) {
  const k = fighting(who);
  const { w, a, post } = k;
  play(w, 6, () => k.spot);
  const far = farAway(a);
  const every10: string[] = [];
  let trips = 0;
  let near = toWall(a.pos) <= 1;
  let n = 0;
  play(w, 60, () => far, () => {
    const d = toWall(a.pos);
    if (!near && d <= 1) trips++;
    if (d <= 1) near = true;
    else if (d > 2) near = false;
    if (++n % Math.round(10 / FIXED_DT) === 0) every10.push(`${f2(d)} ${a.debug().role}`);
  });
  return { w, a, post, far, every10, trips };
}
const gone = new Map<Who, ReturnType<typeof leave>>();
function left(who: Who): ReturnType<typeof leave> {
  let g = gone.get(who);
  if (!g) gone.set(who, (g = leave(who)));
  return g;
}

describe.each(POSTS)('knocked off the Watch, the %s post', (who) => {
  it('1: he lands alive on the meadow side', { timeout: 120_000 }, () => {
    const { a, post, out, byHit, carried, landed } = knockedOff(who);
    const side = (landed.x - C.x) * out.x + (landed.z - C.z) * out.z;
    say(`1 ${who}: a knock of ${HARDEST} m/s carried him ${f2(carried)} m, ${byHit ? 'off the tower' : 'not off it (put in the air outside the wall)'}; landed at ${where(landed)}, ${f2(post.y - landed.y)} m down, ${f2(toWall(landed))} m from the wall, hp ${a.hp()}`);
    expect(a.alive()).toBe(true);
    expect(a.view().grounded).toBe(true);
    expect(post.y - landed.y).toBeGreaterThanOrEqual(ARCHER.perchHeight);
    expect(Math.abs(landed.y - phys.terrainHeight(landed.x, landed.z))).toBeLessThan(0.5);
    expect(toWall(landed)).toBeGreaterThan(0);
    expect(side).toBeGreaterThan(0);
  });

  it('2: the player 15 m off on open meadow: he draws with the whole tell, looses, and goes on', { timeout: 120_000 }, () => {
    const { w, a, spot } = fighting(who);
    const t0 = w.sim.time;
    let idle = 0;
    let longest = 0;
    let spots = 0; // steps on which his last search held a firing point
    play(w, 30, () => spot, () => {
      const d = a.debug();
      const still = Math.hypot(a.vel.x, a.vel.z) < 0.3 && d.shot === 'none' && d.cooldown <= 0;
      idle = still ? idle + FIXED_DT : 0;
      longest = Math.max(longest, idle);
      if (d.candidates.some((c) => c.ok)) spots++;
    });
    const draws = w.events('enemyTelegraph', (p) => p.enemyId === ID && p.kind === 'shoot').filter((e) => e.time >= t0);
    const arrows = w.releases(ID).filter((e) => e.time >= t0);
    const tells = arrows.map((r) => r.time - (draws.filter((d) => d.time <= r.time).at(-1)?.time ?? r.time));
    say(`2 ${who}: first draw after ${draws.length ? f2(draws[0].time - t0) : '-'} s, ${draws.length} draws, ${arrows.length} arrows, ${w.arrowHits().filter((e) => e.time >= t0).length} hits; shortest tell ${tells.length ? f2(Math.min(...tells)) : '-'} s; longest still with nothing to wait for ${f2(longest)} s; ${spots} steps with a firing point`);
    expect(draws.length).toBeGreaterThan(0);
    expect(draws[0].time - t0).toBeLessThanOrEqual(5);
    expect(arrows.length).toBeGreaterThanOrEqual(3);
    for (const t of tells) expect(t).toBeGreaterThanOrEqual(ARCHER.drawTelegraph - FIXED_DT - 1e-6);
    expect(longest).toBeLessThanOrEqual(4);
    expect(spots).toBeGreaterThan(0); // (with the post's height rule still on him there is none)
  });

  it('3: walked up to he retreats and gains distance; cornered against the tower he jabs, as an ordinary archer does', { timeout: 120_000 }, () => {
    const { w, a, spot } = fighting(who);
    const p = { ...spot };
    let began = -1;
    play(w, 20, () => {
      const d = distXZ(p, a.pos);
      if (d > 1.5) {
        p.x += ((a.pos.x - p.x) / d) * 2 * FIXED_DT;
        p.z += ((a.pos.z - p.z) / d) * 2 * FIXED_DT;
      }
      return p;
    }, () => {
      if (a.debug().role === 'retreat') began = distXZ(a.pos, w.player.pos);
      return began >= 0;
    });
    let most = began;
    play(w, 5, () => p, () => {
      most = Math.max(most, distXZ(a.pos, w.player.pos));
    });

    // CORNERED: the tower is round, so on open ground there is always a way past it. Two slabs at his sides close it
    const x = C.x - OUT - 0.15 - R;
    const g = ground(x, C.z);
    const slab = (id: number, z0: number) => solid(box3(x - 1.6, g.y - 1, z0, x + 0.9, g.y + 4, z0 + 0.4), 'stone', { id });
    const level: Level = { ...L, solids: [...L.solids, slab(990_001, C.z + 0.55), slab(990_002, C.z - 0.95)] };
    const front = ground(x - 1.3, C.z);
    const jabs = (v: Arena): number => {
      play(v, FIXED_DT, () => front);
      v.alertAll();
      play(v, 8, () => front);
      return v.events('enemyTelegraph', (e) => e.enemyId === ID && e.kind === 'slash').length;
    };
    const up = posted(who, level);
    up.a.pos = { ...g, y: g.y + 0.5 };
    const fallen = jabs(up.w);
    const ordinary = jabs(arena([archerSpawn(ID, g, -Math.PI / 2, { groupId: GROUP })], front, { level, player: 'stub' }));
    say(`3 ${who}: retreats from ${f2(began)} m, out to ${f2(most)} m; cornered in 8 s: ${fallen} jabs, an ordinary archer there ${ordinary}`);
    expect(began).toBeGreaterThan(ARCHER.perchBreak + 0.5); // (still "perched", he would let him come to perchBreak)
    expect(most - began).toBeGreaterThanOrEqual(2);
    expect(ordinary).toBeGreaterThan(0);
    expect(fallen).toBeGreaterThan(0);
  });

  it('4: the player gone for 60 s: he does not stay at the wall, nor walk to it again and again', { timeout: 120_000 }, () => {
    const { a, post, every10, trips } = left(who);
    say(`4 ${who}: m from the wall every 10 s: ${every10.join(', ')}; walks to the wall ${trips}; ends ${a.awareness()} at ${where(a.pos)}`);
    expect(a.alive()).toBe(true);
    expect(a.awareness()).toBe('unaware');
    expect(trips).toBeLessThanOrEqual(1);
    const home = distXZ(a.pos, post) <= 1 && Math.abs(a.pos.y - post.y) < 0.3;
    if (!home) expect(toWall(a.pos)).toBeGreaterThanOrEqual(3);
  });

  it('5: the player back, 15 m in front of him: he notices and shoots again', { timeout: 120_000 }, () => {
    const { w, a, far } = left(who);
    // (he scans: until a direction he looks in has open meadow 15 m off)
    let spot: Vec3 | null = null;
    play(w, 40, () => far, () => {
      spot = meadow(w, a, 15, a.yaw, Math.PI / 6);
      return spot !== null;
    });
    const back = spot as Vec3 | null;
    if (!back) throw new Error(`${who}: no open meadow in front of ${where(a.pos)}`);
    const t0 = w.sim.time;
    let noticed = -1;
    play(w, 40, () => back, () => {
      if (noticed < 0 && a.awareness() === 'alert') noticed = w.sim.time - t0;
      return w.releases(ID).some((e) => e.time >= t0);
    });
    const arrow = w.releases(ID).find((e) => e.time >= t0);
    say(`5 ${who}: the player at ${where(back)}, he at ${where(a.pos)}: noticed after ${f2(noticed)} s, an arrow after ${arrow ? f2(arrow.time - t0) : '-'} s`);
    expect(noticed).toBeGreaterThanOrEqual(0);
    expect(arrow).toBeDefined();
  });

  it('6: never knocked off, he fights step for step as without the fallen rule', { timeout: 120_000 }, () => {
    const fight = (on: boolean) => {
      const was = FALLEN_SWITCH.on;
      FALLEN_SWITCH.on = on;
      try {
        const { w, a, post } = posted(who);
        w.alertAll();
        const steps: string[] = [];
        let lowest = Infinity;
        play(w, 30, () => ground(77 + 4 * Math.sin(w.sim.time), 291 + 4 * Math.cos(w.sim.time)), () => {
          const d = a.debug();
          steps.push(`${a.pos.x},${a.pos.y},${a.pos.z},${a.yaw},${d.role},${d.shot}`);
          lowest = Math.min(lowest, a.pos.y - post.y);
        });
        return { steps, lowest, arrows: w.releases(ID).length };
      } finally {
        FALLEN_SWITCH.on = was;
      }
    };
    const hash = (lines: string[]): string => {
      let h = 2166136261;
      for (const s of lines) for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
      return h.toString(16);
    };
    const on = fight(true);
    const off = fight(false);
    const differs = on.steps.findIndex((s, i) => s !== off.steps[i]);
    say(`6 ${who}: ${on.steps.length} steps, ${on.arrows} arrows, never more than ${f2(-on.lowest)} m under his post; hash ${hash(on.steps)} with the rule, ${hash(off.steps)} without; first difference ${differs < 0 ? 'none' : `at step ${differs}`}`);
    expect(on.arrows).toBeGreaterThan(0);
    expect(on.lowest).toBeGreaterThan(-ARCHER.perchHeight);
    expect(on.steps.length).toBe(off.steps.length);
    expect(differs).toBe(-1);
    expect(hash(on.steps)).toBe(hash(off.steps));
  });
});
