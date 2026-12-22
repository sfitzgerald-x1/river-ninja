// IS THERE DEAD GROUND IN A WHITE ASSASSINS' COURT? (the palace owner; the Lead's rule: nowhere he can stand there is dead ground,
// struck within about 6 s in 20 of 20.) The palace as built (buildJourney(1)), one white group at its own posts with its own box and
// its reds gone, the bars of the gates still to be opened solid. EVERY PLACE HE CAN STAND in the box and 1 m round it: each 1 m
// cell, every level a body fits on (no slide-off top), a third of a metre looked at so that a narrow pocket is not stepped over.
//   PASS 1: he is put there, two facings half a turn apart, the group told where he is (as the gate's stall alert does); real Player,
//           the game's chase camera, no input; to his first cut or PASS1 s.
//   PASS 2: every place that missed in pass 1: 20 facings, to LATE s. Struck within WITHIN s how often, never how often.
// The dead places are joined into patches; for each: can he walk in (the palace's walking flood), and get out by a walk or a jump.
// MEASURE=1 CS=502,507,514,517 npx vitest run src/mechanics/combat/courtsweep.measure.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { courtFloor } from '../../core/barredGates';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import * as A from '../../world/ascent';
import { Flood } from '../../world/journey/palace/flood.testkit';
import { isUnstandableTop, onCapAt } from '../shared/kinematics';
import { MOVE } from '../shared/tuning';
import { APPEAR, searchAppearPoint } from '../phantom/appear';
import { GameEye } from './fighter';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
const H = 1.7, R = 0.35;
const K2 = Number(ENV.CS_K2 ?? 8);
const WITHIN = 6.5, PASS1 = 7, LATE = Number(ENV.CS_LATE ?? 12);
/** the grid, m. (1 m stepped over the garden moat's slot: its dead part is under a metre long.) */
const G = Number(ENV.CS_GRID ?? 0.5);
/** lets the runner print what has been logged so far (a test that never waits holds it all back) */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
const f = (v: number, d = 1) => v.toFixed(d);

interface Place { x: number; y: number; z: number; ci: number; ck: number }
/** `exposed`: the longest unbroken time some white stood where he could see or hit it (alive, a body, not untargetable) while no strike of
 *  theirs was under way (THE LEAD's RULE 749bb718: he is struck within 6.5 s, or there is no white he can see or hit) */
interface Stand { first: number; end: Vec3; searches: number; exposed: number; at: Vec3 | null }

function courtLevel(group: number): Level {
  const L = (A.buildJourney as (s: number) => Level)(1);
  L.spawns.enemies = L.spawns.enemies.filter((e) => e.groupId === group).map((e) => ({ ...e }));
  const reds = L.spawns.enemies[0].ambush!.armAfter ?? [];
  const from = Math.min(group, ...reds);
  let id = 900000, shut: number[] = [];
  for (const g of L.barredGates ?? []) {
    if (g.groups.every((q) => q < from)) continue;
    shut = [...shut, g.id];
    for (const b of g.bar) L.solids.push({ id: id++, box: b, material: 'wood', tag: 'gate', slideTop: true } as Solid);
  }
  L.forts = []; // (no boss in this measurement)
  const b = L.spawns.enemies[0].ambush!.leash!;
  console.log(`CS group ${group}: ${L.spawns.enemies.length} whites, box x ${b.min.x}…${b.max.x} z ${b.min.z}…${b.max.z}; gates shut: ${shut.join(' ') || 'none'}`);
  return L;
}

/** every place a body comes to rest over (x, z), highest first: let down by the game's own physics onto the ground and onto every solid
 *  top there, so that a man wedged on a steep bank beside a stair counts as standing (he does: the garden moat's slot) */
