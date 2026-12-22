// SCRATCH — does a change to the drop attack change any ordinary dive? (MEASURE=1) One line per scene, `DF <scene> <hash>`:
// the hash covers every step's position, velocity and combat phase and every logged event, over three runs with the drop
// pressed at three moments of the fall. Run it before and after the change and compare. `DF STALL …`: the 83° cliff.
//   MEASURE=1 npx vitest run src/mechanics/combat/divefeel.measure.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import type { InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { terrainFromFn } from '../../core/terrain';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { AT, dummy, makeArena, wall } from './testing';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = !!env.MEASURE;
const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const count = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).length;

/** Steps of falling before the press. */
const MOMENTS = [1, 5, 10];
/** Steps recorded from the press on. */
const RUN = 180;

/** A slope of `deg` rising toward +z from its foot at z 2. */
const slope = (deg: number) => (l: Level) => {
  const tan = Math.tan((deg * Math.PI) / 180);
  l.terrain = terrainFromFn(-24, -4, 0.5, 17, 57, (_x, z) => (z > 2 ? Math.min(30, (z - 2) * tan) : 0));
};
const fall = (h: number, dummies: Parameters<typeof makeArena>[3] = [], level?: (l: Level) => void, z = 0) => () => makeArena(real, AT(-20, z, h), 0, dummies, level);
/** Walks off the edge (z 0) of a 6 m roof; returned on the first step in the air. */
const offRoof = (lower: boolean) => () => {
  const w = makeArena(real, AT(-20, -0.8, 6.01), 0, [], (l) => {
    l.solids.push(wall(9600, -23, 0, -4, -17, 6, 0));
    if (lower) l.solids.push(wall(9601, -23, 0, 0, -17, 2.5, 6));
  });
  w.settle();
  let n = 0;
  while (w.m.grounded && n++ < 60) w.step(w.input(['forward']));
  return w;
};

const SCENES: { name: string; make: () => Arena; plunge?: boolean }[] = [
  { name: 'flat-4m', make: fall(4) },
  { name: 'flat-8m', make: fall(8) },
  { name: 'flat-12m', make: fall(12) },
  { name: 'slope-30', make: fall(10, [], slope(30), 6) },
  { name: 'slope-60', make: fall(14, [], slope(60), 6) },
  { name: 'dummy-below', make: fall(8, [dummy(50, AT(-20, 0), { hp: 200, awareness: 'alert' })]) },
  { name: 'dummy-1m-aside', make: fall(8, [dummy(50, AT(-19, 0), { hp: 200, awareness: 'alert' })]) },
  { name: 'roof-to-ground', make: offRoof(false) },
  { name: 'roof-to-roof', make: offRoof(true) },
  { name: 'plunge-unaware', make: fall(6, [dummy(50, AT(-20, 1), { hp: 100, awareness: 'unaware' })]), plunge: true },
];

/** FNV-1a over every string added. */
function hasher() {
  let h = 2166136261 >>> 0;
  return {
    add: (s: string) => {
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    },
    hex: () => h.toString(16).padStart(8, '0'),
  };
}

// ---- the stall
const CLIFF_DEG = 83;
/** His rim meets the cliff this far above the floor; he is released 3 m higher. */
const RIM_Y = 8;
const moved = (w: Arena, i: InputState) => {
  const q = { ...w.p.pos };
  w.step(i);
  return Math.hypot(w.p.pos.x - q.x, w.p.pos.y - q.y, w.p.pos.z - q.z);
};
/** Beside the 83° cliff, attack pressed, run to the first motionless step of the DIVE (not of the hang before it). */
function toStall(): { w: Arena; found: boolean } {
  const z = 2 + RIM_Y / Math.tan((CLIFF_DEG * Math.PI) / 180) - 0.9 * BODY_SIZE.player.radius;
  const w = fall(RIM_Y + 3, [], slope(CLIFF_DEG), z)();
  w.step();
  w.step(w.input([], ['attack']));
  let dove = false;
  for (let k = 0; k < 120; k++) {
    const m = moved(w, emptyInput());
    if (m > 0.1) dove = true;
    else if (dove && m < 0.001) return { w, found: !w.m.grounded };
  }
  return { w, found: false };
}

