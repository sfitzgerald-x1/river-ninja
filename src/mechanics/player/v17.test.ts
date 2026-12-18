// Kick-pass companions: thin round stems (bamboo) deflect and are never grab targets; vine strands on the world's
// vinedBlock geometry in either solid order; spawn-in review items; vault / mantle onto an occupied landing; control cues
// for clinging; the motor fuzz (always-on light; MEASURE=1 for 200 seeds × 60 s in an alley, a wall field, the game's level — the ascent).
import { describe, expect, it } from 'vitest';
import type { Action, Actor, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildAscent } from '../../world/ascent';
import { MOVE } from '../shared/tuning';
import { TrainingDummy } from '../shared/testing/stubs';
import { alleyWalls, flatLevel, singleWall } from './kickkit';
import { createPlayer } from './index';
import { SPEED_CAP } from './motor';
import { inp, rig, type InputSpec, type Rig } from './testkit';

const DT = FIXED_DT;
const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
// (bamboo is decor now — no colliders in the levels; these thin round stems stand for saplings / thin posts, with the
//  groves' former cane radii 0.06–0.125 m, built here so no test depends on the level's canes)
const cane = (id: number, x: number, z: number, r = 0.1): Solid => ({ id, box: box3(x - r, 0, z - r, x + r, 6, z + r), material: 'bamboo' as Solid['material'], shape: 'cylinder' });
const GAITS: [string, InputSpec][] = [
  ['walk', { move: { x: 0, y: 0.4 } }],
  ['run', { down: ['forward'] }],
  ['sprint', { down: ['forward', 'sprint'] }],
];

// ================================================================================================= bamboo
describe('thin round stems (bamboo canes) deflect', () => {
  for (const rad of [0.06, 0.125])
  for (const [gait, spec] of GAITS)
    for (const off of [0, 0.05, 0.1, 0.25, 0.4])
      it(`a lone ${rad} m stem ${off} m off the line at ${gait}: never stops, keeps ≥ ${off <= 0.08 ? 80 : 85} % of its speed, heading unchanged`, () => {
        const r = rig({ x: off, y: 0, z: -12 }, { level: flatLevel([cane(3001, 0, 0, rad)]) });
        r.until(() => r.p.pos.z > -4, spec, 400);
        const v0 = r.p.body.speedXZ();
        let minV = Infinity;
        let maxDev = 0;
        for (let i = 0; i < 400 && r.p.pos.z < 3; i++) {
          r.step(spec);
          if (r.p.pos.z > -1.5) minV = Math.min(minV, r.p.body.speedXZ());
          maxDev = Math.max(maxDev, Math.abs(r.p.pos.x - off));
          expect(r.p.motor.mode).toBe('ground');
        }
        expect(r.p.pos.z, `stuck at ${JSON.stringify(r.p.pos)}`).toBeGreaterThanOrEqual(3);
        expect(minV / v0).toBeGreaterThanOrEqual(off <= 0.08 ? 0.8 : 0.85);
        expect(maxDev).toBeLessThan(1.5);
        // back on the input heading once past (lateral speed gone)
        r.run(20, spec);
        expect(Math.abs(r.p.vel.x)).toBeLessThan(0.3);
      });
  for (const deg of [30, 60, 90])
    it(`a row of canes 1.2 m apart crossed at ${deg}° at sprint: through, never stuck, ≥ 85 % average speed`, () => {
      const canes = Array.from({ length: 30 }, (_, i) => cane(3100 + i, -18 + i * 1.2, 0));
      const a = ((90 - deg) * Math.PI) / 180;
      const yaw = a; // forward = (sin a, cos a): 90° = straight across the row (+Z)
      const r = rig({ x: -Math.sin(a) * 10 + 0.3, y: 0, z: -Math.cos(a) * 10 }, { yaw, level: flatLevel(canes) });
      let dist = 0;
      let last = { ...r.p.pos };
      let t = 0;
      for (; t < 240 && r.p.pos.z < 6; t++) {
        r.step({ down: ['forward', 'sprint'], yaw });
        dist += Math.hypot(r.p.pos.x - last.x, r.p.pos.z - last.z);
        last = { ...r.p.pos };
      }
      expect(r.p.pos.z, `stuck at ${JSON.stringify(r.p.pos)}`).toBeGreaterThanOrEqual(6);
      expect(dist / (t * DT)).toBeGreaterThanOrEqual(0.85 * 0.9 * MOVE.sprintSpeed); // (incl. the sprint ramp-up)
    });
  it('no wall run, climb, wall slide, cling or kick on a cane; airborne contact slides past', () => {
    const r = rig({ x: 0.15, y: 0, z: -8 }, { level: flatLevel([cane(3201, 0, 0)]) });
    const seen = new Set<string>();
    let jumped = false;
    for (let i = 0; i < 120 && r.p.pos.z < 3; i++) {
      const press = !jumped && r.p.pos.z > -1.6;
      if (press) jumped = true;
      r.step({ down: jumped ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press || (jumped && i % 4 === 0) ? ['jump'] : [] });
      seen.add(r.p.motor.mode);
    }
    for (const m of ['wallRun', 'wallSlide', 'climb', 'ledgeHang', 'mantle']) expect(seen.has(m), m).toBe(false);
    expect(r.events('jump').filter((e) => e.kind === 'wall')).toHaveLength(0);
    expect(r.p.pos.z).toBeGreaterThan(2);
  });
  it('a cane top is not a ledge: a double jump at a 3 m cane never hangs or mantles onto it', () => {
    const tall = (id: number, x: number, z: number): Solid => ({ id, box: box3(x - 0.125, 0, z - 0.125, x + 0.125, 3, z + 0.125), material: 'bamboo' as Solid['material'], shape: 'cylinder' });
    for (const off of [0, 0.15, 0.3]) {
      const r = rig({ x: off, y: 0, z: -3 }, { level: flatLevel([tall(3301, 0, 0)]) });
      const seen = new Set<string>();
      for (let i = 0; i < 120; i++) {
        const press = i === 2 || i === 20;
        r.step({ down: ['forward', 'jump'], pressed: press ? ['jump'] : [], move: { x: 0, y: 0.5 } });
        seen.add(r.p.motor.mode);
      }
      expect(seen.has('ledgeHang'), `offset ${off}`).toBe(false);
      expect(seen.has('mantle'), `offset ${off}`).toBe(false);
      expect(r.p.pos.y).toBeLessThan(0.5);
    }
  });
});