function restsAt(ph: PhysicsWorld, near: Solid[], x: number, z: number, lo: number, hi: number): Vec3[] {
  const ys = [ph.terrain.height(x, z), ...near.filter((s) => x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z && !isUnstandableTop(s as B)).map((s) => s.box.max.y)];
  const out: Vec3[] = [];
  for (const y of ys.sort((a, b) => b - a)) {
    if (y < lo || y > hi) continue;
    let up = -1;
    for (let u = 0.02; u < 1.2; u += 0.1) if (ph.isFree({ min: { x: x - R, y: y + u, z: z - R }, max: { x: x + R, y: y + u + H, z: z + R } })) { up = u; break; }
    if (up < 0) continue;
    const b = { pos: { x, y: y + up, z }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
    let on = false;
    for (let k = 0; k < 150; k++) { b.vel = { x: 0, y: -6, z: 0 }; on = ph.moveAndCollide(b, FIXED_DT, { wasGrounded: k > 0, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown }).grounded; }
    const q = b.pos;
    if (!on || q.y < lo || Math.hypot(q.x - x, q.z - z) > 1.6 || onCapAt(ph as never, q.x, q.y, q.z, R, H)) continue;
    if (!out.some((o) => Math.abs(o.y - q.y) < 0.5)) out.push({ ...q });
  }
  return out;
}

function stand(L0: Level, at: Vec3, yaw: number, seconds: number): Stand {
  const L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: at.x, y: at.y + 0.02, z: at.z }, playerYaw: yaw } };
  const sim = new Sim(L);
  const p = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const W = sim.actors.filter((a) => a.faction === 'enemy') as B[];
  p.health.max = p.health.hp = 999;
  const ids = new Set(W.map((w) => w.id));
  let first = -1;
  sim.events.on('hit', (e) => { if (first < 0 && e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) first = sim.time; });
  const eye = new GameEye(sim.physics as PhysicsWorld, p, yaw);
  for (let k = 0; k < 6; k++) sim.step(eye.see(null), FIXED_DT);
  const t0 = sim.time;
  W[0].notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
  let searches = 0, last: unknown = null, exposed = 0, run = 0, expAt: Vec3 | null = null;
  for (let k = 0; k < seconds / FIXED_DT && first < 0; k++) {
    sim.step(eye.see(null), FIXED_DT);
    for (const w of W) { const q = w.debug?.()?.search; if (q && q !== last) { last = q; searches++; } }
    const v = W.map((w) => ({ w, v: w.view() })), out = v.filter((q) => q.w.alive() && !q.v.untargetable), striking = v.some((q) => q.v.anim === 'windup' || q.v.anim === 'portal' || q.v.anim === 'leapStrike');
    run = out.length && !striking ? run + FIXED_DT : 0;
    if (run > exposed) { exposed = run; expAt = { ...out[0].w.pos }; }
  }
  return { first: first < 0 ? Infinity : first - t0, end: { ...p.pos }, searches, exposed, at: expAt };
}

/** the stands in which he was not struck in time although a white stood exposed */
const expo = (rs: Stand[]) => { const b = rs.filter((r) => r.first > WITHIN && r.exposed > WITHIN), m = b.reduce<Stand | null>((a, r) => (!a || r.exposed > a.exposed ? r : a), null); return { expN: b.length, exp: m?.exposed ?? 0, expAt: m?.at ?? null }; };
/** he tries to leave: 24 headings, walking, and three ways with the jump (one held jump, a double, jumps again and again for 5 s, which
 *  is how a wall is climbed); out = 4 m away, or standing 1.5 m higher than he was */
