// THE AIR SPIN AND THE AIR SWIPE GIVE NO HEIGHT (user: "Remove the height gain from the spin and the air swipe (back to 3.83 m),
// keep the float"): their low gravity holds only while he is not rising. The real player with the real combat module: his best
// feet height is the plain double jump's; the fall under either is main's, step for step; grounded attacks are main's.
// AIRFLOAT=print lists the traces' hashes (how GOLD was taken, on main d97e5409).
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { createPlayer, type Player } from './index';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const PRINT = env.AIRFLOAT === 'print';
type World = { sim: Sim; p: Player };
function world(ground: (x: number, z: number) => number, abilities: string[] = []): World {
  const L: Level = makeTestLevel();
  L.solids.length = 0;
  L.spawns.enemies = [];
  const loose = L as unknown as Record<string, unknown>;
  for (const k of ['zones', 'rivers', 'forts', 'decor', 'checkpoints']) if (Array.isArray(loose[k])) loose[k] = [];
  L.terrain = terrainFromFn(-40, -40, 0.5, 161, 161, ground);
  const kit = createCombatKit();
  for (const a of abilities) (kit.combat as unknown as { ab: { grant(id: string): void } }).ab.grant(a);
  const sim = new Sim(L), p = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, yaw: 0, combat: kit.combat });
  sim.add(p);
  return { sim, p };
}
const FLAT = () => 0;