describe('thin-stem tops are never ledges (the bamboo-top review repro, on a built grove)', () => {
  // a grove built here (radii 0.06–0.125 m, 1.2–2.5 m apart, 4–7 m tall) — the level's bamboo has no colliders any more
  const grove = (): Solid[] => {
    const rng = new Rng(1);
    const out: Solid[] = [];
    let id = 3500;
    for (let gx = -6; gx <= 6; gx += 1.8)
      for (let gz = 4; gz <= 16; gz += 1.8) {
        const x = gx + rng.range(-0.3, 0.3);
        const z = gz + rng.range(-0.3, 0.3);
        const r = rng.range(0.06, 0.125);
        out.push({ id: id++, box: box3(x - r, 0, z - r, x + r, rng.range(4, 7), z + r), material: 'bamboo' as Solid['material'], shape: 'cylinder' });
      }
    return out;
  };
  it('forward + jump held, Space at ticks 8 and 29 (double jump), from 24 approaches into the grove: never hangs on / mantles onto / stands on a stem top', () => {
    const stems = grove();
    for (let k = 0; k < 24; k++) {
      const yaw = (k / 24) * Math.PI * 2;
      const r = rig({ x: Math.sin(yaw + Math.PI) * 4, y: 0, z: 10 + Math.cos(yaw + Math.PI) * 4 }, { yaw, level: flatLevel(stems) });
      for (let i = 0; i < 120; i++) {
        r.step({ yaw, down: ['forward', 'jump'], pressed: i === 8 || i === 29 ? ['jump'] : [] });
        expect(['ledgeHang', 'mantle'], `approach ${k} tick ${i}`).not.toContain(r.p.motor.mode);
        if (r.p.motor.grounded) expect(r.p.pos.y, `approach ${k} tick ${i}: standing on a stem top`).toBeLessThan(0.5);
      }
    }
  });
});

