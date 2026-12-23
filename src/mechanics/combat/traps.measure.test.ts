// PLACES THAT HOLD THE PLAYER (the Mechanics Lead's ruling, a condition of the palace's merge): the real player is let fall from about
// 1.2 m over every floor of the palace, on a grid; a place where he never comes to stand holds him. MEASURE=1; TR_SEED, TR_STEP (m),
// TR_BOX=x0,x1,z0,z1 (only there), TR_ONLY=space ids, TR_FOOT=x,y,z;… (on foot into named places)
// HELD WITH A DIRECTION HELD (TR_HELD=1; lines TRF): the Lead's word, sharpened: with a direction held he stays within 0.75 m for 2 s AND EITHER
// is off his feet for the whole of those 2 s (a hang) OR ground and air change at least four times in them (a shake). The count by the old
// rule (off his feet on at least one of those steps: also a player who lands at a wall's foot and runs on against it) is printed beside the
// new one, once. From every floor of the search that has something beside it (within 1.5 m), standing, jumping and falling
// from 3.5 m, forward held for 5 s, with and without attacks; then every key let go for 3 s. Takes TR_SEED, TR_STEP, TR_BOX, TR_ONLY;
// TR_ATTACKS=none,light,heavy,charge,drop (which presses; default all); TR_MINS (stop taking new points after so many minutes and print
// what there is). Two controls run first: the known place on the slot gorge's run-rock, and a plain wall (standing, jumping,
// falling), which must give 0.
import { expect, it } from 'vitest';
import type { Actor, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { fortGraph } from '../../world/journey/palace/graph';
import { PALACE_STAGES } from '../../world/journey/palace/palace';
import { BARRIER_TAGS } from '../../world/journey/palace/stage.testkit';
import { openHeadings } from '../player/enclosure';
import { isUnstandableTop } from '../shared/kinematics';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ENV = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const R = 0.35, H = 1.7, DROP = 1.2, f = (v: number, d = 2) => v.toFixed(d);
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
interface Hit { from: Vec3; at: Vec3; why: string; space: string; mode: string; how: string; stuck: number; by?: Vec3 }

class Faller {
  readonly sim: Sim;
  readonly p: Actor & B;
  readonly ph: PhysicsWorld;
  private freed = false;
  constructor(L: Level) {
    const E: Level = { ...L, spawns: { ...L.spawns, enemies: [] }, forts: [] };
    this.sim = new Sim(E);
    this.p = components.createPlayer(this.sim, E) as unknown as Actor & B;
    this.ph = this.sim.physics as PhysicsWorld;
    this.p.health.max = this.p.health.hp = 9999;
    this.sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') this.freed = true; });
  }
  put(q: Vec3): void { Object.assign(this.p.pos, q); Object.assign(this.p.vel, { x: 0, y: 0, z: 0 }); }
  step(i: InputState): void { if (this.p.health.hp < 5000) this.p.health.hp = 9999; this.sim.step(i, FIXED_DT); }
  takeFreed(): boolean { const v = this.freed; this.freed = false; return v; }
  get grounded(): boolean { return this.p.view().grounded; }
  /** he stands at `q` for a few steps (his grab limit and his last safe ground come from here) */
  stand(q: Vec3): boolean {
    (this.p as B).respawn({ x: q.x, y: q.y + 0.02, z: q.z }, this.sim.context(emptyInput(), FIXED_DT)); // (a clean state: a hang, a slide or a stagger of the last fall is gone)
    for (let k = 0; k < 8; k++) this.step(emptyInput());
    return this.grounded && Math.hypot(this.p.pos.x - q.x, this.p.pos.y - q.y, this.p.pos.z - q.z) < 0.3;
  }
  /** from now on without input: does he come to stand, or does something hold him? */
  settle(secs = 5): { held: string; at: Vec3; mode: string; stood: boolean; hung: number; stuck: number } {
    this.freed = false;
    let since = 0; // (the moment he stopped: from there on he stays within 0.12 m)
    let still = 0, air = 0, ax = Infinity, ay = 0, az = 0, last = { ...this.p.pos }, mode = '', hung = 0, held: Vec3 | null = null, heldMode = '', t = 0;
    for (let k = 0; k < secs / FIXED_DT; k++) {
      const before = { ...this.p.pos };
      // (he grabbed a ledge by himself: he lets go and falls on)
      const hang = /hang|climb/i.test(mode);
      if (hang) hung++;
      this.step(hang && hung % 10 === 1 ? scriptedInput(['sneak'], ['sneak']) : emptyInput());
      const q = this.p.pos, g = this.grounded;
      if (this.freed) return { held: `freed by the game after ${((k + 1) * FIXED_DT).toFixed(1)} s`, at: held ?? before, mode: heldMode || mode, stood: false, hung, stuck: (k + 1 - since) * FIXED_DT };
      mode = String((this.p as B).body?.mode ?? this.p.view().anim);
      still = g && Math.hypot(q.x - last.x, q.y - last.y, q.z - last.z) < 0.005 ? still + 1 : 0;
      last = { ...q };
      if (still >= 6) return { held: held ? `held ${t.toFixed(1)} s, then stands by himself` : '', at: held ?? last, mode: heldMode || mode, stood: !held, hung, stuck: t };
      if (g || mode === 'swim' || /hang|mantle|climb/i.test(mode) || Math.hypot(q.x - ax, q.y - ay, q.z - az) > 0.12) { air = 0; ax = q.x; ay = q.y; az = q.z; since = k + 1; } else air++;
      if (air > 60) { held ??= { ...q }; heldMode ||= mode; t = air * FIXED_DT; }
    }
    return { held: held ? 'held to the end, not freed' : '', at: held ?? last, mode: heldMode || mode, stood: false, hung, stuck: air * FIXED_DT };
  }
}

/** what touches him there: every solid within 6 cm of his body, and how steep the ground under him is */
function between(ph: PhysicsWorld, L: Level, q: Vec3): string {
  const m = 0.06, t: string[] = [];
  for (const s of L.solids) {
    const b = s.box;
    if (b.max.x < q.x - R - m || b.min.x > q.x + R + m || b.max.z < q.z - R - m || b.min.z > q.z + R + m || b.max.y < q.y - m || b.min.y > q.y + H + m) continue;
    t.push(`#${s.id} ${s.tag ?? s.material} x ${f(b.min.x)}…${f(b.max.x)} y ${f(b.min.y)}…${f(b.max.y)} z ${f(b.min.z)}…${f(b.max.z)}`);
  }
  const h = (x: number, z: number) => ph.terrain.height(x, z), e = 0.35;
  return `${t.slice(0, 8).join(' | ') || 'no solid'}; ground under him ${f(h(q.x, q.z))}, at his sides x ${f(h(q.x - e, q.z))} / ${f(h(q.x + e, q.z))}, z ${f(h(q.x, q.z - e))} / ${f(h(q.x, q.z + e))}`;
}

/** the palace's solids and ground, as one number a seed (the same number: the same search) */
function shape(L: Level): string {
  let h = 2166136261;
  const mix = (v: number) => { h = Math.imul(h ^ Math.round(v * 1000), 16777619) >>> 0; };
  const near = L.solids.filter((s) => s.box.max.x > -62 && s.box.min.x < 114 && s.box.max.z > 750 && s.box.min.z < 962).map((s) => [s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z, isUnstandableTop(s as B) ? 1 : 0]).sort((a, b) => { for (let i = 0; i < 7; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; });
  for (const r of near) r.forEach(mix);
  const ph = new PhysicsWorld(L);
  for (let x = -62; x <= 114; x += 0.5) for (let z = 750; z <= 962; z += 0.5) mix(ph.terrain.height(x, z));
  return `${near.length} solids, ${h.toString(16)}`;
}

it.skipIf(!ENV.MEASURE)('places that hold the player', { timeout: 36_000_000 }, async () => {
  // (the control: the same level with only the gorge's fill taken out)
  if (ENV.TR_NOFILL) (PALACE_STAGES as unknown as Record<string, boolean>).gorgeFill = false;
  if (ENV.TR_SHAPE) { for (const s of [1, 2, 3]) console.log(`TR seed ${s}: ${shape(buildJourney(s))}`); return; }
  const seed = Number(ENV.TR_SEED ?? 1), G = Number(ENV.TR_STEP ?? 0.25), L = buildJourney(seed), F = new Faller(L), g = fortGraph(L);
  // NAMED PLACES (TR_NAMED=x,y,z;…): put exactly there, then falls on a 0.1 m grid within 0.8 m of it, from the height given and 1.2 m
  // over it: how each ends (stands, hangs on a ledge, held)
  const ring = (q: Vec3, r0: number, r1: number, dy: number, far = 3): Vec3[] => {
    const out: Vec3[] = [];
    for (let r = r0; r <= r1 + 1e-6; r += 0.5) for (let k = 0; k < 16; k++) {
      const x = q.x + r * Math.sin((k * Math.PI) / 8), z = q.z + r * Math.cos((k * Math.PI) / 8);
      for (const top of [q.y + dy, q.y + 0.3]) {
        const y = F.ph.groundHeight(x, z, top).y;
        if (Number.isFinite(y) && Math.abs(y - q.y) <= far && !out.some((o) => Math.hypot(o.x - x, o.y - y, o.z - z) < 0.2) && F.ph.isFree({ min: { x: x - R, y: y + 0.03, z: z - R }, max: { x: x + R, y: y + H, z: z + R } })) out.push({ x, y, z });
      }
    }
    return out;
  };
  if (ENV.TR_NAMED) {
    for (const w of ENV.TR_NAMED.split(';')) {
      const [x, y, z] = w.split(',').map(Number), q = { x, y, z }, by0 = ring(q, 1, 12, 1.5, 14).find((o) => F.stand(o)), by = by0 ?? q;
      if (!by0) console.log(`TRN (${w}): no ground within 12 m to stand on first; the ground under it is ${f(F.ph.groundHeight(x, z, y + 0.1).y)}: put there straight away`);
      if (!by) { console.log(`TRN (${w}): no ground beside it to stand on`); continue; }
      const free = F.ph.isFree({ min: { x: x - R, y, z: z - R }, max: { x: x + R, y: y + H, z: z + R } });
      F.stand(by); F.put(q);
      const e = F.settle(6), t = new Map<string, number>(), held: string[] = [];
      for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) for (const up of [0, 1.2]) {
        const c = { x: x + dx / 10, y: y + up, z: z + dz / 10 };
        if (!F.ph.isFree({ min: { x: c.x - R, y: c.y, z: c.z - R }, max: { x: c.x + R, y: c.y + H, z: c.z + R } }) || (!F.stand(by) && by0)) continue;
        F.put(c);
        const r = F.settle(5), k = r.held ? 'HELD' : r.stood ? (r.hung ? 'hangs on a ledge, then stands' : 'stands') : `neither: ${r.mode}`;
        t.set(k, (t.get(k) ?? 0) + 1);
        if (r.held) held.push(`(${f(r.at.x)}, ${f(r.at.y)}, ${f(r.at.z)}) ${r.mode}`);
      }
      console.log(`TRN (${w}): ${free ? 'free for his body' : 'INSIDE A SOLID'}; put there he ${e.held ? `is HELD (${e.held})` : e.stood ? 'comes to stand' : `neither stands nor is held, mode ${e.mode}`}${e.hung ? ', after hanging on a ledge' : ''} at (${f(e.at.x)}, ${f(e.at.y)}, ${f(e.at.z)}); falls round it: ${[...t].map(([k, n]) => `${k} ${n}`).join(', ')}${held.length ? `; held at ${[...new Set(held)].slice(0, 6).join(' ')}` : ''} | ${between(F.ph, L, q)}`);
      await breathe();
    }
    return;
  }
  if (ENV.TR_ROUND) {
    for (const w of ENV.TR_ROUND.split(';')) {
      const [x, y, z] = w.split(',').map(Number), t: string[] = [];
      for (const s of L.solids) { const b = s.box, d = Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z)); if (d < 5 && b.max.y > y - 1 && b.min.y < y + 6) t.push(`${f(d, 1)} m: ${s.tag ?? s.material} x ${f(b.min.x, 1)}…${f(b.max.x, 1)} y ${f(b.min.y, 1)}…${f(b.max.y, 1)} z ${f(b.min.z, 1)}…${f(b.max.z, 1)}`); }
      const row = (dx: number, dz: number) => [-4, -3, -2, -1, -0.5, 0, 0.5, 1, 2, 3, 4].map((k) => f(F.ph.terrain.height(x + dx * k, z + dz * k), 1)).join(' ');
      const zs = (L.zones as B[]).filter((q) => q.box && x > q.box.min.x - 1 && x < q.box.max.x + 1 && z > q.box.min.z - 1 && z < q.box.max.z + 1 && q.box.min.y < y + 8 && q.box.max.y > y - 14).map((q) => `${q.kind ?? q.type ?? '?'} y ${f(q.box.min.y, 1)}…${f(q.box.max.y, 1)}`);
      console.log(`TRR (${w}): ground along x ${row(1, 0)} | along z ${row(0, 1)} | zones: ${zs.join(', ') || 'none'} | ${t.slice(0, 9).join(' | ') || 'no solid within 5 m'}`);
    }
    return;
  }
  // A WAY ON FOOT (TR_WAY=x,y,z>x,z>x,z;…): from the first point along the others, walking, sprinting, rolling, hopping; what stops him
  if (ENV.TR_WAY) {
    for (const w of ENV.TR_WAY.split(';')) for (const how of ['walk', 'sprint', 'roll', 'jump'] as const) {
      const [a, ...rest] = w.split('>'), [x, y, z] = a.split(',').map(Number), to = rest.map((q) => q.split(',').map(Number));
      if (!F.stand({ x, y: F.ph.groundHeight(x, z, y + 0.5).y, z })) { console.log(`TRW ${w}: no footing at the start`); break; }
      let i = 0, best = Infinity, stall = 0, freedAt = '';
      const log: string[] = [];
      for (let k = 0; k < 1500 && i < to.length; k++) {
        const dx = to[i][0] - F.p.pos.x, dz = to[i][1] - F.p.pos.z, d = Math.hypot(dx, dz);
        if (d < 0.4) { log.push(`reaches (${to[i].join(', ')}) at y ${f(F.p.pos.y)}`); i++; best = Infinity; stall = 0; continue; }
        if (d < best - 0.05) { best = d; stall = 0; } else if (++stall > 150) break;
        const was = { ...F.p.pos };
        F.step(scriptedInput(how === 'sprint' ? ['forward', 'sprint'] : ['forward'], (how === 'roll' && k % 50 === 20) || (how === 'jump' && k % 45 === 20) ? [how === 'roll' ? 'dodge' : 'jump'] : [], [], Math.atan2(dx, dz)));
        if (F.takeFreed()) { freedAt = `FREED BY THE GAME from (${f(was.x)}, ${f(was.y)}, ${f(was.z)})`; break; }
      }
      const p = { ...F.p.pos }, r = freedAt ? null : F.settle(5);
      console.log(`TRW ${w} ${how}: ${log.join('; ') || 'reaches none'}; ends at (${f(p.x)}, ${f(p.y)}, ${f(p.z)})${freedAt ? `, ${freedAt}` : r?.held ? `, then HELD (${r.held}) at (${f(r.at.x)}, ${f(r.at.y)}, ${f(r.at.z)})` : r?.stood ? `, stands at (${f(r.at.x)}, ${f(r.at.y)}, ${f(r.at.z)})` : ', neither'}`);
      await breathe();
    }
    return;
  }
  // FROM THE ROCKS UP TO THE RIM (TR_RIM=x0,x1,z0,z1,top,dir;…): sprinting over the edge of a rock top toward dir (−1 west, 1 east), one jump
  // and a second one in the air at every pair of moments: does he ever stand 1.5 m or more over the rock?
  if (ENV.TR_RIM) {
    for (const w of ENV.TR_RIM.split(';')) {
      const [x0, x1, z0, z1, top, dir] = w.split(',').map(Number);
      let n = 0, up = 0, high = -Infinity, where = '';
      for (let z = z0; z <= z1; z += 2) for (const slant of [-0.5, 0, 0.5]) for (const j1 of [2, 5, 8, 11]) for (const j2 of [10, 16, 22, 28]) {
        const s0 = { x: dir < 0 ? x1 - 0.1 : x0 + 0.1, y: top, z };
        if (!F.stand(s0)) continue;
        n++;
        for (let k = 0; k < 150; k++) {
          F.step(scriptedInput(['forward', 'sprint', 'jump'], k === j1 || k === j1 + j2 ? ['jump'] : [], [], (dir * Math.PI) / 2 + slant));
          high = Math.max(high, F.p.pos.y);
          if (k > j1 + 5 && F.grounded) break;
        }
        const r = F.settle(3);
        if (r.stood && r.at.y > top + 1.5) { up++; where ||= `(${f(r.at.x)}, ${f(r.at.y)}, ${f(r.at.z)}) from z ${z}`; }
      }
      console.log(`TRM (${w}): ${n} tries, stands on the rim in ${up}${where ? `, first at ${where}` : ''}; highest feet ${f(high)}`);
      await breathe();
    }
    return;
  }
  // AN EXACT REPLAY (TR_REPLAY=x,y,z>x,y,z;…, as TRL prints them): he stands at the first, is moved to the second, no input; every 0.1 s
  if (ENV.TR_REPLAY) {
    for (const w of ENV.TR_REPLAY.split(';')) {
      const [a, b] = w.split('>').map((q) => q.split(',').map(Number)), out: string[] = [];
      F.stand({ x: a[0], y: a[1], z: a[2] }); F.takeFreed(); F.put({ x: b[0], y: b[1], z: b[2] });
      let end = 'not freed in 10 s';
      for (let k = 0; k < 600; k++) {
        F.step(emptyInput());
        const p = F.p.pos, W = (F.p as B).stuckWin;
        if (F.takeFreed()) { end = `freed at ${f((k + 1) / 60)} s`; break; }
        if (k % 6 === 5) out.push(`${f((k + 1) / 60, 1)} ${(F.p as B).body?.mode}${F.grounded ? ' g' : ''} (${f(p.x, 3)}, ${f(p.y, 3)}, ${f(p.z, 3)}) window ${W?.on ? f(W.t) : 'off'}`);
      }
      console.log(`TRY ${w}: ${end}\n${out.map((l) => `TRY   ${l}`).join('\n')}`);
    }
    return;
  }
  const where0 = (q: Vec3): string => {
    const g0 = fortGraph(L), d = (b: Level['bounds']) => Math.hypot(Math.max(b.min.x - q.x, 0, q.x - b.max.x), Math.max(b.min.z - q.z, 0, q.z - b.max.z));
    return [...g0.spaces.map((s) => ({ id: s.id, d: d(s.box) })), ...g0.links.map((l) => ({ id: `${l.a}-${l.b}`, d: d(l.at) }))].filter((o) => o.d < 0.02).map((o) => o.id).join('/') || 'in no court';
  };
  // THE GROUND AS A TABLE (TR_SECTION=x0,x1,dx,z0,z1,dz)
  if (ENV.TR_SECTION) {
    const [x0, x1, dx, z0, z1, dz] = ENV.TR_SECTION.split(',').map(Number), xs: number[] = [];
    for (let x = x0; x <= x1 + 1e-6; x += dx) xs.push(x);
    console.log(`TRG seed ${seed} z \\ x ${xs.map((x) => f(x, 1).padStart(6)).join(' ')}`);
    for (let z = z0; z <= z1 + 1e-6; z += dz) console.log(`TRG ${f(z, 1).padStart(7)} ${xs.map((x) => f(F.ph.terrain.height(x, z), 1).padStart(6)).join(' ')}`);
    return;
  }
  // INPUT HELD (TR_HOLD=seconds): he is put (or jumps) there and then nothing, or one of the eight directions, is held all the time.
  // A failure: off his feet and motionless for more than 0.5 s at a stretch, whatever the game does afterwards.
  //   TR_BOX=x0,x1,z0,z1 TR_YS=80,82,… TR_FROM=x,z,y (his last safe ground) | TR_JUMPS=x,y,z@x,z,y;… (the aimed jumps of TR_REACH)
  if (ENV.TR_HOLD) {
    const secs = Number(ENV.TR_HOLD), out = new Map<string, { n: number; most: number; how: Set<string>; mode: Set<string>; back: number; from: string; at: Vec3 }>();
    let cases = 0, bad = 0, ledge = 0, longest = 0;
    const NAMES = ['no input', '0°', '45°', '90°', '135°', '180°', '225°', '270°', '315°', 'on toward it'];
    /** the longest stretch off his feet without moving; the input of each step comes from `inp` (null: over) */
    const watch = (inp: (k: number) => InputState | null, from: string, how: string) => {
      let air = 0, run = 0, most = 0, at: Vec3 = { ...F.p.pos }, mode = '', back = false, away = 0;
      F.takeFreed();
      for (let k = 0; ; k++) {
        const i = inp(k);
        if (!i) break;
        const b = { ...F.p.pos };
        // (TR_ATTACK: a press of 4 steps in the air, 0.1 s after he left the ground and every 0.67 s after that)
        const c = ENV.TR_ATTACK && air >= 6 ? (air - 6) % 40 : -1;
        if (c >= 0 && c < 4) { i.down.attack = true; i.held.attack = (c + 1) * FIXED_DT; if (c === 0) i.pressed.attack = true; } else if (c === 4) i.released.attack = true;
        F.step(i);
        const q = F.p.pos, v = F.p.view();
        air = v.grounded ? 0 : air + 1;
        run = !v.grounded && Math.hypot(q.x - b.x, q.y - b.y, q.z - b.z) < 0.001 ? run + 1 : 0;
        if (run > most) { most = run; at = { ...q }; mode = `${String((F.p as B).body?.mode ?? '?')}/${v.anim}/action ${(F.p as B).combat?.action?.kind ?? 'none'}`; }
        if (F.takeFreed()) { back = true; break; }
        away = v.grounded ? away + 1 : 0;
        if (away > 45) break; // (he has been on his feet for 0.75 s)
      }
      cases++;
      if (most <= 30) return;
      longest = Math.max(longest, most / 60);
      const onLedge = /hang|ledge|climb/i.test(mode);
      if (onLedge) ledge++; else bad++;
      const key = `${onLedge ? 'LEDGE ' : ''}${f(at.x, 1)}, ${f(at.y, 1)}, ${f(at.z, 1)}`, o = out.get(key) ?? { n: 0, most: 0, how: new Set<string>(), mode: new Set<string>(), back: 0, from, at };
      o.n++; o.most = Math.max(o.most, most / 60); o.how.add(how); o.mode.add(mode); if (back) o.back++;
      out.set(key, o);
    };
    const held = (h: number, yaw = 0): InputState => (h === 0 ? emptyInput() : scriptedInput(['forward'], [], [], h === 9 ? yaw : ((h - 1) * Math.PI) / 4));
    if (ENV.TR_JUMPS) {
      const [w, st] = ENV.TR_JUMPS.split('@'), [x, y, z] = w.split(',').map(Number);
      for (const q of st.split(';')) {
        const [sx, sz, sy] = q.split(',').map(Number), o = { x: sx, y: F.ph.groundHeight(sx, sz, sy + 0.5).y, z: sz };
        if (!F.stand(o)) { console.log(`TRH (${q}) no footing`); continue; }
        for (const gait of [['forward'], ['forward', 'sprint']] as const) for (const aim of [-0.12, 0, 0.12]) for (const j1 of [3, 8, 13, 18, 24, 30, 38, 46]) for (const j2 of [0, 8, 14, 20, 28, 36]) for (let h = 0; h < 10; h++) {
          if (!F.stand(o)) continue;
          let near = -1; // (the step at which he came within 1.5 m of the place, or his jumps were spent: from there on `h` is held)
          watch((k) => {
            const yaw = Math.atan2(x - F.p.pos.x, z - F.p.pos.z);
            if (near < 0 && (Math.hypot(x - F.p.pos.x, y - F.p.pos.y, z - F.p.pos.z) < 1.5 || k > 170)) near = k;
            if (near >= 0) return k - near > secs * 60 ? null : held(h, yaw);
            return scriptedInput([...gait, 'jump'], k === j1 || (j2 > 0 && k === j1 + j2) ? ['jump'] : [], [], yaw + aim);
          }, `jump from (${q}) ${gait.length > 1 ? 'sprint' : 'walk'} aim ${aim} ${j1}+${j2}`, NAMES[h]);
        }
        await breathe();
      }
    } else {
      const [x0, x1, z0, z1] = ENV.TR_BOX!.split(',').map(Number), ys = ENV.TR_YS!.split(',').map(Number), [ox, oz, oy] = ENV.TR_FROM!.split(',').map(Number);
      const o = { x: ox, y: F.ph.groundHeight(ox, oz, oy + 0.5).y, z: oz };
      let free = 0;
      for (let x = x0; x <= x1 + 1e-6; x += G) {
        for (let z = z0; z <= z1 + 1e-6; z += G) for (const y of ys) {
          if (!F.ph.isFree({ min: { x: x - R, y, z: z - R }, max: { x: x + R, y: y + H, z: z + R } })) continue;
          free++;
          for (let h = 0; h < 9; h++) {
            if (!F.stand(o)) throw new Error('no footing at TR_FROM');
            F.put({ x, y, z });
            watch((k) => (k > secs * 60 ? null : held(h)), `(${f(x)}, ${f(y)}, ${f(z)})`, NAMES[h]);
          }
        }
        await breathe();
      }
      console.log(`TRH seed ${seed}: ${free} free starting points`);
    }
    console.log(`TRH seed ${seed} ${ENV.TR_ATTACK ? 'WITH ATTACK' : 'no attack'}: ${cases} cases, ${bad} off his feet and motionless for more than 0.5 s, at ${[...out.keys()].filter((k) => !k.startsWith('LEDGE')).length} spots; the longest ${f(longest)} s; ${ledge} more on a ledge or climbing`);
    for (const [k, v] of [...out].sort((p, q) => Number(p[0].startsWith('LEDGE')) - Number(q[0].startsWith('LEDGE')) || q[1].n - p[1].n).slice(0, 60)) console.log(`TRH   (${k}): ${v.n} times, up to ${f(v.most)} s, returned by the game ${v.back}; held: ${[...v.how].join(', ')}; ${[...v.mode].join(' ')}; e.g. ${v.from} | ${between(F.ph, L, v.at)}`);
    return;
  }
  // CAN HE GET THERE (TR_REACH=x,y,z@x,z,y;x,z,y;…: the place @ starts): from ground at each start he runs at the place (three aims, walking
  // and sprinting), jumps at every one of eight moments and once more in the air at every one of six, a dodge in the air in a third of them
  if (ENV.TR_REACH) {
    const [w, st] = ENV.TR_REACH.split('@'), [x, y, z] = w.split(',').map(Number);
    let n = 0, held = 0, touched = 0, best = Infinity;
    const by: string[] = [], where = new Map<string, number>();
    for (const q of st.split(';')) {
      const [sx, sz, sy] = q.split(',').map(Number), o = { x: sx, y: F.ph.groundHeight(sx, sz, sy + 0.5).y, z: sz };
      let m = 0, h = 0, near = Infinity;
      if (!F.stand(o)) { by.push(`(${q}) no footing`); continue; }
      for (const gait of [['forward'], ['forward', 'sprint']] as const) for (const aim of [-0.12, 0, 0.12]) for (const j1 of [3, 8, 13, 18, 24, 30, 38, 46]) for (const j2 of [0, 8, 14, 20, 28, 36]) {
        if (!F.stand(o)) continue;
        m++;
        let freed = false;
        const dash = m % 3 === 0 ? j1 + (j2 || 10) + 6 : -1;
        for (let k = 0; k < 170 && !freed; k++) {
          const dx = x - F.p.pos.x, dz = z - F.p.pos.z;
          F.step(scriptedInput([...gait, 'jump'], k === j1 || (j2 > 0 && k === j1 + j2) ? ['jump'] : k === dash ? ['dodge'] : [], [], Math.atan2(dx, dz) + aim));
          near = Math.min(near, Math.hypot(F.p.pos.x - x, F.p.pos.y - y, F.p.pos.z - z));
          if (F.takeFreed()) freed = true;
          else if (k > j1 + j2 + 8 && F.grounded) break;
        }
        const r = freed ? null : F.settle(6);
        if (r) near = Math.min(near, Math.hypot(r.at.x - x, r.at.y - y, r.at.z - z));
        if (freed || r?.held) { h++; const a = r ? `(${f(r.at.x, 1)}, ${f(r.at.y, 1)}, ${f(r.at.z, 1)})` : 'freed on the way'; where.set(a, (where.get(a) ?? 0) + 1); }
      }
      n += m; held += h; best = Math.min(best, near); if (near < 0.6) touched++;
      by.push(`(${f(o.x, 1)}, ${f(o.y, 1)}, ${f(o.z, 1)}): ${m} tries, held ${h}, nearest ${f(near)} m`);
      await breathe();
    }
    console.log(`TRE seed ${seed} (${w}): ${n} tries, HELD ${held}; nearest ${f(best)} m; starts that came within 0.6 m: ${touched}; held at ${[...where].map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`);
    for (const l of by) console.log(`TRE   ${l}`);
    return;
  }
  // WHERE THE GAME PUTS HIM (TR_BACK=x,y,z@x,z,y>x,z;…): he walks from each start to its second point (his own trail), then lies at the place
  if (ENV.TR_BACK) {
    const [w, st] = ENV.TR_BACK.split('@'), [x, y, z] = w.split(',').map(Number);
    for (const q of st.split(';')) {
      const [a, b] = q.split('>'), [sx, sz, sy] = a.split(',').map(Number), [ex, ez] = b.split(',').map(Number);
      if (!F.stand({ x: sx, y: F.ph.groundHeight(sx, sz, sy + 0.5).y, z: sz })) { console.log(`TRB ${q}: no footing`); continue; }
      for (let k = 0; k < 240 && Math.hypot(ex - F.p.pos.x, ez - F.p.pos.z) > 0.3; k++) F.step(scriptedInput(['forward'], [], [], Math.atan2(ex - F.p.pos.x, ez - F.p.pos.z)));
      const last = { ...F.p.pos };
      let hurtN = 0; const off = F.sim.events.on('playerDamaged', () => void hurtN++), hp0 = F.p.health.hp;
      F.put({ x, y: y + 0.6, z });
      const r = F.settle(10), p1 = { ...F.p.pos };
      console.log(`TRB seed ${seed}, last ground (${f(last.x)}, ${f(last.y)}, ${f(last.z)}): ${r.held || 'not held'}; he is then at (${f(p1.x)}, ${f(p1.y)}, ${f(p1.z)}), ${where0(p1)}; hurt ${hurtN} times, health ${F.p.health.hp - hp0}`);
      if (typeof off === 'function') (off as () => void)();
    }
    return;
  }
  // OFF EVERY RUN-ROCK (TR_OFF=tries a side; the Lead's row): from its top over each side, walking, sprinting, rolling, jumping
  if (ENV.TR_OFF) {
    const N = Number(ENV.TR_OFF), rocks = L.solids.filter((s) => s.tag === 'run-rock' && !isUnstandableTop(s as B));
    let all = 0, bad = 0;
    for (const s of rocks) for (const side of [-1, 1]) {
      const b = s.box, long = b.max.z - b.min.z >= b.max.x - b.min.x, held: string[] = [], tally: Record<string, number> = {};
      let n = 0, noStart = 0;
      for (let k = 0; k < N; k++) {
        const u = (k + 0.5) / N, how = (['walk', 'sprint', 'roll', 'jump'] as const)[k % 4], slant = (((k * 37) % 81) - 40) * (Math.PI / 180);
        const o = long ? { x: side < 0 ? b.min.x + 0.4 : b.max.x - 0.4, y: b.max.y, z: b.min.z + 0.4 + u * (b.max.z - b.min.z - 0.8) } : { x: b.min.x + 0.4 + u * (b.max.x - b.min.x - 0.8), y: b.max.y, z: side < 0 ? b.min.z + 0.4 : b.max.z - 0.4 };
        if (!F.stand(o)) { noStart++; continue; }
        n++;
        const yaw = (long ? (side * Math.PI) / 2 : side < 0 ? Math.PI : 0) + slant;
        let freed = false;
        for (let t = 0; t < 55 && !freed; t++) {
          F.step(scriptedInput(how === 'sprint' ? ['forward', 'sprint'] : ['forward'], (how === 'roll' && t === 1) || (how === 'jump' && t === 3) ? [how === 'roll' ? 'dodge' : 'jump'] : [], [], yaw));
          freed = F.takeFreed();
        }
        const r = freed ? null : F.settle(8), key = freed || r?.held ? 'HELD' : r?.stood ? 'stands' : `neither: ${r?.mode}`;
        tally[key] = (tally[key] ?? 0) + 1;
        if (key === 'HELD') held.push(`${how} from (${f(o.x)}, ${f(o.y)}, ${f(o.z)}) at ${r ? `(${f(r.at.x)}, ${f(r.at.y)}, ${f(r.at.z)}) ${r.held}` : 'freed on the way'}`);
      }
      all += n; bad += held.length;
      console.log(`TRO seed ${seed} rock #${s.id} x ${f(b.min.x, 1)}…${f(b.max.x, 1)} z ${f(b.min.z, 1)}…${f(b.max.z, 1)} top ${f(b.max.y, 1)}, side ${side < 0 ? '−' : '+'}: ${n} tries (${noStart} without a start), ${Object.entries(tally).map(([q, v]) => `${q} ${v}`).join(', ')}${held.length ? ` | ${held.slice(0, 4).join(' | ')}` : ''}`);
      await breathe();
    }
    console.log(`TRO seed ${seed}: ${rocks.length} rocks, ${all} tries, HELD ${bad}`);
    return;
  }
  // ONE FALL TRACED (TR_TRACE=x,y,z;…; from ground beside, no input but letting go of a ledge), 60 s; and once more pressing his way out
  if (ENV.TR_TRACE) {
    for (const w of ENV.TR_TRACE.split(';')) for (const tries of [false, true]) {
      const [x, y, z] = w.split(',').map(Number), q = { x, y, z }, by = ring(q, 0.75, 4, 1.5, 9).find((o) => F.stand(o));
      if (!by) { console.log(`TRQ (${w}): no ground beside`); continue; }
      F.put(q); F.takeFreed();
      const out: string[] = [];
      let was = '', end = 'not freed, not standing after 60 s', t = 0, still = 0, last = { ...F.p.pos };
      for (let k = 0; k < 3600; k++) {
        const m = String((F.p as B).body?.mode ?? ''), hang = /hang|climb/i.test(m), dir = (Math.floor(k / 20) * Math.PI) / 4;
        F.step(tries && k > 90 ? scriptedInput(['forward'], k % 40 === 0 ? ['jump'] : [], [], dir) : hang && k % 10 === 0 ? scriptedInput(['sneak'], ['sneak']) : emptyInput());
        t = (k + 1) / 60;
        const p = F.p.pos, now = `${m}${F.grounded ? ' on the ground' : ''}`;
        if (now !== was || k % 120 === 0) { if (out.length < 60) out.push(`${f(t, 1)} ${now} (${f(p.x)}, ${f(p.y)}, ${f(p.z)})`); was = now; }
        if (F.takeFreed()) { end = `freed by the game at ${f(t, 1)} s`; break; }
        still = F.grounded && Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) < 0.005 ? still + 1 : 0; last = { ...p };
        if (!tries && still > 30) { end = `stands at ${f(t, 1)} s`; break; }
        if (tries && F.grounded && Math.hypot(p.x - x, p.z - z) > 3) { end = `out by himself at ${f(t, 1)} s`; break; }
      }
      console.log(`TRQ (${w}) ${tries ? 'pressing forward all round and jumping' : 'without input'}: ${end}\n${out.map((l) => `TRQ   ${l}`).join('\n')}`);
      await breathe();
    }
    return;
  }
  // ON FOOT (TR_FOOT=x,y,z;…): from ground 1.5 … 3 m round the place, walking, sprinting, rolling and with a jump at it, then no input
  if (ENV.TR_FOOT) {
    for (const w of ENV.TR_FOOT.split(';')) {
      const [x, y, z] = w.split(',').map(Number), q = { x, y, z }, starts = [...ring(q, 1.5, 3, 2.5), ...ring(q, 1.5, 4, 12, 13)].filter((o, i, l) => l.findIndex((r) => Math.hypot(o.x - r.x, o.y - r.y, o.z - r.z) < 0.2) === i), res: string[] = [];
      for (const how of ['walk', 'sprint', 'roll', 'jump'] as const) {
        let n = 0, held = 0, off = 0, where = '';
        for (const o of starts) for (const side of [-0.15, 0, 0.15]) {
          if (!F.stand(o)) continue;
          n++;
          const d = Math.hypot(x - o.x, z - o.z), px = -(z - o.z) / d, pz = (x - o.x) / d;
          let freed = false, near = Infinity, r: ReturnType<Faller['settle']> | null = null;
          for (let k = 0; k < 150 && !freed; k++) {
            const tx = x + px * side - F.p.pos.x, tz = z + pz * side - F.p.pos.z, dist = Math.hypot(tx, tz);
            near = Math.min(near, dist);
            if (dist < 0.2 || (near < 0.8 && dist > near + 0.3)) break;
            const press = how === 'roll' ? k === Math.max(1, Math.round((d - 1.6) * 12)) : how === 'jump' ? dist < 1.5 && k % 200 === 0 : false;
            F.step(scriptedInput(how === 'sprint' ? ['forward', 'sprint'] : ['forward'], press || (how === 'jump' && k === Math.max(1, Math.round((d - 1.4) * 10))) ? [how === 'roll' ? 'dodge' : 'jump'] : [], [], Math.atan2(tx, tz)));
            if (F.takeFreed()) freed = true;
          }
          if (!freed) r = F.settle(5);
          if (freed || r?.held) { held++; where ||= r ? `(${f(r.at.x)}, ${f(r.at.y)}, ${f(r.at.z)}) from (${f(o.x)}, ${f(o.y)}, ${f(o.z)})` : 'freed on the way'; } else if (r && !r.stood) off++;
        }
        res.push(`${how} ${held}/${n}${off ? ` (${off} neither)` : ''}${where ? ` e.g. ${where}` : ''}`);
        await breathe();
      }
      console.log(`TRF (${w}) [${ENV.TR_LABEL ?? ''}]: ${starts.length} starting places, ${starts.filter((o) => Math.abs(o.y - y) <= 1.5).length} level with it, ${starts.filter((o) => o.y - y > 1.5).length} higher; ${res.join('; ')}`);
    }
    return;
  }
  const only = ENV.TR_ONLY?.split(','), box = ENV.TR_BOX?.split(',').map(Number), t0 = Date.now();
  // the floors: every space of the palace's graph and the ways between them (the moat and the slot gorge are such ways), a metre wider
  const areas = [...g.spaces.map((s) => ({ id: s.id, b: s.box })), ...g.links.map((l) => ({ id: `${l.a}-${l.b}`, b: l.at }))].filter((a) => !only || only.includes(a.id));
  // (the graph's boxes end short of the walls, and the strips between are where a cut ends short of its piece: TR_BOX takes a whole
  //  rectangle instead, in strips of 8 m)
  if (box) { areas.length = 0; for (let x = box[0]; x < box[1]; x += 8) areas.push({ id: `x ${x}`, b: { min: { x: x + 1, y: 58, z: box[2] + 1 }, max: { x: Math.min(x + 8, box[1]) - 1, y: 91.5, z: box[3] - 1 } } } as B); }
  /** the court, stair or walk a point is in, else the nearest one and how far off it is */
  const where = (q: Vec3): string => {
    const d = (b: Level['bounds']) => Math.hypot(Math.max(b.min.x - q.x, 0, q.x - b.max.x), Math.max(b.min.z - q.z, 0, q.z - b.max.z));
    const all = [...g.spaces.map((s) => ({ id: s.id, d: d(s.box) + (q.y < s.box.min.y - 4 || q.y > s.box.max.y + 1 ? 50 : 0) })), ...g.links.map((l) => ({ id: `${l.a}-${l.b}`, d: d(l.at) + 0.01 + (q.y < l.at.min.y - 4 || q.y > l.at.max.y + 1 ? 50 : 0) }))].sort((m, n) => m.d - n.d);
    return all[0].d < 0.02 ? all.filter((o) => o.d < 0.02).slice(0, 2).map((o) => o.id).join('/') : `${f(all[0].d, 1)} m outside ${all[0].id}`;
  };
  const seen = new Set<string>(), hits: Hit[] = [], pockets: string[] = [], tally = new Map<string, number>();
  let points = 0, noGround = 0, neither = 0, beside: Vec3 | null = null;
  const CELL = 4, grid = new Map<string, Solid[]>();
  for (const s of L.solids) if (s.box.max.x > -64 && s.box.min.x < 116 && s.box.max.z > 748 && s.box.min.z < 964) for (let i = Math.floor((s.box.min.x - 1) / CELL); i <= Math.floor((s.box.max.x + 1) / CELL); i++) for (let k = Math.floor((s.box.min.z - 1) / CELL); k <= Math.floor((s.box.max.z + 1) / CELL); k++) { const q = `${i},${k}`; (grid.get(q) ?? grid.set(q, []).get(q)!).push(s); }
  // (TR_HELD takes only the floors from this loop: its cases run after it)
  const floors: Vec3[] | null = ENV.TR_HELD ? [] : null;
  for (const a of areas) {
    const x0 = Math.floor((a.b.min.x - 1) / G) * G, z0 = Math.floor((a.b.min.z - 1) / G) * G, lo = a.b.min.y - 6, hi = a.b.max.y + 0.5;
    const n0 = points, h0 = hits.length;
    for (let x = x0; x <= a.b.max.x + 1; x += G) {
      beside = null;
      for (let z = z0; z <= a.b.max.z + 1; z += G) {
        // the floors he could be over here: the ground and every top he can stand on under his footprint (no wall tops), highest first
        const near = grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
        const ys = [Math.max(...[[0, 0], [-R, -R], [-R, R], [R, -R], [R, R]].map(([dx, dz]) => F.ph.terrain.height(x + dx, z + dz)))];
        for (const s of near) if (s.box.max.x > x - R && s.box.min.x < x + R && s.box.max.z > z - R && s.box.min.z < z + R && !isUnstandableTop(s as B) && !BARRIER_TAGS.has(s.tag ?? '')) ys.push(s.box.max.y);
        let last = Infinity;
        for (const y of ys.sort((p, q) => q - p)) {
          if (y < lo || y > hi || last - y < 0.3) continue;
          const key = `${Math.round(x / G)},${Math.round(z / G)},${Math.round(y * 4)}`;
          if (seen.has(key)) { last = y; continue; }
          seen.add(key);
          let up = -1;
          for (const u of [DROP, 0.8, 0.4]) if (F.ph.isFree({ min: { x: x - R, y: y + u, z: z - R }, max: { x: x + R, y: y + u + H, z: z + R } })) { up = u; break; }
          if (up < 0) continue;
          last = y;
          if (floors) { floors.push({ x, y, z }); continue; }
          // he stands on ground beside it first: where he last came to stand, else a ring round it
          if (!beside || Math.hypot(beside.x - x, beside.z - z) > 3 || Math.abs(beside.y - y) > 3 || !F.stand(beside)) {
            beside = null;
            for (const r of [0, 0.75, 1.5, 2.5]) for (let k = 0; k < (r ? 8 : 1) && !beside; k++) {
              const bx = x + r * Math.sin((k * Math.PI) / 4), bz = z + r * Math.cos((k * Math.PI) / 4), gy = F.ph.groundHeight(bx, bz, y + 1).y;
              if (Number.isFinite(gy) && Math.abs(gy - y) < 3 && F.ph.isFree({ min: { x: bx - R, y: gy + 0.03, z: bz - R }, max: { x: bx + R, y: gy + H, z: bz + R } }) && F.stand({ x: bx, y: gy, z: bz })) beside = { ...F.p.pos };
            }
            if (!beside) noGround++;
          }
          points++;
          const stoodAt = beside ? { ...F.p.pos } : undefined;
          F.put({ x, y: y + up, z });
          const r = F.settle(Number(ENV.TR_SECS ?? 5));
          if (r.held) hits.push({ from: { x, y: y + up, z }, at: r.at, why: r.held, space: a.id, mode: r.mode, how: 'fall', stuck: r.stuck, by: stoodAt });
          else if (r.stood) {
            if (y - r.at.y > 0.5 && Math.hypot(r.at.x - x, r.at.z - z) < 1.5 && openHeadings(F.ph, { ...r.at }) === 0) pockets.push(`${a.id} (${f(r.at.x)}, ${f(r.at.y)}, ${f(r.at.z)})`);
            beside = { ...r.at };
          } else { neither++; tally.set(r.mode, (tally.get(r.mode) ?? 0) + 1); }
        }
      }
      if (Math.round((x - x0) / G) % 8 === 0) await breathe();
    }
    if (!floors) console.log(`TR seed ${seed} ${a.id}: ${points - n0} falls, ${hits.length - h0} held; ${f((Date.now() - t0) / 1000, 0)} s`);
  }
  // HELD WITH A DIRECTION HELD (TR_HELD=1; the Lead's word, see the header). `floors` is filled by the search's own enumeration above
  if (floors) {
    const WIN = 120, REACH = 1.5, UP = 3.5, STARTS = ['stand', 'jump', 'fall'] as const;
    type Start = (typeof STARTS)[number];
    /** a press of 4 steps at the beginning of its round; `c` = the step of the round, below 0: no press */
    const tap = (i: InputState, b: 'attack' | 'heavy', c: number): void => { if (c >= 0 && c < 4) { i.down[b] = true; i.held[b] = (c + 1) * FIXED_DT; if (c === 0) i.pressed[b] = true; } else if (c === 4) i.released[b] = true; };
    const PRESS: Record<string, (i: InputState, k: number, air: number) => void> = {
      none: () => {},
      light: (i, k) => tap(i, 'attack', k % 24),
      heavy: (i, k) => tap(i, 'heavy', k % 48),
      charge: (i, k) => { i.down.attack = true; i.held.attack = (k + 1) * FIXED_DT; if (k === 0) i.pressed.attack = true; },
      drop: (i, _k, air) => tap(i, 'attack', air >= 6 ? (air - 6) % 40 : -1), // (as TR_ATTACK)
    };
    const presses = (ENV.TR_ATTACKS ?? 'none,light,heavy,charge,drop').split(',');
    for (const p of presses) if (!PRESS[p]) throw new Error(`TR_ATTACKS: no variant "${p}"`);
    // the last 121 positions (a ring): where, off his feet (1), hanging or climbing (2)
    const X = new Float64Array(WIN + 1), Y = new Float64Array(WIN + 1), Z = new Float64Array(WIN + 1), S = new Uint8Array(WIN + 1);
    /** the last `len` steps of `n` positions, all within 0.75 m of the first: 3 HELD (off his feet all the time, or ground and air changing
     *  four times or more), 2 on a ledge or climbing for half the window or more, 1 HELD by the old rule only (off his feet at some step, but
     *  neither of the two: he landed at a wall's foot and runs on against it; counted, never a place), 0 none of them */
    const look = (n: number, len: number): number => {
      if (n <= len) return 0;
      const first = n - 1 - len, a = first % (WIN + 1);
      let off = 0, hang = 0, flips = 0;
      for (let j = first; j < n; j++) {
        const i = j % (WIN + 1);
        if (Math.hypot(X[i] - X[a], Y[i] - Y[a], Z[i] - Z[a]) > 0.75) return 0;
        if (S[i] & 1) off++;
        if (S[i] & 2) hang++;
        if (j > first && (S[i] & 1) !== (S[(j - 1) % (WIN + 1)] & 1)) flips++;
      }
      return !off ? 0 : hang * 2 >= len ? 2 : off === len + 1 || flips >= 4 ? 3 : 1;
    };
    const HOLD = 5 / FIXED_DT;
    /** one case: 5 s of input, and after a HELD one 3 s without; null: no footing */
    const play = (foot: Vec3, start: Start, yaw: number, press: string) => {
      if (!F.stand(foot)) return null;
      // (moved up from standing: the first step up there counts as the height he left from, so the drop attack is open to him)
      if (start === 'fall') F.put({ x: foot.x, y: foot.y + UP, z: foot.z });
      F.takeFreed();
      const c = { kind: 0, secs: 0, at: { ...F.p.pos } as Vec3, mode: '', back: false, out: false, stays: false };
      let n = 0, air = 0, was = 0, t = 0;
      const mark = (): void => {
        const q = F.p.pos, mode = String((F.p as B).body?.mode ?? ''), i = n % (WIN + 1);
        if (mode === 'swim') { n = 0; was = 0; return; } // (swimming does not count: the window begins anew)
        X[i] = q.x; Y[i] = q.y; Z[i] = q.z; S[i] = (F.grounded ? 0 : 1) | (/hang|climb/i.test(mode) ? 2 : 0);
        n++;
      };
      const judge = (len: number, at: Vec3, mode: string): void => {
        const r = look(n, len);
        t = r && r === was ? t + 6 * FIXED_DT : len * FIXED_DT; was = r;
        if (r > c.kind || (r && r === c.kind && t > c.secs)) { c.kind = r; c.secs = t; c.at = { ...at }; c.mode = mode; }
      };
      const now = (): string => `${String((F.p as B).body?.mode ?? '?')}/action ${(F.p as B).combat?.action?.kind ?? 'none'}`;
      mark();
      for (let k = 0; k < HOLD; k++) {
        const i = scriptedInput(start === 'jump' && k < 36 ? ['forward', 'jump'] : ['forward'], start === 'jump' && (k === 0 || k === 18) ? ['jump'] : [], [], yaw);
        PRESS[press](i, k, air);
        const before = { ...F.p.pos }, mode = now();
        F.step(i);
        if (F.takeFreed()) {
          // (the net returns him after 2.0 s in the air, a step or so before our window is full: the last look takes 0.1 s less)
          c.back = true;
          if (c.kind !== 3) judge(WIN - 6, before, mode);
          break;
        }
        air = F.grounded ? 0 : air + 1;
        mark();
        if (n > WIN && (n - 1) % 6 === 0) judge(WIN, F.p.pos, now());
      }
      if (c.kind === 3 && !c.back) {
        c.out = was !== 3; // (he came out of it with the keys still held)
        const r = F.settle(3); // (no key but the one that lets go of a ledge)
        c.stays = !r.stood && !/then stands/.test(r.held);
        c.back = r.held.startsWith('freed');
      }
      return c;
    };
    /** the nearest thing beside him that rises over his feet: a solid, or ground steeper than 45°; null: nothing within 1.5 m */
    const beside0 = (q: Vec3): { d: number; yaw: number } | null => {
      let best: { d: number; yaw: number } | null = null;
      const take = (dx: number, dz: number): void => { const d = Math.hypot(dx, dz); if (d > 0.01 && d <= REACH && (!best || d < best.d)) best = { d, yaw: Math.atan2(dx, dz) }; };
      for (const s of F.ph.querySolids({ min: { x: q.x - REACH, y: q.y + 0.1, z: q.z - REACH }, max: { x: q.x + REACH, y: q.y + H, z: q.z + REACH } })) take(Math.max(s.box.min.x - q.x, 0) + Math.min(s.box.max.x - q.x, 0), Math.max(s.box.min.z - q.z, 0) + Math.min(s.box.max.z - q.z, 0));
      for (const r of [0.75, REACH]) for (let k = 0; k < 8; k++) { const dx = r * Math.sin((k * Math.PI) / 4), dz = r * Math.cos((k * Math.PI) / 4); if (F.ph.terrain.height(q.x + dx, q.z + dz) > q.y + r) take(dx * 0.999, dz * 0.999); }
      return best;
    };
    const deg = (yaw: number): string => `${f((yaw * 180) / Math.PI, 0)}°`, P3 = (q: Vec3): string => `(${f(q.x)}, ${f(q.y)}, ${f(q.z)})`;
    // CONTROL 1: the known one, on the slot gorge's run-rock
    { const w = { x: 57.9, y: 86.5, z: 915.3 };
      let n = 0, cases = 0, oldOnly = 0, eg = '';
      for (let dx = -1; dx <= 1; dx += 0.5) for (let dz = -1; dz <= 1; dz += 0.5) {
        const q = { x: w.x + dx, y: F.ph.groundHeight(w.x + dx, w.z + dz, w.y + 1).y, z: w.z + dz };
        if (Math.abs(q.y - w.y) > 1) continue;
        for (const s of ['stand', 'jump'] as const) for (let h = 0; h < 16; h++) {
          const c = play(q, s, (h * Math.PI) / 8, 'none');
          if (!c) continue;
          cases++;
          if (c.kind === 1) oldOnly++;
          if (c.kind === 3) { n++; eg ||= `; e.g. at ${P3(c.at)} for ${f(c.secs, 1)} s, he stood at ${P3(q)}, start ${s}, heading ${deg((h * Math.PI) / 8)}`; }
        }
      }
      console.log(`TRF CONTROL run-rock: ${n} HELD of ${cases} cases (${oldOnly} more by the old rule only)${eg}${n ? '' : ' (NOT FOUND from these starts)'}`); }
    // CONTROL 2: the drill yard's open floor and its east wall (x 61.5): running straight at a plain wall is not HELD, however he
    // comes to it (the fall begins 1.5 m from the wall: from 3.5 m off he could come down short of its foot)
    { const kinds: number[] = [], ends: string[] = [];
      for (const s of STARTS) {
        const x = s === 'fall' ? 60 : 58, q = { x, y: F.ph.groundHeight(x, 798, 70).y, z: 798 }, c = play(q, s, Math.PI / 2, 'none');
        if (!c) throw new Error(`control wall: no footing in the drill yard (start ${s})`);
        kinds.push(c.kind);
        ends.push(`${s} from ${P3(q)}: kind ${c.kind}, he ends at ${P3(F.p.pos)}`);
      }
      console.log(`TRF CONTROL wall: ${kinds.filter((k) => k === 3).length} HELD of ${kinds.length} starts towards x 61.5 (${kinds.filter((k) => k === 1).length} more by the old rule only); ${ends.join('; ')}`);
      for (const k of kinds) expect(k).not.toBe(3); }
    interface Spot { at: Vec3; n: number; most: number; starts: Set<string>; heads: Set<string>; presses: Set<string>; modes: Set<string>; stays: number; out: number; back: number; eg: string }
    const held = new Map<string, Spot>(), ledges = new Map<string, Spot>();
    // (in eight passes over the whole floor: a run that TR_MINS cuts short is a wider grid, not half a palace)
    const near = floors.filter((q) => beside0(q)).map((q, i) => ({ q, i })).sort((a, b) => (a.i % 8) - (b.i % 8) || a.i - b.i).map((o) => o.q);
    let stood = 0, tried = 0, cases = 0, nHeld = 0, nLedge = 0, nOldOnly = 0, nBack = 0, noRoom = 0, backEg = '';
    for (const p of near) {
      if (ENV.TR_MINS && Date.now() - t0 > Number(ENV.TR_MINS) * 60_000) break;
      tried++;
      // (on a slope the search's floor is the highest corner under him: there he starts from the ground under his middle)
      const foot = F.stand(p) ? { ...F.p.pos } : F.stand({ x: p.x, y: F.ph.groundHeight(p.x, p.z, p.y).y, z: p.z }) ? { ...F.p.pos } : null, by = foot && beside0(foot);
      if (!foot) continue;
      stood++;
      const heads = Array.from({ length: 8 }, (_, k) => ({ yaw: (k * Math.PI) / 4, name: `${k * 45}°` }));
      // (straight at a wall is mostly one of the eight already: the same case is not run twice)
      if (by && !heads.some((h) => Math.cos(h.yaw - by.yaw) > 0.9999)) heads.push({ yaw: by.yaw, name: 'at the nearest solid' });
      const room = F.ph.isFree({ min: { x: foot.x - R, y: foot.y + 0.4, z: foot.z - R }, max: { x: foot.x + R, y: foot.y + UP + H, z: foot.z + R } });
      if (!room) noRoom++;
      for (const s of STARTS) for (const h of heads) for (const press of presses) {
        if (s === 'fall' && !room) continue;
        const c = play(foot, s, h.yaw, press);
        if (!c) continue;
        cases++;
        const eg = `he stood at ${P3(foot)}, start ${s}, heading ${h.name} (${deg(h.yaw)}), presses ${press}`;
        if (c.back && c.kind !== 3) { nBack++; backEg ||= eg; }
        if (c.kind === 1) nOldOnly++;
        if (c.kind < 2) continue;
        if (c.kind === 3) nHeld++; else nLedge++;
        // (first by 0.1 m: tens of thousands of cases are too many to compare each with each)
        const m = c.kind === 3 ? held : ledges, key = `${f(c.at.x, 1)},${f(c.at.y, 1)},${f(c.at.z, 1)}`;
        const o = m.get(key) ?? { at: c.at, n: 0, most: 0, starts: new Set<string>(), heads: new Set<string>(), presses: new Set<string>(), modes: new Set<string>(), stays: 0, out: 0, back: 0, eg };
        o.n++; o.starts.add(s); o.heads.add(h.name); o.presses.add(press); o.modes.add(c.mode);
        if (c.secs > o.most) { o.most = c.secs; o.eg = eg; o.at = c.at; }
        if (c.stays) o.stays++;
        if (c.out) o.out++;
        if (c.back) o.back++;
        m.set(key, o);
      }
      await breathe();
    }
    /** spots side by side are one place (as the falls' hits below); most cases first */
    const merge = (spots: Spot[]): Spot[][] => {
      const left = new Set(spots), out: Spot[][] = [];
      for (const h of spots) {
        if (!left.has(h)) continue;
        const m = [h]; left.delete(h);
        for (let i = 0; i < m.length; i++) for (const q of [...left]) if (Math.hypot(q.at.x - m[i].at.x, q.at.y - m[i].at.y, q.at.z - m[i].at.z) < 0.8) { m.push(q); left.delete(q); }
        out.push(m);
      }
      return out.sort((p, q) => sum(q, 'n') - sum(p, 'n'));
    };
    const sum = (m: Spot[], k: 'n' | 'stays' | 'out' | 'back'): number => m.reduce((v, o) => v + o[k], 0), all = (m: Spot[], k: 'starts' | 'heads' | 'presses' | 'modes'): string => [...new Set(m.flatMap((o) => [...o[k]]))].join(', ');
    const places = merge([...held.values()]), onLedge = merge([...ledges.values()]);
    console.log(`TRF seed ${seed}, step ${G} m: ${stood} starting points (${floors.length} floors, ${near.length} with something beside them, ${tried} of those tried${tried < near.length ? ', CUT SHORT by TR_MINS' : ''}; ${noRoom} without room for the fall), ${cases} cases, ${nHeld} HELD (old-rule HELD: ${nHeld + nOldOnly}), at ${places.length} places, ${places.filter((m) => sum(m, 'stays') > 0).length} of them not freed by letting go`);
    console.log(`TRF not counted as HELD: ${nOldOnly} old-rule only (neither 2 s hang nor >=4 ground/air flips), ${nLedge} on a ledge or climbing (${onLedge.length} places), ${nBack} returned by the game without a HELD window${backEg ? ` (e.g. ${backEg})` : ''}; ${f((Date.now() - t0) / 60_000, 0)} min`);
    const line = (name: string, m: Spot[], letGo: boolean): void => {
      const c = m.reduce((a, b) => (b.most > a.most ? b : a)), n = sum(m, 'n'), stays = sum(m, 'stays'), back = sum(m, 'back');
      console.log(`TRF ${name} [${where(c.at)}] ${P3(c.at)}: ${n} cases, up to ${f(c.most, 1)} s; starts ${all(m, 'starts')}; headings ${all(m, 'heads')}; presses ${all(m, 'presses')}; ${all(m, 'modes')}${letGo ? `; let go: ${stays ? `NOT FREED in ${stays}` : 'never left held'}, out with the keys still held in ${sum(m, 'out')}` : ''}; returned by the game in ${back}; e.g. ${c.eg} | ${between(F.ph, L, c.at)}`);
    };
    for (const [i, m] of places.slice(0, 80).entries()) line(`place ${i + 1}`, m, true);
    for (const [i, m] of onLedge.slice(0, 20).entries()) line(`LEDGE ${i + 1}`, m, false);
    expect(cases).toBeGreaterThan(0);
    return;
  }
  // hits side by side are one place
  const left = new Set(hits), places: Hit[][] = [];
  for (const h of hits) {
    if (!left.has(h)) continue;
    const m = [h]; left.delete(h);
    for (let i = 0; i < m.length; i++) for (const q of [...left]) if (Math.hypot(q.at.x - m[i].at.x, q.at.y - m[i].at.y, q.at.z - m[i].at.z) < 0.8) { m.push(q); left.delete(q); }
    places.push(m);
  }
  console.log(`TR seed ${seed}: ${points} falls on a ${G} m grid; ${hits.length} held him, at ${places.length} places; ${noGround} without ground beside; ${neither} neither stood nor held in 4 s (${[...tally].map(([k, n]) => `${k} ${n}`).join(', ')}); pockets he stands in and cannot walk out of: ${new Set(pockets).size}; ${f((Date.now() - t0) / 1000, 0)} s`);
  for (const [n, m] of places.entries()) {
    const c = m[Math.floor(m.length / 2)], xs = m.map((q) => q.at.x), zs = m.map((q) => q.at.z), ysA = m.map((q) => q.at.y);
    console.log(`TRP ${n + 1} [${where(c.at)}] ${m.length} falls, x ${f(Math.min(...xs))}…${f(Math.max(...xs))} y ${f(Math.min(...ysA))}…${f(Math.max(...ysA))} z ${f(Math.min(...zs))}…${f(Math.max(...zs))} | ${[...m.reduce((t, q) => t.set(q.why, (t.get(q.why) ?? 0) + 1), new Map<string, number>())].map(([k, n]) => `${k}: ${n}`).join(', ')}; modes ${[...new Set(m.map((q) => q.mode))].join('/')} | at (${f(c.at.x)}, ${f(c.at.y)}, ${f(c.at.z)}), fell from (${f(c.from.x)}, ${f(c.from.y)}, ${f(c.from.z)}): ${between(F.ph, L, c.at)}`);
    console.log(`TRC ${n + 1} ${f(c.at.x, 3)},${f(c.at.y, 3)},${f(c.at.z, 3)}`);
  }
  // FREED OR NOT, and how long after he stopped
  { const fr = hits.filter((h) => h.why.startsWith('freed')).map((h) => h.stuck).sort((a, b) => a - b), no = hits.filter((h) => !h.why.startsWith('freed'));
    console.log(`TRT freed ${fr.length}: from the moment he stops ${f(fr[0] ?? NaN)}…${f(fr[fr.length - 1] ?? NaN)} s, median ${f(fr[Math.floor(fr.length / 2)] ?? NaN)}, over 2.1 s in ${fr.filter((t) => t > 2.1).length}, over 3 s in ${fr.filter((t) => t > 3).length} | NOT freed ${no.length}`);
    const v3 = (q: Vec3) => `${f(q.x, 3)},${f(q.y, 3)},${f(q.z, 3)}`;
    for (const h of hits.filter((q) => q.why.startsWith('freed') && q.stuck > 2.1).sort((a, b) => b.stuck - a.stuck)) console.log(`TRL ${f(h.stuck)} s after he stopped (${h.why}); replay ${h.by ? v3(h.by) : 'no stand'}>${v3(h.from)}; held at (${f(h.at.x, 3)}, ${f(h.at.y, 3)}, ${f(h.at.z, 3)})`);
    for (const h of no) console.log(`TRX [${where(h.at)}] fell from (${f(h.from.x)}, ${f(h.from.y)}, ${f(h.from.z)}), at (${f(h.at.x, 3)}, ${f(h.at.y, 3)}, ${f(h.at.z, 3)}): ${h.why}; still for ${f(h.stuck, 1)} s`); }
  for (const q of [...new Set(pockets)].slice(0, 200)) { const [x, y, z] = q.match(/-?\d+\.\d+/g)!.map(Number); console.log(`TRK ${q.replace(/^[^(]*/, '')} [${where({ x, y, z })}]`); }
  expect(points).toBeGreaterThan(0);
});