/** A key held from tick a to tick b, counted from take-off (negative: before it). */
type Hold = [Action, number, number];
interface Script { holds: Hold[]; jumps: number[]; dash: number | null; forward: boolean; run: number }
let seed = 1;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
/** `wants`: the attack and ability keys the sequence may use. */
function randomScript(wants: Action[], forward: boolean): Script {
  const holds: Hold[] = [];
  if (wants.includes('attack')) {
    if (rnd() < 0.7) { const b = ri(-2, 14); holds.push(['attack', b - ri(9, 45), b]); }
    for (let t = ri(2, 40), n = ri(0, 4); n > 0; n--) { const h = rnd() < 0.7 ? ri(9, 32) : ri(1, 5); holds.push(['attack', t, t + h]); t += h + ri(1, 25); }
  }
  for (const a of wants) if (a !== 'attack' && rnd() < 0.4) { const t = a === 'ability1' ? ri(-60, 10) : ri(-10, 70); holds.push([a, t, t + ri(1, 20)]); }
  return { holds, jumps: [ri(8, 60), ri(40, 100)], dash: rnd() < 0.4 ? ri(4, 90) : null, forward, run: forward ? [0, 0.6, 1.5, 3][ri(0, 3)] : 0 };
}
const nudge = (s: Script): Script => ({ ...s, holds: s.holds.map(([a, x, y]) => { const q = x + ri(-3, 3); return [a, q, Math.max(q + 1, y + ri(-3, 3))]; }), jumps: s.jumps.map((j) => Math.max(2, j + ri(-3, 3))), dash: s.dash === null ? null : Math.max(1, s.dash + ri(-3, 3)) });
/** Plays it; `at`: where he starts. The highest his feet got, and whether he came to stand above `top`. */
function play(w: World, s: Script, at: { x: number; z: number }, top = Infinity, ticks = 170): { peak: number; on: boolean } {
  const { sim, p } = w;
  p.respawn({ x: at.x, y: 0, z: at.z }, sim.context(inp({}), FIXED_DT));
  (p.body as unknown as { yaw: number }).yaw = 0;
  const pre = Math.max(0, ...s.holds.map((h) => -h[1])) + 2;
  const held = new Map<Action, number>();
  let jt = -1, peak = 0, stand = 0;
  for (let k = 0; k < pre + 90 + ticks; k++) {
    const down: Action[] = [], pressed: Action[] = [], released: Action[] = [];
    if (s.forward && k >= pre) down.push('forward', 'sprint');
    if (jt < 0 && k >= pre && (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) >= s.run - 0.05 || k > pre + 60)) { jt = k; pressed.push('jump'); }
    const t = jt >= 0 ? k - jt : Math.min(k - pre - 1, -1);
    for (const a of new Set(s.holds.map((h) => h[0]))) {
      const n = held.get(a) ?? 0;
      if (s.holds.some((h) => h[0] === a && t >= h[1] && t < h[2])) { if (!n) pressed.push(a); down.push(a); held.set(a, n + 1); } else if (n) { released.push(a); held.set(a, 0); }
    }
    if (jt >= 0 && t > 0) { if (s.jumps.includes(t)) pressed.push('jump'); if (t === s.dash) pressed.push('dodge'); }
    if (pressed.includes('jump') || (!p.motor.grounded && p.vel.y > 0)) down.push('jump');
    sim.step(inp({ down, pressed, released, held: Object.fromEntries([...held].map(([a, n]) => [a, n * FIXED_DT])) }), FIXED_DT);
    if (jt < 0) continue;
    peak = Math.max(peak, p.pos.y);
    stand = p.motor.grounded && p.pos.y > top - 0.1 ? stand + 1 : 0;
    if (stand >= 3) return { peak, on: true };
    if (t > 40 && p.motor.grounded && p.pos.y < 0.1) break;
    if (t > ticks) break;
  }
  return { peak, on: false };
}
const show = (s: Script) => `${s.holds.map((h) => `${h[0]} ${h[1]}..${h[2]}`).join(', ') || 'no attack'}; jumps ${s.jumps}; dash ${s.dash}`;
/** The best of n tries: random ones, then small changes to the best so far. */
function search(w: World, wants: Action[], n: number, extra: Script[] = []): { peak: number; best: Script } {
  const top: { v: number; s: Script }[] = [];
  for (let i = 0; i < n; i++) {
    const s = i < extra.length ? extra[i] : i > n * 0.5 ? nudge(top[ri(0, top.length - 1)].s) : randomScript(wants, false);
    top.push({ v: play(w, s, { x: 0, z: 0 }).peak, s });
    top.sort((a, b) => b.v - a.v);
    top.length = Math.min(12, top.length);
  }
  return { peak: top[0].v, best: top[0].s };
}
const ATTACKS: Action[] = ['attack', 'heavy' as Action, 'throw'];
const ABILITIES: Action[] = ['ability1' as Action, 'ability2' as Action, 'ability3' as Action];
/** The keys that reached 5.99 and 6.36 m before this: one spin, and two, with the double jump. */
const ONE: Script = { holds: [['attack', -30, 1]], jumps: [36, 999], dash: null, forward: false, run: 0 };
const TWO: Script = { holds: [['attack', -35, 1], ['attack', 37, 51]], jumps: [36, 999], dash: null, forward: false, run: 0 };
const TWO_B: Script = { holds: [['attack', -23, 1], ['attack', 7, 9], ['attack', 29, 48], ['attack', 52, 79], ['attack', 89, 121]], jumps: [33, 999], dash: 60, forward: false, run: 0 };

const fnv = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
const state = (p: Player) => [p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z].map((v) => v.toFixed(6)).join(',') + p.motor.mode + (p.view().anim as string);
/** In the air 45 m up, falling from rest: attack is held from tick `at` for `hold` ticks. His whole fall, step by step, and
 *  how many of the attack's own steps took on less than 0.7 of whole gravity. */