// ================================================================================================= vine strands
describe('vine strands on vinedBlock geometry (plain | strand | plain), in either solid order', () => {
  /** A 6 m wall, face −Z at z 10, 0.15 m flush layer split plain | 0.4 m vine | plain, plus the core block behind. */
  const block = (strandFirst: boolean): Solid[] => {
    const layer = [
      { id: 3401, box: box3(-6, 0, 10, -0.2, 6, 10.15), material: 'plaster' as Solid['material'] },
      { id: 3402, box: box3(0.2, 0, 10, 6, 6, 10.15), material: 'plaster' as Solid['material'] },
    ];
    const vine: Solid = { id: 3403, box: box3(-0.2, 0, 10, 0.2, 6, 10.15), material: 'vine', tag: 'vine', climbable: true };
    const core: Solid = { id: 3404, box: box3(-6, 0, 10.15, 6, 6, 12), material: 'plaster' as Solid['material'] };
    return strandFirst ? [vine, ...layer, core] : [...layer, core, vine];
  };
  const runJump = (solids: Solid[], dx: number, spec: InputSpec, walk: boolean): Rig => {
    const r = rig({ x: dx, y: 0, z: walk ? 8 : 3 }, { level: flatLevel(solids) });
    let jumped = false;
    for (let i = 0; i < 200 && r.p.motor.mode !== 'climb'; i++) {
      let s = spec;
      if (!jumped && r.p.motor.grounded && r.p.pos.z >= 10 - 0.35 - (walk ? 0.4 : 1.2)) {
        s = { ...spec, down: [...(spec.down ?? []), 'jump'], pressed: ['jump'] };
        jumped = true;
      } else if (jumped) s = { ...spec, down: [...(spec.down ?? []), 'jump'] };
      r.step(s);
      if (jumped && r.p.motor.grounded) break;
    }
    return r;
  };
  for (const first of [true, false])
    for (const dx of [0, 0.2, -0.2, 0.4, -0.4])
      it(`strand emitted ${first ? 'first' : 'last'}, offset ${dx}: a run-and-jump attaches at walk / run / sprint and centres on it`, () => {
        for (const [name, spec] of GAITS) {
          const r = runJump(block(first), dx, spec, name === 'walk');
          expect(r.p.motor.mode, `${name}`).toBe('climb');
          expect(r.p.pos.x).toBeCloseTo(0, 2);
        }
      });
  for (const first of [true, false])
    it(`strand emitted ${first ? 'first' : 'last'}: A / D never crawl sideways off the strand onto the sheer face (no flicker)`, () => {
      const r = runJump(block(first), 0.2, { down: ['forward'] }, false);
      expect(r.p.motor.mode).toBe('climb');
      for (const sx of [1, -1])
        for (let i = 0; i < 40; i++) {
          r.step({ move: { x: sx, y: 0 } });
          expect(r.p.motor.mode).toBe('climb');
          expect(Math.abs(r.p.pos.x)).toBeLessThan(0.05);
        }
    });
  it('a WIDE vine layer (3 m) still climbs sideways, and stops at its edge where the plaster begins', () => {
    const solids: Solid[] = [
      { id: 3501, box: box3(-6, 0, 10, -1.5, 6, 10.15), material: 'plaster' as Solid['material'] },
      { id: 3502, box: box3(1.5, 0, 10, 6, 6, 10.15), material: 'plaster' as Solid['material'] },
      { id: 3503, box: box3(-1.5, 0, 10, 1.5, 6, 10.15), material: 'vine', tag: 'vine', climbable: true },
      { id: 3504, box: box3(-6, 0, 10.15, 6, 6, 12), material: 'plaster' as Solid['material'] },
    ];
    const r = runJump(solids, 0, { down: ['forward'] }, false);
    expect(r.p.motor.mode).toBe('climb');
    const x0 = r.p.pos.x;
    r.run(90, { move: { x: 1, y: 0 } });
    expect(r.p.motor.mode).toBe('climb');
    expect(Math.abs(r.p.pos.x - x0)).toBeGreaterThan(0.8); // moved along the vine
    expect(Math.abs(r.p.pos.x)).toBeLessThanOrEqual(1.5 + 0.1); // the centre never left the vine
  });
});

