// HOW HIGH HE MUST HANG. The real player with all three abilities tries to strike him with the sword from below: random runs,
// jumps, dashes, looks and every attack key, half of the time with a man under him to bounce off, from flat ground and from
// a prop. He himself is the real one, held still where he is put. SEARCH=1 looks for the highest place a stroke still meets
// him (each try hangs him a little above the best so far); without it, his own height is tried.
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
interface Try { holds: Hold[]; jumps: number[]; dash: number; ahead: number; run: boolean; pitch: number; mate: number | null; up: number }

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
/** Play it against him, `height` over the ground or the player's footing, as he keeps it: which stroke met him, if any, and how. */
let how = '';
let track: string[] = [];
let peak = 0;
function play(s: Try, height: number, prop: number, alone = false): string | null {
  track = [];
  peak = 0;
  const from = 0;
  const ground = prop > 0 ? [solid(box3(-1.5, 0, from - 1.5, 1.5, prop, from + 1.5))] : [];
  const w = arena([spawn(301, at(0, 0, 6)), ...(s.mate === null ? [] : [spawn(302, at(0, 0, 3 + s.mate), Math.PI, {}, 'blade')])], at(0, prop, from), { level: flat({ solids: ground }), maxHp: 500 });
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
    Object.assign(e.pos, e.id === 301 ? { x: 0, y: height, z: from + run + s.ahead } : { x: 0, y: 0, z: from + run + (s.mate ?? 0) });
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
it.runIf(env.SEARCH === '1')('the highest he can hang and still be met by a sword, by what the player jumps from', () => {
  for (const phase of [false, true])
    for (const prop of PROPS) {
      const r = new Rng(4242);
      let best = 0;
      let kind = '';
      const top: Try[] = [];
      let hits = 0;
      for (let n = 0; n < 4000; n++) {
        const s = top.length && r.next() < 0.6 ? near(r, top[Math.floor(r.next() * top.length)]) : random(r, phase);
        const h = best === 0 ? 3 : best - 0.05 + s.up * 0.5;
        const k = play(s, h, prop);
        if (!k) continue;
        hits++;
        if (h <= best) continue;
        best = h;
        kind = `${k}; ${how}; ${s.holds.map(([a, x, y]) => `${a} ${x}..${y}`).join(', ')}; jumps 0, ${s.jumps.join(', ')}${s.dash < 0 ? '' : `; dash ${s.dash}`}; look ${s.pitch.toFixed(2)}`;
        top.unshift(s);
        top.length = Math.min(top.length, 12);
      }
      // (far beyond a double jump: the whole move, tick by tick, then again from flat ground, alone, and without Phase)
      if (best > prop + 7.5) {
        const t = top[0];
        play(t, best, prop);
        console.log(`[sorcerer] FAR UP, his height set ${best.toFixed(2)}, prop ${prop}, his highest feet ${peak.toFixed(2)} above it: ${JSON.stringify(t)}`);
        console.log(`[sorcerer] TICKS ${track.join(' ')}`);
        const bare = { ...t, holds: t.holds.filter(([a]) => a !== 'ability3') };
        const say = (n: string, k: string | null) => console.log(`[sorcerer] AGAIN ${n}: ${k ?? 'no stroke met him'}, the player's highest feet ${peak.toFixed(2)} m above his start`);
        say('from flat ground', play(t, best, 0));
        say('no sorcerer, no mate', play(t, best, prop, true));
        say('no sorcerer, flat', play(t, best, 0, true));
        say('without Phase', play(bare, best, prop));
        say('without a man under him', play({ ...t, mate: null }, best, prop));
      }
      console.log(`[sorcerer] ${phase ? 'WITH Phase' : 'without Phase'}, from ${prop} m: a sword still meets him set at ${best.toFixed(2)} m (${hits} hits in 4000 tries) ${kind}`);
    }
});

it.runIf(env.MEASURE === '1')(`4000 tries at his own height, ${SORCERER.height} m: no sword stroke meets him`, () => {
  for (const phase of [true, false]) {
    const r = new Rng(99);
    const met = new Map<number, number>();
    let first = '';
    for (let n = 0; n < 4000; n++) {
      const s = random(r, phase);
      const prop = PROPS[n % PROPS.length];
      const k = play(s, SORCERER.height, prop);
      if (!k) continue;
      met.set(prop, (met.get(prop) ?? 0) + 1);
      first ||= `${k} from ${prop} m; ${how}; ${JSON.stringify(s)}`;
    }
    console.log(`[sorcerer] at ${SORCERER.height} m, ${phase ? 'with' : 'without'} Phase, 4000 tries: met ${[...met.values()].reduce((a, x) => a + x, 0)} times (${[...met].map(([p, c]) => `${p} m: ${c}`).join(', ')}) ${first}`);
    if (!phase) expect(met.size).toBe(0);
  }
});