function exits(L0: Level, at: Vec3): { walk: number; jump: number; best: string } {
  const out = { walk: 0, jump: 0, best: '' };
  let top = -Infinity;
  for (const how of ['walk', 'held', 'double', 'again'] as const) for (let k = 0; k < 24; k++) {
    const yaw = (k * Math.PI) / 12, L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: at.x, y: at.y + 0.02, z: at.z }, playerYaw: yaw, enemies: [] } };
    const sim = new Sim(L), p = components.createPlayer(sim, L) as unknown as Actor & B, eye = new GameEye(sim.physics as PhysicsWorld, p, yaw);
    let free = false;
    for (let n = 0; n < (how === 'walk' ? 150 : 300) && !free; n++) {
      const press = how === 'held' ? n === 7 : how === 'double' ? n === 7 || n === 29 : how === 'again' ? n % 14 === 7 : false;
      const i: InputState = how === 'walk' ? scriptedInput(['forward'], [], [], yaw) : scriptedInput(['forward', ...(n > 6 ? ['jump' as const] : [])], press ? ['jump'] : [], [], yaw);
      sim.step(eye.see(i), FIXED_DT);
      const g = p.view().grounded;
      if (g) top = Math.max(top, p.pos.y);
      free = Math.hypot(p.pos.x - at.x, p.pos.z - at.z) >= 4 || (g && p.pos.y > at.y + 1.5);
      if (free && !out.best) out.best = `${how}, heading ${k * 15}°, to (${f(p.pos.x)}, ${f(p.pos.y)}, ${f(p.pos.z)}) in ${f(n * FIXED_DT)} s`;
    }
    if (free) out[how === 'walk' ? 'walk' : 'jump']++;
  }
  if (!out.best) out.best = `NEVER OUT, highest footing ${f(top)}`;
  return out;
}

/** WHICH RULE WOULD HAVE TO GIVE? He stands at a place, eight facings, the game's camera behind him; both whites, awake, run their own
 *  arrival search with one rule changed at a time. An arrival = either of them finds one. */
const RULES: [string, { view?: boolean; drop?: number; up?: number; box?: boolean }][] = [
  ['as it is', {}],
  ['places he can see allowed', { view: true }],
  ['3 m below him allowed, the strike still 2 m up', { drop: 3 }],
  ['3 m below him allowed, the strike 3 m up too', { drop: 3, up: 3 }],
  ['both: seen, and 3 m below with the strike 3 m up', { view: true, drop: 3, up: 3 }],
  ['(only to compare) places outside their box allowed', { box: true }],
];
function countRules(L0: Level, places: Vec3[]): void {
  const AP = APPEAR as unknown as { dropMax: number; strikeUp: number }, keep = { ...AP };
  const every = RULES.map(() => 0), any = RULES.map(() => 0), stands = RULES.map(() => 0), still: string[][] = RULES.map(() => []);
  for (const at of places) {
    const ok = RULES.map(() => 0);
    for (let k = 0; k < 8; k++) {
      const yaw = (k * Math.PI) / 4, L: Level = { ...L0, spawns: { ...L0.spawns, player: { x: at.x, y: at.y + 0.02, z: at.z }, playerYaw: yaw } };
      const sim = new Sim(L), p = components.createPlayer(sim, L) as unknown as Actor & B;
      components.spawnEnemies(sim, L);
      p.health.max = p.health.hp = 999;
      const W = sim.actors.filter((a) => a.faction === 'enemy') as B[], eye = new GameEye(sim.physics as PhysicsWorld, p, yaw);
      for (let n = 0; n < 6; n++) sim.step(eye.see(null), FIXED_DT);
      W[0].notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
      sim.step(eye.see(null), FIXED_DT);
      RULES.forEach(([, r], i) => {
        // (the camera the search judges by: the game's, or for `view` one that stands far in front of him looking away: it sees nothing)
        const cam = { ...eye.cam.position };
        p.camera = () => ({ pos: r.view ? { x: cam.x + Math.sin(yaw) * 5000, y: cam.y, z: cam.z + Math.cos(yaw) * 5000 } : cam, yaw });
        const ctx = sim.context(emptyInput(), FIXED_DT);
        AP.dropMax = r.drop ?? keep.dropMax; AP.strikeUp = r.up ?? keep.strikeUp;
        try {
          if (W.some((w, j) => !!searchAppearPoint(ctx, w, p as never, { ...p.pos }, w.id * 1000 + j, r.box ? undefined : w.appearFilter()).chosen)) ok[i]++;
        } finally { AP.dropMax = keep.dropMax; AP.strikeUp = keep.strikeUp; delete p.camera; }
      });
    }
    ok.forEach((n, i) => { stands[i] += n; if (n === 8) every[i]++; if (n > 0) any[i]++; if (n === 0) still[i].push(`(${f(at.x)}, ${f(at.y)}, ${f(at.z)})`); });
  }
  RULES.forEach(([nm], i) => console.log(`CR ${nm}: an arrival from every facing at ${every[i]} of ${places.length} places, from some at ${any[i]}, from none at ${still[i].length}; ${stands[i]} of ${places.length * 8} stands${still[i].length && still[i].length <= 14 ? ` | none: ${still[i].join(' ')}` : ''}`));
}