function fall(hold: number, at: number): { slow: number; spun: boolean; trace: string } {
  const w = world(FLAT);
  for (let k = 0; k < 5; k++) w.sim.step(inp({}), FIXED_DT);
  const m = w.p.body as unknown as { pos: { x: number; y: number; z: number }; vel: { x: number; y: number; z: number }; grounded: boolean; setMode(mode: string): void };
  Object.assign(m.pos, { x: 0, y: 45, z: 0 });
  Object.assign(m.vel, { x: 0, y: 0, z: 0 });
  m.grounded = false;
  m.setMode('air');
  const out: string[] = [];
  let slow = 0, spun = false, whole = 0;
  for (let k = 0; k < 400; k++) {
    const on = k >= at && k < at + hold, v0 = w.p.vel.y;
    w.sim.step(inp({ down: on ? ['attack'] : [], pressed: k === at ? ['attack'] : [], released: k === at + hold ? ['attack'] : [], held: { attack: on ? (k - at + 1) * FIXED_DT : 0 } }), FIXED_DT);
    if (w.p.motor.grounded) break;
    const dv = v0 - w.p.vel.y;
    if (k === 2) whole = dv;
    if (k > at && dv > 1e-6 && dv < 0.7 * whole) slow++;
    if ((w.p.view().anim as string) === 'chargeSpin') spun = true;
    out.push(state(w.p));
  }
  return { slow, spun, trace: out.join(';') };
}
const FALLS: [string, number, number, boolean][] = [['an air swipe', 2, 4, false], ['a later air swipe', 2, 14, false], ['a spin, half charged', 20, 3, true], ['a spin, longer charge', 26, 3, true]];
type Keys = { down?: Action[]; tap?: [Action, number][]; hold?: Hold[]; slope?: number };
const GROUND: [string, Keys][] = [
  ['one swipe', { tap: [['attack', 10]] }],
  ['the combo', { tap: [['attack', 10], ['attack', 25], ['attack', 45], ['attack', 65]] }],
  ['the combo at a run', { down: ['forward'], tap: [['attack', 30], ['attack', 45], ['attack', 65]] }],
  ['the sprint attack', { down: ['forward', 'sprint'], tap: [['attack', 40]] }],
  ['the slide attack', { down: ['forward', 'sprint'], hold: [['sneak', 40, 70]], tap: [['attack', 46]] }],
  ['the heavy', { tap: [['heavy' as Action, 10]] }],
  ['the heavy at a run', { down: ['forward'], tap: [['heavy' as Action, 30]] }],
  ['a half-charged spin', { hold: [['attack', 10, 34]] }],
  ['a full spin', { hold: [['attack', 10, 80]] }],
  ['a full spin uphill', { down: ['forward'], hold: [['attack', 10, 80]], slope: 0.6 }],
  ['a spin downhill', { down: ['forward'], hold: [['attack', 10, 45]], slope: -0.6 }],
  ['the combo uphill', { down: ['forward'], tap: [['attack', 30], ['attack', 45], ['attack', 65]], slope: 0.6 }],
];
function grounded(g: Keys): string {
  const w = world((_x, z) => (g.slope ? z * g.slope : 0));
  const out: string[] = [], held = new Map<Action, number>();
  for (let k = 0; k < 170; k++) {
    const down: Action[] = k >= 5 ? [...(g.down ?? [])] : [], pressed: Action[] = [], released: Action[] = [];
    for (const [a, t] of g.tap ?? []) if (k === t) { pressed.push(a); down.push(a); } else if (k === t + 1) released.push(a);
    for (const [a, x, y] of g.hold ?? []) if (k >= x && k < y) { if (k === x) pressed.push(a); down.push(a); held.set(a, (held.get(a) ?? 0) + FIXED_DT); } else if (k === y) { released.push(a); held.delete(a); }
    w.sim.step(inp({ down, pressed, released, held: Object.fromEntries(held) }), FIXED_DT);
    out.push(state(w.p));
  }
  return out.join(';');
}
const GOLD: Record<string, string> = {
  'an air swipe': 'fdb67fc1',
  'a later air swipe': '9ae60572',
  'a spin, half charged': 'a40d1470',
  'a spin, longer charge': '855e8cc7',
  'one swipe': '760ebe4e',
  'the combo': '4d265b16',
  'the combo at a run': 'f1c505b6',
  'the sprint attack': 'c6b342ba',
  'the slide attack': '18eea484',
  'the heavy': '89802ba1',
  'the heavy at a run': 'c4dd82cc',
  'a half-charged spin': '7ae448e5',
  'a full spin': 'b738e634',
  'a full spin uphill': '32e51084',
  'a spin downhill': 'e7a90907',
  'the combo uphill': '59629858',
};