function motionless(): string {
  const { w, found } = toStall();
  if (!found) return 'DF STALL motionless: no stall found';
  let still = 1; // (toStall's last step was the first motionless one)
  let longest = 1;
  let total = 1;
  let dropSteps = w.kit.combat.phase() === 'drop' ? 1 : 0;
  let n = 0;
  while (!w.m.grounded && n++ < 600) {
    const m = moved(w, emptyInput());
    if (w.kit.combat.phase() === 'drop') dropSteps++;
    if (w.m.grounded) break;
    still = m < 0.001 ? still + 1 : 0;
    if (still) total++;
    longest = Math.max(longest, still);
  }
  return `DF STALL motionless: longest ${longest} steps (${(longest * FIXED_DT).toFixed(3)} s), ${total} in all; the drop ran ${dropSteps} steps from the stall's start; ${w.m.grounded ? `on the ground ${n} steps after it` : 'never on the ground'}; impacts ${count(w, 'dropImpact')}`;
}

function during(what: 'hit' | 'dodge' | 'jump'): string {
  const head = `DF STALL ${what}:`;
  const { w, found } = toStall();
  if (!found) return `${head} no stall found`;
  const phase = () => w.kit.combat.phase();
  for (let k = 1; k < 10; k++) {
    if (phase() !== 'drop') return `${head} the drop was already over ${k} steps into the stall (phase ${phase()}, mode ${w.m.mode})`;
    w.step();
  }
  if (phase() !== 'drop') return `${head} the drop was already over 10 steps into the stall (phase ${phase()}, mode ${w.m.mode})`;
  const hp = w.p.hp();
  const before = count(w, what);
  let did = '';
  if (what === 'hit') {
    const from = { id: 999, pos: { x: w.p.pos.x, y: w.p.pos.y, z: w.p.pos.z - 1.5 } };
    const r = deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit(from, w.p, { kind: 'enemySlash', damage: 1, knockback: 3, heavy: false }));
    did = `applied ${r.applied}, `;
    w.step();
  } else {
    w.step(w.input([what], [what]));
    did = `${what} events ${count(w, what) - before}, `;
  }
  const mode = w.m.mode;
  let n = 1;
  while (phase() === 'drop' && n < 300) {
    w.step();
    n++;
  }
  return `${head} ${did}health ${hp} → ${w.p.hp()}, mode ${mode} on that step, ${phase() === 'drop' ? `the drop still ran ${n} steps later` : `the drop was over ${n} step(s) later`}`;
}

describe('drop attack: the feel of every ordinary dive, hashed', () => {
  it.runIf(MEASURE)('DF lines', () => {
    const lines: string[] = [];
    const missed: string[] = [];
    for (const s of SCENES) {
      const h = hasher();
      const died: string[] = [];
      for (const m of MOMENTS) {
        const w = s.make();
        const step = (i: InputState) => {
          w.step(i);
          const p = w.p.pos;
          const v = w.p.vel;
          h.add(`${p.x},${p.y},${p.z},${v.x},${v.y},${v.z},${w.kit.combat.phase()};`);
        };
        for (let k = 0; k < m; k++) step(emptyInput());
        step(w.input([], ['attack']));
        // (a scene whose press starts something else would compare nothing)
        if (s.plunge ? w.kit.combat.phase() !== 'plunge' : count(w, 'dropStart') !== 1) missed.push(`${s.name} @${m}`);
        for (let k = 1; k < RUN; k++) step(emptyInput());
        h.add(JSON.stringify(w.log));
        if (s.plunge) died.push(w.ds[0].alive() ? 'no' : 'yes');
      }
      lines.push(`DF ${s.name} ${h.hex()}${s.plunge ? ` died ${died.join(',')}` : ''}`);
    }
    lines.push(motionless(), during('hit'), during('dodge'), during('jump'));
    console.log(lines.join('\n'));
    expect(missed).toEqual([]);
  }, 600_000);
});