describe.runIf(ENV.MEASURE)('DEAD GROUND in the white courts', () => {
  it('every standing place', { timeout: 36_000_000 }, async () => {
    for (const group of (ENV.CS ?? '502,507,514,517').split(',').map(Number)) {
      const t00 = Date.now();
      const L = courtLevel(group), ph = new PhysicsWorld(L), amb = L.spawns.enemies[0].ambush!, b = amb.leash!;
      const near = L.solids.filter((s) => s.box.max.x > b.min.x - 2 && s.box.min.x < b.max.x + 2 && s.box.max.z > b.min.z - 2 && s.box.min.z < b.max.z + 2);
      // NAMED SPOTS (CS_SPOTS=x,y,z;…), 20 facings each; and the battlement stones he can still stand on, wall by wall, those just
      // outside the whites' box too (W2's south edge begins where the drill yard's box ends)
      const line = (nm: string, at: Vec3[], k: number) => {
        const rs = at.flatMap((q) => Array.from({ length: k }, (_, i) => stand(L, q, (i * 2 * Math.PI) / k, LATE)));
        const fs = rs.map((r) => r.first).filter((v) => v < Infinity), e = expo(rs);
        console.log(`CN group ${group} ${nm}: ${at.length} places, ${rs.length} stands: struck within ${WITHIN} s ${rs.filter((r) => r.first <= WITHIN).length}, never in ${LATE} s ${rs.length - fs.length}, slowest hit ${fs.length ? f(Math.max(...fs)) : '-'} s; a white exposed over ${WITHIN} s and not striking in ${e.expN}, longest ${f(e.exp)} s; he came to rest at (${f(rs[0].end.x)}, ${f(rs[0].end.y)}, ${f(rs[0].end.z)}); inside their box ${at.filter((q) => q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z).length}/${at.length}`);
      };
      if (ENV.CS_SPOTS) for (const q of ENV.CS_SPOTS.split(';')) { const [x, y, z] = q.split(',').map(Number); line(`the spot (${x}, ${y}, ${z})`, [{ x, y: ph.groundHeight(x, z, y + 0.6).y, z }], 20); }
      {
        const walls = new Map<string, Vec3[]>();
        for (const q of L.solids) {
          if (q.tag !== 'merlon' || isUnstandableTop(q as B) || q.box.max.x < b.min.x - 1.5 || q.box.min.x > b.max.x + 1.5 || q.box.max.z < b.min.z - 1.5 || q.box.min.z > b.max.z + 1.5) continue;
          const alongX = q.box.max.x - q.box.min.x > q.box.max.z - q.box.min.z, k = alongX ? `along z ${f((q.box.min.z + q.box.max.z) / 2)}` : `along x ${f((q.box.min.x + q.box.max.x) / 2)}`;
          walls.set(k, [...(walls.get(k) ?? []), { x: (q.box.min.x + q.box.max.x) / 2, y: q.box.max.y, z: (q.box.min.z + q.box.max.z) / 2 }]);
        }
        for (const [k, at] of walls) line(`battlement stones ${k}, y ${f(at[0].y)}`, at, 4);
        if (!walls.size) console.log(`CN group ${group}: no battlement stone he can stand on`);
        await breathe();
      }
      if (ENV.CS_NAMED) continue; // (only the named places)
      if (ENV.CS_DROP) {
        // THE POCKET AT W1's WEST END: the real player goes west off the deck, walking, running and with a jump
        const ins: Vec3[] = [], how: Record<string, string> = {};
        let n = 0;
        for (const mode of ['walk', 'sprint', 'jump']) {
          let k = 0, t = 0;
          for (let z = 789; z <= 791.8; z += 0.2) for (const a of [-120, -105, -90, -75, -60]) {
            const yaw = (a * Math.PI) / 180, at = { x: -36, y: 70.52, z }, L2: Level = { ...L, spawns: { ...L.spawns, player: at, playerYaw: yaw, enemies: [] } };
            const sim = new Sim(L2), p = components.createPlayer(sim, L2) as unknown as Actor & B, eye = new GameEye(sim.physics as PhysicsWorld, p, yaw);
            for (let q = 0; q < 150; q++) sim.step(eye.see(scriptedInput(mode === 'sprint' ? ['forward', 'sprint'] : ['forward'], mode === 'jump' && q === 12 ? ['jump'] : [], [], yaw)), FIXED_DT);
            t++; n++;
            if (p.pos.x < -36.9 && p.pos.y < 69.2 && p.view().grounded) { k++; ins.push({ ...p.pos }); }
          }
          how[mode] = `${k}/${t}`;
        }
        console.log(`CD off W1's west end: ends in the pocket walking ${how.walk}, running ${how.sprint}, jumping ${how.jump}`);
        for (const at of [ins[0], ins[Math.floor(ins.length / 2)], ins[ins.length - 1]].filter(Boolean)) { const ex = exits(L, at); console.log(`CD in the pocket at (${f(at.x, 2)}, ${f(at.y, 2)}, ${f(at.z, 2)}): out walking ${ex.walk}/24, jumping ${ex.jump}/72 (${ex.best})`); }
        continue;
      }
      if (ENV.CS_COUNT) { countRules(L, ENV.CS_COUNT.split(';').map((q) => { const [x, y, z] = q.split(',').map(Number); return { x, y, z }; })); continue; }
      const places: Place[] = [], slid: Vec3[] = [];
      const only = ENV.CS_BOX?.split(',').map(Number);
      for (let x0 = Math.floor(b.min.x); x0 < b.max.x; x0 += G) for (let z0 = Math.floor(b.min.z); z0 < b.max.z; z0 += G) {
        if (only && (x0 < only[0] || x0 > only[1] || z0 < only[2] || z0 > only[3])) continue;
        const had: number[] = [];
        for (const [dx, dz] of [[0.5, 0.5], [0.17, 0.5], [0.83, 0.5], [0.5, 0.17], [0.5, 0.83], [0.17, 0.17], [0.83, 0.17], [0.17, 0.83], [0.83, 0.83]])
          for (const q of restsAt(ph, near, x0 + dx * G, z0 + dz * G, b.min.y - 4, b.max.y + 3)) if (q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z) if (Math.hypot(q.x - x0 - dx * G, q.z - z0 - dz * G) > 0.35 ? !slid.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 0.7 * G && Math.abs(o.y - q.y) < 0.4) : !had.some((y) => Math.abs(y - q.y) < 0.7)) { if (Math.hypot(q.x - x0 - dx * G, q.z - z0 - dz * G) > 0.35) slid.push(q); else had.push(q.y); places.push({ ...q, ci: Math.floor(q.x / G), ck: Math.floor(q.z / G) }); }
      }
      // the walking flood from the reds' and whites' own floor: which of the places can he walk to
      const F = new Flood({ ...L, solids: L.solids.filter((s) => s.id < 900000) });
      const seed = L.spawns.enemies.map((e) => F.start(e.pos.x, e.pos.z)), reached = [...F.reach(seed, L.solids.filter((s) => s.id >= 900000).map((s) => s.box))].map((n) => F.at[n]);
      const key = (x: number, z: number) => `${Math.floor(x)},${Math.floor(z)}`, byCell = new Map<string, Vec3[]>();
      for (const q of reached) byCell.set(key(q.x, q.z), [...(byCell.get(key(q.x, q.z)) ?? []), q]);
      const walkable = (p: { x: number; y: number; z: number }) => [-1, 0, 1].some((i) => [-1, 0, 1].some((k) => (byCell.get(key(p.x + i, p.z + k)) ?? []).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.6 && Math.abs(q.y - p.y) < 0.6)));
      const N = places.length;
      console.log(`CS group ${group}: ${N} standing places, ${places.filter(walkable).length} of them walked to; ${f((Date.now() - t00) / 1000, 0)} s to list`);
      if (group === 507) {
        // THE SWEEP's OWN TEST: the slot of the garden fight that stood still (he rests at (-23.6, 66.07, 867.24)) must be on the list
        const d = (q: Place) => Math.hypot(q.x + 23.6, q.y - 66.07, q.z - 867.24), n = places.reduce((a, q) => (d(q) < d(a) ? q : a));
        console.log(`CS group 507: nearest listed place to the moat's slot: (${f(n.x, 2)}, ${f(n.y, 2)}, ${f(n.z, 2)}), ${f(d(n), 2)} m off`);
      }
      await breathe();
      const reached1 = new Set<Place>(), t1 = Date.now(), miss: { p: Place; one: Stand[] }[] = [], times: number[] = [];
      const step = Number(ENV.CS_EVERY ?? 1);
      let done = 0;
      for (let i = 0; i < N; i += step) {
        const p = places[i], a = ((i * 0.618034) % 1) * 2 * Math.PI, rs = [stand(L, p, a, PASS1)]; // (one facing; the places beside it look other ways)
        done++;
        times.push(...rs.map((r) => r.first));
        if (rs.some((r) => r.first < Infinity)) reached1.add(p);
        if (rs.some((r) => r.first > WITHIN)) miss.push({ p, one: rs });
        if (done % 250 === 0) { console.log(`CS group ${group} … ${done} of ${Math.ceil(N / step)} places, ${miss.length} missed, ${f((Date.now() - t1) / 1000, 0)} s`); await breathe(); }
      }
      times.sort((q, r) => q - r);
      console.log(`CS group ${group} PASS 1: ${done} places, ${miss.length} missed; first cut median ${f(times[Math.floor(times.length / 2)])} s; ${f((Date.now() - t1) / 1000, 0)} s to run, ${f((Date.now() - t1) / Math.max(1, times.length), 0)} ms a stand`);
      await breathe();
      // (a cell's neighbours look into the same hole: 20 facings each)
      const bad: { p: Place; in6: number; never: number; slow: number; end: Vec3; exp: number; expN: number; expAt: Vec3 | null }[] = [];
      for (const { p } of miss) {
        const rs = Array.from({ length: K2 }, (_, k) => stand(L, p, (k * 2 * Math.PI) / K2, LATE));
        const in6 = rs.filter((r) => r.first <= WITHIN).length, never = rs.filter((r) => r.first === Infinity).length;
        await breathe();
        if (never < K2) reached1.add(p);
        if (in6 < K2) bad.push({ p, in6, never, slow: Math.max(...rs.filter((r) => r.first < Infinity).map((r) => r.first), 0), end: rs[0].end, ...expo(rs) });
      }
      // patches: places in touching cells at like heights
      const left = new Set(bad), patches: (typeof bad)[] = [];
      while (left.size) {
        const [s] = left, patch = [s];
        left.delete(s);
        for (let i = 0; i < patch.length; i++) for (const q of [...left]) if (Math.abs(q.p.ci - patch[i].p.ci) <= 1 && Math.abs(q.p.ck - patch[i].p.ck) <= 1 && Math.abs(q.p.y - patch[i].p.y) < 1.3) { patch.push(q); left.delete(q); }
        patches.push(patch);
      }
      // CAN HE BE TRAPPED? (the palace owner) Every piece of floor he can stand on, joined where he can walk both ways (a step at most
      // between places side by side); a piece where the whites reach him nowhere, from no facing tried; and his ways off it
      {
        const at = new Map<string, Place[]>();
        for (const q of places) { const k = `${q.ci},${q.ck}`; at.set(k, [...(at.get(k) ?? []), q]); }
        const piece = new Map<Place, number>(), pieces: Place[][] = [];
        for (const q0 of places) {
          if (piece.has(q0)) continue;
          const mine = [q0], id = pieces.length;
          piece.set(q0, id);
          for (let i = 0; i < mine.length; i++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const r of at.get(`${mine[i].ci + dx},${mine[i].ck + dz}`) ?? []) if (!piece.has(r) && Math.abs(r.y - mine[i].y) <= MOVE.stepHeight + 0.05) { piece.set(r, id); mine.push(r); }
          pieces.push(mine);
        }
        const dead = pieces.filter((m) => step === 1 && !m.some((q) => reached1.has(q)));
        console.log(`CS group ${group} PIECES of floor: ${pieces.length} (the largest ${pieces.map((m) => m.length).sort((a, c) => c - a).slice(0, 6).join(', ')} places); the whites reach him nowhere on ${dead.length}`);
        for (const m of dead) {
          const tries = [m[0], m[Math.floor(m.length / 2)], m[m.length - 1]].filter((q, i, l) => l.indexOf(q) === i).map((q) => ({ q, ex: exits(L, q) }));
          const off = tries.every(({ ex }) => ex.walk + ex.jump > 0), xs = m.map((q) => q.x), zs = m.map((q) => q.z);
          console.log(`CS group ${group} DEAD PIECE${off ? '' : ' WITH NO WAY OFF'}: ${m.length} places, x ${f(Math.min(...xs))}…${f(Math.max(...xs))} z ${f(Math.min(...zs))}…${f(Math.max(...zs))} y ${f(m[0].y)}, on ${ph.groundHeight(m[0].x, m[0].z, m[0].y + 0.2).solid?.tag ?? 'ground'}, ${m.some(walkable) ? 'walked or dropped to' : 'not walked to'}; ways off: ${tries.map(({ q, ex }) => `from (${f(q.x)}, ${f(q.z)}) walking ${ex.walk}/24, jumping ${ex.jump}/72, ${ex.best}`).join(' | ')}`);
          await breathe();
        }
      }
      // CUT OFF: a place whose floor shares nothing with the whites' own: there the gate's stalled rule would open it (after 90 + 60 s)
      const gate = (L.barredGates ?? []).find((q) => q.groups.includes(group));
      if (gate) {
        const fl = courtFloor(new PhysicsWorld({ ...L, solids: L.solids.filter((q) => q.id < 900000) }), gate.court), theirs = new Set(L.spawns.enemies.flatMap((e) => [...fl(e.pos)]));
        const alone = places.filter((q) => { const his = [...fl(q)]; return his.length > 0 && !his.some((k) => theirs.has(k)); });
        const rest = alone.filter((q) => bad.some((r) => r.p === q && r.never > 0));
        console.log(`CS group ${group} CUT OFF from the whites' floor (gate ${gate.id}): ${alone.length} places, ${rest.length} of them places to rest${rest.length ? `: ${rest.slice(0, 24).map((q) => `(${f(q.x)}, ${f(q.y)}, ${f(q.z)})`).join(' ')}` : ''}`);
      }
      patches.sort((q, r) => Math.max(...r.map((k) => k.never)) - Math.max(...q.map((k) => k.never)) || r.length - q.length);
      console.log(`CS group ${group} THE RULE: places where a white stands exposed over ${WITHIN} s and does not strike him: ${bad.filter((q) => q.expN > 0).length}; places to rest (not struck in ${LATE} s from some facing, no white exposed): ${bad.filter((q) => q.never > 0 && q.expN === 0).length}\nCS group ${group} PASS 2: ${bad.length} places not struck within ${WITHIN} s from every one of ${K2} facings, in ${patches.length} patches; ${bad.filter((q) => q.never === K2).length} never struck from any facing in ${LATE} s`);
      patches.forEach((patch, i) => {
        const w = patch.reduce((q, r) => (r.never > q.never || (r.never === q.never && r.in6 < q.in6) ? r : q)), xs = patch.map((q) => q.p.x), zs = patch.map((q) => q.p.z), ys = patch.map((q) => q.p.y);
        const all20 = Array.from({ length: 20 }, (_, k) => stand(L, w.p, (k * Math.PI) / 10, LATE));
        w.in6 = all20.filter((r) => r.first <= WITHIN).length; w.never = all20.filter((r) => r.first === Infinity).length; Object.assign(w, expo(all20)); w.slow = Math.max(0, ...all20.filter((r) => r.first < Infinity).map((r) => r.first));
        const ex = exits(L, w.p), walk = patch.filter((q) => walkable(q.p)).length;
        console.log(`CS group ${group} patch ${i + 1}: ${patch.length} places, x ${f(Math.min(...xs))}…${f(Math.max(...xs))} z ${f(Math.min(...zs))}…${f(Math.max(...zs))} y ${f(Math.min(...ys))}…${f(Math.max(...ys))} | worst (${f(w.p.x, 2)}, ${f(w.p.y, 2)}, ${f(w.p.z, 2)}): within ${WITHIN} s ${w.in6}/20, never in ${LATE} s ${w.never}/20, slowest hit ${f(w.slow)} s; a white exposed over ${WITHIN} s in ${w.expN}/20, longest ${f(w.exp)} s${w.expAt ? ` at (${f(w.expAt.x)}, ${f(w.expAt.y)}, ${f(w.expAt.z)})` : ''}; he came to rest at (${f(w.end.x)}, ${f(w.end.y)}, ${f(w.end.z)}) on ${ph.groundHeight(w.end.x, w.end.z, w.end.y + 0.2).solid?.tag ?? 'ground'} | walked to ${walk}/${patch.length}; leaves it walking ${ex.walk}/24 headings, jumping ${ex.jump}/72 (${ex.best})`);
      });
      if (ENV.CS_SOLIDS) { const [x0, x1, z0, z1] = ENV.CS_SOLIDS.split(',').map(Number); for (const q of L.solids) if (q.box.max.x > x0 && q.box.min.x < x1 && q.box.max.z > z0 && q.box.min.z < z1) console.log(`CSS ${q.id} ${q.tag} x ${f(q.box.min.x, 2)}…${f(q.box.max.x, 2)} y ${f(q.box.min.y, 2)}…${f(q.box.max.y, 2)} z ${f(q.box.min.z, 2)}…${f(q.box.max.z, 2)}${q.slideTop ? ' slide' : ''}`); for (let z = z0; z <= z1; z += 0.5) console.log(`CSG z ${f(z)}: ${Array.from({ length: Math.round((x1 - x0) * 2) + 1 }, (_, i) => f(ph.terrain.height(x0 + i / 2, z))).join(' ')}`); }
      for (const q of bad) console.log(`CSP ${group} ${f(q.p.x, 2)} ${f(q.p.y, 2)} ${f(q.p.z, 2)} in6 ${q.in6} never ${q.never} slow ${f(q.slow)} exposed ${q.expN} longest ${f(q.exp)}`);
      expect(done).toBeGreaterThan(0);
    }
  });
});
