// WHO REACHES HIM WITH A SWORD. The Captain, after the user's "about 2/3rds the height": an ordinary jump from flat ground does
// not; a skilled one may, as a reward. The real player tries from below: random runs, jumps, dashes, looks and every attack key,
// by each way up. He himself is the real one, held still over the ground (in a fight he backs off). SEARCH=1 looks for the
// highest place a stroke still meets him (each try hangs him a little above the best so far).
import { expect, it, vi } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, Rng } from '../../core/math';
import { FLIGHT } from './flight';
import { SORCERER } from './spells';
import { arena, at, flat, solid, spawn } from './testkit';

vi.setConfig({ testTimeout: 1_800_000 });
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SWORD = new Set(['swipe', 'spin', 'heavy', 'launcher', 'sprintSlash', 'legSweep', 'drop', 'finisher', 'assassination']);
type Hold = [Action, number, number];
interface Try { holds: Hold[]; jumps: number[]; dash: number; ahead: number; run: boolean; pitch: number; mate: number | null; up: number; mateY?: number; wall?: boolean }

function random(r: Rng, phase = true): Try {
  const n = (a: number, b: number) => a + Math.floor(r.next() * (b - a + 1));
  const holds: Hold[] = [];
  for (let t = n(-40, 30), k = n(1, 4); k > 0; k--) {
    const h = r.next() < 0.6 ? n(1, 5) : n(9, 40);
    holds.push([r.next() < 0.25 ? 'heavy' : 'attack', t, t + h]);
    t += h + n(1, 25);
  }
  for (const a of ['ability1', 'ability2', 'ability3'] as const) if (r.next() < 0.35 && (phase || a !== 'ability3')) { const t = n(a === 'ability1' ? -60 : -5, 60); holds.push([a, t, t + n(1, 20)]); }
  return { holds, jumps: [n(8, 60), n(30, 100)], dash: r.next() < 0.35 ? n(4, 90) : -1, ahead: r.next() * 3, run: r.next() < 0.5, pitch: -0.25 + r.next(), mate: r.next() < 0.5 ? r.next() * 2 : null, up: r.next() };
}
function near(r: Rng, s: Try): Try {
  const j = () => Math.floor(r.next() * 7) - 3;
  return { ...s, holds: s.holds.map(([a, x, y]) => { const q = x + j(); return [a, q, Math.max(q + 1, y + j())]; }), jumps: s.jumps.map((t) => Math.max(2, t + j())), dash: s.dash < 0 ? -1 : Math.max(1, s.dash + j()), ahead: Math.max(0, s.ahead + (r.next() - 0.5) * 0.6), up: r.next() };
}
/** How the player goes up. jump: one ordinary jump · double: and the second · bounce: off a man on the ground · launched: off a man
 *  he has thrown into the air · wall: kicking off a wall · abilities: everything he has, Berserk, Fire and Phase */
const WAYS = ['jump', 'double', 'bounce', 'launched', 'wall', 'abilities'] as const;
type Way = (typeof WAYS)[number];
function randomFor(way: Way, r: Rng): Try {
  const s = random(r);
  if (way === 'abilities') return s;
  s.holds = s.holds.filter(([a]) => !a.startsWith('ability'));
  s.mate = way === 'bounce' || way === 'launched' ? r.next() * 2 : null;
  if (way === 'jump') return { ...s, jumps: [], dash: -1 };
  if (way === 'launched') s.mateY = r.next() * 2.1; // (LAUNCH.vy: his apex)
  if (way === 'wall') return { ...s, run: true, wall: true, jumps: [...s.jumps, 20 + Math.floor(r.next() * 90)] };
  return s;
}
/** The same try, but he is 2 to 6 m away: far enough for the ground to rise between them, near enough for SORCERER.near. */
const fromBelow = (s: Try): Try => ({ ...s, ahead: s.run ? (s.ahead * 2) / 3 : 2 + (s.ahead * 4) / 3 });
/** Play it against him, `height` over the ground or the player's footing, as he keeps it: which stroke met him, if any, and how.
 *  `rise`: m the ground under him is higher than the player's; he then hangs where his own rule puts him (SORCERER.near). */