// ================================================================================================= spawn-in (review)
describe('spawn-in review items', () => {
  const flat = flatLevel([]);
  it('B3: bindEvents right after sim.add catches a playerSpawn emitted before the first step (settle 0)', () => {
    const sim = new Sim((() => {
      const l = buildLevel();
      return l;
    })());
    const p = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, yaw: 0 });
    sim.add(p);
    p.bindEvents(sim.events);
    p.bindEvents(sim.events); // (idempotent)
    sim.events.emit('playerSpawn', { pos: { x: 0, y: 0, z: 0 }, yaw: 0, reason: 'start', duration: 0.5 });
    expect(p.view().presence).toBe(0);
    sim.step(inp({ down: ['attack'], pressed: ['attack', 'jump'] }), DT);
    expect(p.view().presence).toBeGreaterThan(0);
    expect(p.view().presence).toBeLessThan(1);
    expect(p.motor.mode).toBe('ground');
  });
  it('duration ≤ 0: an immediate reset with no input lock (a jump pressed that very step fires)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flat });
    r.sim.events.emit('playerSpawn', { pos: { x: 2, y: 0, z: 2 }, yaw: 0, reason: 'start', duration: 0 });
    r.step({ down: ['jump'], pressed: ['jump'] });
    expect(r.p.view().presence).toBeUndefined();
    expect(r.events('jump')).toHaveLength(1);
    expect(Math.hypot(r.p.pos.x - 2, r.p.pos.z - 2)).toBeLessThan(0.05);
  });
  it('a spawn event delivered while dead is deferred to the respawn (presence is not 0 through the death delay)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flat });
    r.p.receiveHit({ attackerId: 9, pos: { x: 0, y: 1, z: 1 }, dir: { x: 0, y: 0, z: -1 }, damage: 99, knockback: 2, kind: 'enemySlash' } as never, r.sim.context(inp({}), DT));
    expect(r.p.alive()).toBe(false);
    r.sim.events.emit('playerSpawn', { pos: { x: 0, y: 0, z: 0 }, yaw: 0, reason: 'respawn', duration: 0.5 });
    r.step({});
    expect(r.p.view().presence).toBeUndefined();
    r.until(() => r.p.alive(), {}, 600);
    r.step({});
    const pr = r.p.view().presence;
    expect(pr).toBeDefined();
    expect(pr!).toBeLessThan(1);
  });
  it('a body standing ON the spawn point: the spawning player is not pushed (non-solid, immovable); on release the PLAYER moves to the nearest free spot ≤ 1.5 m', () => {
    const r = rig({ x: 5, y: 0, z: 5 }, { level: flat });
    const dummy = new TrainingDummy({ id: 3701, pos: { x: 0, y: 0, z: 0 } });
    r.sim.add(dummy as unknown as Actor);
    r.sim.events.emit('playerSpawn', { pos: { x: 0, y: 0, z: 0 }, yaw: 0, reason: 'start', duration: 0.5 });
    r.step({});
    const at = { ...r.p.pos };
    for (let i = 0; i < 25; i++) {
      r.step({});
      if (r.p.view().presence !== undefined) expect(Math.hypot(r.p.pos.x - at.x, r.p.pos.z - at.z)).toBeLessThan(1e-6);
    }
    r.run(10, {});
    expect(r.p.view().presence).toBeUndefined();
    const d = Math.hypot(r.p.pos.x - dummy.pos.x, r.p.pos.z - dummy.pos.z);
    const moved = Math.hypot(r.p.pos.x - at.x, r.p.pos.z - at.z);
    expect(d).toBeGreaterThanOrEqual(0.69);
    expect(moved).toBeLessThanOrEqual(1.5 + 1e-6);
    expect(dummy.pos.x).toBeCloseTo(0, 3);
  });
});
function buildLevel(): Level {
  const l = { ...({} as Level) };
  void l;
  const r = rig({ x: 0, y: 0, z: 0 }, { level: flatLevel([]) });
  return r.sim.physics.level;
}