describe('the air spin and the air swipe: no height, the float kept', () => {
  it('HEIGHT: his best is the plain double jump\'s, with every attack key, a dash, and all three abilities', () => {
    seed = 1201;
    const plain = search(world(FLAT), [], 800).peak;
    const attack = search(world(FLAT), ATTACKS, 4000, [ONE, TWO, TWO_B]);
    const all = search(world(FLAT, ['berserk', 'fire', 'phase']), [...ATTACKS, ...ABILITIES], 4000, [ONE, TWO, TWO_B]);
    console.log(`AIRFLOAT feet: no attack ${plain.toFixed(3)} | every attack key ${attack.peak.toFixed(3)} {${show(attack.best)}} | all three abilities too ${all.peak.toFixed(3)} {${show(all.best)}}`);
    if (PRINT) return;
    expect(plain).toBeCloseTo(3.83, 1);
    expect(attack.peak).toBeLessThanOrEqual(plain + 0.02);
    expect(all.peak).toBeLessThanOrEqual(plain + 0.02);
  }, 600_000);
  it('HEIGHT: one spin and two spins, each with the double jump at every tick, top out at the double jump', () => {
    const w = world(FLAT);
    const best = (s: Script) => { let b = 0; for (let d = 8; d <= 70; d++) b = Math.max(b, play(w, { ...s, jumps: [d, 999] }, { x: 0, z: 0 }).peak); return b; };
    const none = best({ holds: [], jumps: [], dash: null, forward: false, run: 0 }), one = best(ONE), two = best(TWO);
    console.log(`AIRFLOAT double jump ${none.toFixed(3)}, one spin with it ${one.toFixed(3)}, two spins with it ${two.toFixed(3)}`);
    if (PRINT) return;
    expect(one).toBeLessThanOrEqual(none + 0.02);
    expect(two).toBeLessThanOrEqual(none + 0.02);
  }, 120_000);
  it('HEIGHT: earth banks: attacks get him on top of none of 5.5 and 6.2 m, and of 4.5 m no more often than the same keys without them', () => {
    // (4.5 m: near-sheer earth gives a foothold about 1.1 m up, and a double jump from there tops it with no attack at all)
    const got: string[] = [], tops: { h: number; on: number; bare: number }[] = [];
    for (const h of [4.5, 5.5, 6.2]) {
      seed = 90210;
      const w = world((x, z) => (Math.abs(x) <= 4 && z >= 12 && z <= 20 ? h : 0));
      let on = 0, bare = 0;
      for (let i = 0; i < 900; i++) {
        const s = randomScript(ATTACKS, true), at = { x: 0, z: 12 - 0.8 - s.run };
        if (play(w, s, at, h).on) on++;
        if (play(w, { ...s, holds: [] }, at, h).on) bare++;
      }
      got.push(`${h} m ${on}/900, without attacks ${bare}/900`);
      tops.push({ h, on, bare });
    }
    console.log(`AIRFLOAT banks: ${got.join('; ')}`);
    if (PRINT) return;
    for (const t of tops) {
      if (t.h > 5) expect(t.on, `${t.h} m`).toBe(0);
      else expect(t.on, `${t.h} m`).toBeLessThanOrEqual(t.bare);
    }
  }, 600_000);
  it('THE FLOAT: begun while falling, either slows his fall exactly as on main', () => {
    for (const [name, hold, at, spin] of FALLS) {
      const { slow, spun, trace } = fall(hold, at), h = fnv(trace);
      if (PRINT) { console.log(`AIRFLOAT GOLD '${name}': '${h}', // slowed steps ${slow}, spun ${spun}, ${trace.split(';').length} steps`); continue; }
      expect(spun, name).toBe(spin);
      expect(slow, `${name}: it does float`).toBeGreaterThan(3);
      expect(h, name).toBe(GOLD[name]);
    }
  });
  it('ON THE GROUND: every attack is main\'s, step for step', () => {
    for (const [name, g] of GROUND) {
      const h = fnv(grounded(g));
      if (PRINT) console.log(`AIRFLOAT GOLD '${name}': '${h}',`);
      else expect(h, name).toBe(GOLD[name]);
    }
  });
});