let how = '';
let track: string[] = [];
let peak = 0;
function play(s: Try, height: number, prop: number, alone = false, rise = 0): string | null {
  track = [];
  peak = 0;
  const from = 0;
  const wallZ = (s.run ? 2 + s.ahead : 0) + s.ahead + 1.2; // (he keeps a metre from a wall)
  const wall = s.wall ? [solid(box3(-5, 0, wallZ, 5, 12, wallZ + 0.6))] : [];
  const ground = prop > 0 ? [solid(box3(-1.5, 0, from - 1.5, 1.5, prop, from + 1.5))] : [];
  // (heights lie on a 1 m grid: the high ground begins at the last whole metre before him)
  const edge = Math.floor((s.run ? 2 + s.ahead : 0) + s.ahead);
  const terrain = rise > 0 ? { height: (_: number, z: number) => (z >= edge ? rise : 0) } : {};
  const w = arena([spawn(301, at(0, 0, 6)), ...(s.mate === null ? [] : [spawn(302, at(0, 0, 3 + s.mate), Math.PI, {}, 'blade')])], at(0, prop, from), { level: flat({ solids: [...ground, ...wall], ...terrain }), maxHp: 500 });
  const combat = w.kit.combat as unknown as { ab: { grant(id: string): void } };
  for (const id of ['berserk', 'fire', 'phase']) combat.ab.grant(id);
  w.step(); // (he sets himself up on his own first step: were that left to the first hit on him, it would put him back on the ground)
  let met: string | null = null;
  const run = s.run ? 2 + s.ahead : 0;
  for (const e of w.enemies as unknown as { id: number; pos: { x: number; y: number; z: number }; update(): void; health: { hp: number; max: number }; receiveHit(h: { kind: string }, c: unknown): unknown }[]) {
    // (only his height is his own: he is held in place over the ground, and rises with the player's footing at his own speed)
    const self = e as unknown as { level(c: unknown): void; aware: string; lift: number };
    e.update = e.id === 301 ? ((c: unknown) => { self.aware = 'alert'; self.lift = height; self.level(c); }) as never : () => {};
    const take = e.receiveHit.bind(e);
    e.receiveHit = (h, c) => {
      if (e.id === 301 && SWORD.has(h.kind)) { met = h.kind; how = `his feet ${e.pos.y.toFixed(2)}, the player's ${w.player.pos.y.toFixed(2)}, ${w.player.view().anim}`; }
      const out = take(h, c);
      e.health.hp = e.health.max;
      return out;
    };
    const z = from + run + (e.id === 301 ? s.ahead : (s.mate ?? 0));
    Object.assign(e.pos, { x: 0, y: w.sim.physics.terrainHeight(0, z) + (e.id === 301 ? height : (s.mateY ?? 0)), z });
  }
  if (alone) for (const e of w.enemies) { w.sim.actors.splice(w.sim.actors.indexOf(e), 1); }
  w.rig.pitch = s.pitch;
  const pre = 65;
  const down = new Map<Action, number>();
  for (let k = -pre; k < 170 && !met; k++) {
    const held: Action[] = [];
    const pressed: Action[] = [];
    const released: Action[] = [];
    for (const a of new Set(s.holds.map((h) => h[0]))) {
      const n = down.get(a) ?? 0;
      if (s.holds.some((h) => h[0] === a && k >= h[1] && k < h[2])) {
        if (!n) pressed.push(a);
        held.push(a);
        down.set(a, n + 1);
      } else if (n) {
        released.push(a);
        down.set(a, 0);
      }
    }
    if (k === 0 || s.jumps.includes(k)) pressed.push('jump');
    if (k === s.dash) pressed.push('dodge');
    if (k >= 0) held.push('jump');
    if (s.run && k >= -8) held.push('forward', 'sprint');
    const i = scriptedInput(held as never, pressed as never, released as never, 0);
    i.held = Object.fromEntries([...down].map(([a, n]) => [a, n * FIXED_DT])) as never;
    w.step(i);
    peak = Math.max(peak, w.player.pos.y - prop);
    if (k >= -2) track.push(`${k}${pressed.length ? `[${pressed.join('+')}]` : ''}${released.length ? `(-${released.join('-')})` : ''}:${w.player.pos.y.toFixed(2)}`);
    if (k > 40 && w.player.view().grounded) break;
  }
  return met;
}

const PROPS = [0, 0.3, 0.6, FLIGHT.low, 2];
it.runIf(env.SEARCH === '1')('the highest he can hang and still be met by a sword, by how the player goes up', () => {
  for (const way of WAYS) {
    const r = new Rng(4242);
    let best = 0;
    let kind = '';
    const top: Try[] = [];
    let hits = 0;
    for (let n = 0; n < 4000; n++) {
      const s = top.length && r.next() < 0.6 ? near(r, top[Math.floor(r.next() * top.length)]) : randomFor(way, r);
      const h = best === 0 ? 2.5 : best - 0.05 + s.up * 0.5;
      const k = play(s, h, 0);
      if (!k) continue;
      hits++;
      if (h <= best) continue;
      best = h;
      kind = `${k}; ${how}; ${s.holds.map(([a, x, y]) => `${a} ${x}..${y}`).join(', ')}; jumps 0${s.jumps.map((j) => `, ${j}`).join('')}`;
      top.unshift(s);
      top.length = Math.min(top.length, 12);
      if (peak > 7.5) console.log(`[sorcerer] FAR UP by ${way}: his highest feet ${peak.toFixed(2)} m; TICKS ${track.join(' ')}`);
    }
    console.log(`[sorcerer] going up by ${way}: a sword meets him up to ${best.toFixed(2)} m (${hits} hits in 4000 tries) ${kind}`);
  }
});

it(`an ordinary jump does not bring a sword to him at ${SORCERER.height} m, from the ground or from a rock; what does`, () => {
  const N = env.MEASURE === '1' ? 4000 : 600;
  const met = (way: Way) => {
    const r = new Rng(99);
    let c = 0;
    for (let n = 0; n < N; n++) if (play(randomFor(way, r), SORCERER.height, way === 'jump' ? PROPS[n % PROPS.length] : 0)) c++;
    return c;
  };
  const all = WAYS.map((w) => [w, met(w)] as const);
  console.log(`[sorcerer] at ${SORCERER.height} m, held still, ${N} random tries each, a sword met him: ${all.map(([w, c]) => `${w} ${c}`).join(', ')}`);
  expect(all[0][1]).toBe(0);
});

it('an ordinary jump does not bring a sword to him over ground 1.7 m higher either, where he hangs lower over it; what does', () => {
  const N = env.MEASURE === '1' ? 4000 : 600;
  const met = (way: Way) => {
    const r = new Rng(99);
    let c = 0;
    for (let n = 0; n < N; n++) if (play(fromBelow(randomFor(way, r)), SORCERER.height, 0, false, 1.7)) c++;
    return c;
  };
  const all = WAYS.map((w) => [w, met(w)] as const);
  console.log(`[sorcerer] over ground 1.7 m higher: held still, ${N} random tries each, a sword met him: ${all.map(([w, c]) => `${w} ${c}`).join(', ')}`);
  expect(all[0][1]).toBe(0);
});