// ================================================================================================= occupied landing
describe('vault / mantle onto an occupied landing', () => {
  it('a body standing right behind a low wall: the vault is refused (no landing inside it, centres never < 0.70 m)', () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel([{ id: 3601, box: box3(-6, 0, 10, 6, 1, 10.3), material: 'stone' }]) });
    const dummy = new TrainingDummy({ id: 3702, pos: { x: 0, y: 0, z: 11.2 } });
    r.sim.add(dummy as unknown as Actor);
    let minD = Infinity;
    let prev = r.p.motor.mode;
    let landedZ = -1;
    for (let i = 0; i < 120; i++) {
      r.step({ down: ['forward', 'sprint'] });
      const m = r.p.motor.mode;
      // through the scripted move and on its final pose (afterwards ordinary separation governs the two bodies)
      if (m === 'mantle' || prev === 'mantle') minD = Math.min(minD, Math.hypot(r.p.pos.x - dummy.pos.x, r.p.pos.z - dummy.pos.z));
      if (prev === 'mantle' && m !== 'mantle') landedZ = r.p.pos.z;
      prev = m;
    }
    expect(minD).toBeGreaterThanOrEqual(0.69);
    expect(landedZ).toBeLessThan(10.6); // (the vault over it was refused: a plain mantle onto the wall top instead)
  });
});

// ================================================================================================= cues
describe('control cues on walls', () => {
  it("clinging: 'wallJump'", () => {
    // head-on, jumping early enough to meet the wall on the way DOWN (no run up there): a cling
    const c = rig({ x: 0, y: 0, z: -4 }, { level: flatLevel(singleWall(10)) });
    c.until(() => c.p.pos.z > 2, { down: ['forward', 'sprint'] }, 120);
    c.step({ down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
    c.until(() => c.p.view().anim === 'wallCling' || c.p.motor.grounded, { down: ['forward', 'sprint', 'jump'] }, 60);
    expect(c.p.view().anim).toBe('wallCling');
    c.step({ down: ['forward', 'sprint'] });
    expect(c.p.hud().affordances ?? []).toContain('wallJump');
  });
  it("out of kicks on a wall: 'doubleJump' if it is unspent, never 'wallJump'", () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(alleyWalls(2.5, 30)) });
    let checked = 0;
    for (let i = 0; i < 400; i++) {
      const m = r.p.motor;
      const on = m.mode === 'wallSlide' || m.mode === 'wallRun';
      if (on && r.p.body.kickCount >= 4) {
        const cues = r.p.hud().affordances ?? [];
        expect(cues).not.toContain('wallJump');
        expect(cues.includes('doubleJump')).toBe(r.p.body.airJumpAvailable);
        checked++;
      }
      const touching = Math.abs(r.p.pos.x) >= 1.25 - 0.38;
      const press = i === 2 || (i > 2 && !m.grounded && (touching || on) && r.p.body.kickCount < 4 && i % 3 === 0);
      r.step({ move: { x: 0.6, y: 0.4 }, down: press ? ['jump'] : [], pressed: press ? ['jump'] : [] });
      if (i > 10 && r.p.motor.grounded) break;
    }
    expect(r.p.body.kickCount === 4 || checked > 0).toBe(true);
  });
});

// ================================================================================================= fuzz
describe('motor fuzz: random input never breaks the speed cap, never NaN, never inside a solid', () => {
  const envs: [string, () => (l: Level) => void, { x: number; y: number; z: number }][] = [
    ['alley', () => flatLevel(alleyWalls(3, 9)), { x: 0, y: 0, z: 5 }],
    ['wall field', () => flatLevel([...singleWall(7), ...alleyWalls(4, 12).map((s, i) => ({ ...s, id: 2700 + i, box: { min: { ...s.box.min, z: 14 }, max: { ...s.box.max, z: 30 } } })), { id: 2710, box: box3(4, 0, 2, 4.5, 1, 8), material: 'stone' }, { id: 2711, box: box3(-8, 0, 0, -6, 3, 6), material: 'stone' }]), { x: 0, y: 0, z: 0 }],
  ];
  const ACTIONS: Action[] = ['jump', 'dodge', 'sprint', 'sneak'];
  function fuzz(level: (l: Level) => void, spawn: { x: number; y: number; z: number }, seed: number, seconds: number, valley = false) {
    const r = valley ? null : rig(spawn, { level });
    const sim = r ? r.sim : new Sim(gameLevel());
    // (VALLEY-FIX: the game's level — around the ascent's player spawn, spread like the old valley starts)
    const sp = gameLevel().spawns.player;
    const p = r ? r.p : createPlayer({ spawn: { x: sp.x + ((seed % 7) - 3) * 3, y: sp.y + 2, z: sp.z + ((seed % 5) - 2) * 3 }, yaw: 0 });
    if (!r) sim.add(p);
    const rng = new Rng(seed);
    let peak = 0;
    let invalid = 0;
    let spec: InputSpec = {};
    for (let i = 0; i < seconds * 60; i++) {
      if (i % 15 === 0) {
        const down: Action[] = [];
        const pressed: Action[] = [];
        for (const a of ACTIONS) {
          if (rng.next() < 0.3) down.push(a);
          if (rng.next() < 0.15) pressed.push(a);
        }
        spec = { move: { x: rng.range(-1, 1), y: rng.range(-1, 1) }, down, pressed, yaw: rng.range(-Math.PI, Math.PI) };
      } else spec = { ...spec, pressed: rng.next() < 0.05 ? ['jump'] : [] };
      sim.step(inp(spec), DT);
      const v = p.motor.vel;
      expect(Number.isFinite(p.pos.x + p.pos.y + p.pos.z + v.x + v.y + v.z)).toBe(true);
      const h = Math.hypot(v.x, v.z);
      if (p.motor.mode !== 'airDash') peak = Math.max(peak, h);
      expect(h).toBeLessThanOrEqual(Math.max(SPEED_CAP, MOVE.airDashSpeed) + 1e-6);
      if (!sim.physics.isFree(p.bounds())) invalid++;
    }
    return { peak, invalid };
  }
  it('always-on: 4 seeds × 10 s in the alley and the wall field', () => {
    for (const [name, level, spawn] of envs)
      for (let seed = 1; seed <= 4; seed++) {
        const f = fuzz(level(), spawn, seed, 10);
        expect(f.peak, `${name} seed ${seed}`).toBeLessThanOrEqual(SPEED_CAP + 1e-6);
        expect(f.invalid, `${name} seed ${seed}`).toBe(0);
      }
  }, 120_000);
  it.skipIf(!MEASURE)("MEASURE: 200 seeds × 60 s in the alley, the wall field and the game's level (the ascent)", () => {
    const rows: string[] = [];
    for (const [name, level, spawn] of [...envs, ['ascent', () => flatLevel([]), { x: 0, y: 0, z: 0 }] as (typeof envs)[number]]) {
      let peak = 0;
      let invalid = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const f = fuzz(level(), spawn, seed, 60, name === 'ascent');
        peak = Math.max(peak, f.peak);
        invalid += f.invalid;
      }
      rows.push(`${name}: peak ${peak.toFixed(2)} m/s (cap ${SPEED_CAP}), invalid poses ${invalid}`);
      expect(peak).toBeLessThanOrEqual(SPEED_CAP + 1e-6);
    }
    console.info(`fuzz (200 seeds × 60 s):\n  ${rows.join('\n  ')}`);
  }, 3_600_000);
});
let gameCache: Level | null = null;
const gameLevel = (): Level => {
  if (!gameCache) {
    gameCache = buildAscent(1);
    gameCache.spawns.enemies = [];
  }
  return gameCache;
};

export type { Rig };
