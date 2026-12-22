// #470 round 7: the gate-B and gate-C rows beyond Sol's four — each through its own function or the smallest real
// scenario, a flagged chip (or cap) where the site would ground / land / support, and its unflagged twin; plus the GROUP
// test for teleports that physics follows every tick (a body put on an open cap is shed, never left at rest on it).
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { createArcher } from '../archer';
import { createBandit } from '../bandit';
import { createBanditKing } from '../bandit/king';
import { createShogunMaster } from '../boss/master';
import { createCombatKit } from '../combat/kit';
import { createDragonEmpress } from '../empress/empress';
import { H as EH, R as ER } from '../empress/empress';
import { court } from '../empress/testkit';
import { createNinja } from '../enemies';
import { safeFooting } from '../enemies/steer';
import { at as eat, flatLevel as enemiesFlat, setup as enemiesSetup, solid as eSolid, spawn as eSpawn } from '../enemies/testkit';
import { createHeavy } from '../heavy';
import { createPhantom } from '../phantom';
import { createHollowRonin } from '../ronin';
import { onCap } from '../shared/kinematics';
import { EMPRESS } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { BODY_R, STAND_HEIGHT } from './motor';
import { rig } from './testkit';

type Fn = (...a: unknown[]) => unknown;
const priv = (o: unknown) => o as Record<string, Fn> & Record<string, unknown>;
let nid = 8100;
const chip = (x: number, y: number, z: number, flagged: boolean, h = 0.0005, off: [number, number] = [0.2, 0.15]): Solid =>
  ({ id: nid++, box: box3(x + off[0] - 0.04, y - 0.01, z + off[1] - 0.04, x + off[0] + 0.04, y + h, z + off[1] + 0.04), material: 'stone', ...(flagged ? { slideTop: true } : {}) }) as Solid;
const restsOnCap = (ph: PhysicsWorld, p: Vec3, v: Vec3, r: number, h: number) => onCap(ph, p, r, h) && Math.hypot(v.x, v.y, v.z) < 0.05;

describe('#470 round 7 gate B: the player', () => {
  for (const flagged of [true, false])
    it(`motor move: the steep-ground override over a box under the centre${flagged ? ' — a FLAGGED box: core reports capStop and the slide-top branch ungrounds him' : ' (twin): grounds him on it'}`, () => {
      const slope = (_x: number, z: number) => z * Math.tan((58 * Math.PI) / 180);
      const r = rig({ x: 0, y: 0, z: 0 }, { level: (l) => { l.terrain = terrainFromFn(-30, -30, 0.5, 121, 121, slope); l.solids = []; l.checkpoints = []; l.spawns.enemies = []; l.forts = []; l.decor = []; l.rivers = []; l.zones = []; } });
      r.step();
      const p = { ...r.p.pos };
      r.sim.physics.addSolid({ id: nid++, box: box3(p.x - 0.05, p.y - 2, p.z - 0.05, p.x + 0.05, p.y - 0.01, p.z + 0.05), material: 'stone', ...(flagged ? { slideTop: true } : {}) } as Solid);
      Object.assign(r.p.body.pos, p);
      Object.assign(r.p.body.vel, { x: 0, y: 0, z: 0 });
      r.step();
      expect(r.p.body.grounded).toBe(!flagged);
    });
});

describe('#470 round 7 gate B: the player, his first placement (prepare → resolveSupport: no relocation there)', () => {
  for (const flagged of [true, false])
    it(`spawned at (0, 0.05, 0) over a 25 mm off-centre chip${flagged ? ': not grounded on it, nothing refreshed' : ' (twin): grounded'}`, () => {
      const r = rig({ x: 0, y: 0.05, z: 0 }, { level: flatLevel([{ id: 8201, box: box3(0.11, 0, 0.06, 0.27, 0.025, 0.22), material: 'stone', ...(flagged ? { slideTop: true } : {}) } as Solid]) });
      const m = r.p.body as unknown as { placed: boolean; grounded: boolean; airJumpAvailable: boolean; pos: Vec3; prepare(ph: unknown): void };
      Object.assign(m.pos, { x: 0, y: 0.05, z: 0 }); // (the rig already placed him once: put him back at the spawn)
      m.grounded = false;
      m.placed = false;
      m.airJumpAvailable = false;
      m.prepare(r.sim.physics);
      expect(m.grounded).toBe(!flagged);
      if (flagged) expect(m.airJumpAvailable).toBe(false);
    });
});

describe('#470 round 7 gate B: the Empress', () => {
  for (const flagged of [true, false])
    it(`breakCast on the floor over a chip${flagged ? ': not grounded on it' : ' (twin): grounded'}`, () => {
      const c = court({ playerAt: { x: 0, y: 0, z: -12 } });
      c.run(0.2);
      const e = c.empress as unknown as { pos: Vec3 };
      c.sim.physics.addSolid(chip(e.pos.x, e.pos.y, e.pos.z, flagged));
      priv(c.empress).breakCast(c.ctx());
      expect(priv(c.empress).grounded).toBe(!flagged);
    });
  for (const flagged of [true, false])
    it(`a descent whose column gets a chip on its COMPLETION tick${flagged ? ': no `land` on the cap (touchOk on the arrival tick), never at rest on it' : ' (twin): lands there'}`, () => {
      const c = court({ playerAt: { x: 0, y: 0, z: -12 } });
      c.run(0.2);
      const e = priv(c.empress) as unknown as Record<string, unknown> & { pos: Vec3; vel: Vec3 };
      const lands: Vec3[] = [];
      c.sim.events.on('land', (p) => { if (p.id === c.empress.id) lands.push(p.pos as Vec3); });
      // levitating 3 m over (6, −4), descending
      Object.assign(e, { pos: { x: 6, y: 3, z: -4 }, vel: { x: 0, y: 0, z: 0 }, baseY: 0, levH: 3, grounded: false, col: null, descAge: 0, committed: false, airGlide: false, stunOnLanding: false, glideTo: null });
      priv(c.empress).setAct('descend');
      let inserted = false;
      for (let i = 0; i < 240; i++) {
        if (!inserted && e.col && ((e.descT as number) + FIXED_DT) / EMPRESS.timing.descend >= 1 - 1e-9) {
          const col = e.col as Vec3;
          c.sim.physics.addSolid(chip(col.x, col.y, col.z, flagged));
          inserted = true;
        }
        c.step();
      }
      expect(inserted).toBe(true);
      const onIt = lands.filter((q) => onCap(c.sim.physics, q, ER, EH) || Math.hypot(q.x - 6, q.z + 4) < 1e-6).length;
      if (flagged) {
        expect(onIt).toBe(0);
        expect(restsOnCap(c.sim.physics, e.pos, e.vel, ER, EH)).toBe(false);
      } else expect(onIt).toBeGreaterThanOrEqual(1);
    }, 60_000);
});

describe('#470 round 7 gate B: the blades', () => {
  const house = (): Solid[] => [eSolid(box3(-4, 0, -3, 4, 3.6, 3), 'plaster'), { ...eSolid(box3(-4.6, 3.6, -3.6, 4.6, 4.1, 3.6), 'roof'), tag: 'roof' }];
  for (const flagged of [true, false])
    it(`a climb's mantle whose top gets a chip after it began${flagged ? ': aborted (never grounded up there), never at rest on the cap' : ' (twin): done on the roof'}`, () => {
      const w = enemiesSetup([eSpawn(900, eat(0, 0, -10), 0)], eat(0, 4.1, 0), enemiesFlat(house()));
      w.run(0.05);
      const n = w.ninjas[0];
      n.notice(w.ctx(), w.player.pos, 'group');
      let inserted = false;
      let groundedOnCap = false;
      let linkId: number | null = null;
      let sawRejected = false;
      for (let i = 0; i < 900; i++) {
        w.player.health.invuln = 5;
        w.step();
        const plan = priv(n).climb as unknown as { over: Vec3 } | null;
        if (!inserted && n.debug().action === 'mantle' && plan) {
          linkId = (priv(n).link as unknown as { id: number } | null)?.id ?? null;
          // (at the roof's top under the end pose — the mantle's feet ride 2 cm over it: a chip at the feet would stand
          //  inside the climbing body and knock it off)
          w.sim.physics.addSolid(chip(plan.over.x, w.sim.physics.groundHeight(plan.over.x, plan.over.z, plan.over.y + 0.1).y, plan.over.z, flagged, 0.0005, [0.15, 0.1]));
          inserted = true;
        }
        if (inserted && priv(n).grounded && onCap(w.sim.physics, n.pos, 0.35, 1.7)) groundedOnCap = true;
        if (linkId !== null && (priv(n).rejectedLinks as unknown as Map<number, number>).has(linkId)) sawRejected = true;
        if (inserted && i > 0 && n.debug().action !== 'mantle' && !flagged) break;
      }
      expect(inserted).toBe(true);
      expect(linkId).not.toBeNull();
      const rejected = sawRejected;
      if (flagged) {
        expect(rejected).toBe(true); // (aborted: the link was never done — no arrival on the cap)
        expect(groundedOnCap).toBe(false);
        expect(restsOnCap(w.sim.physics, n.pos, n.vel, 0.35, 1.7)).toBe(false);
      } else {
        expect(rejected).toBe(false);
        expect(n.pos.y).toBeGreaterThan(4.0);
      }
    }, 60_000);
});

describe('#470 round 7 gate B: the blades, a hop', () => {
  for (const flagged of [true, false])
    it(`a hop onto a 1 m block whose landing gets a chip after take-off${flagged ? ': aborted (never grounded on it), never at rest on the cap' : ' (twin): lands on the block'}`, () => {
      const w = enemiesSetup([eSpawn(900, eat(0, 0, -3), 0)], eat(0, 1, 5), enemiesFlat([eSolid(box3(-4, 0, 2, 4, 1, 8), 'stone')]));
      w.run(0.05);
      const n = w.ninjas[0];
      n.notice(w.ctx(), w.player.pos, 'group');
      let inserted = false;
      let groundedOnCap = false;
      let end: Vec3 | null = null;
      let hopId: number | null = null;
      let sawRejected = false;
      for (let i = 0; i < 400; i++) {
        w.player.health.invuln = 5;
        w.step();
        const link = priv(n).link as unknown as { end: Vec3; id: number } | null;
        if (!inserted && n.debug().action === 'hop' && link) {
          end = { ...link.end };
          hopId = link.id;
          w.sim.physics.addSolid(chip(end.x, w.sim.physics.groundHeight(end.x, end.z, end.y + 0.1).y, end.z, flagged, 0.0005, [0.15, 0.1]));
          inserted = true;
        }
        if (inserted && priv(n).grounded && onCap(w.sim.physics, n.pos, 0.35, 1.7)) groundedOnCap = true;
        if (hopId !== null && (priv(n).rejectedLinks as unknown as Map<number, number>).has(hopId)) sawRejected = true;
        if (inserted && !flagged && n.debug().action !== 'hop') break;
      }
      expect(inserted).toBe(true);
      const rejected = sawRejected;
      if (flagged) {
        expect(rejected).toBe(true); // (aborted: the hop was never done — no arrival on the cap)
        expect(groundedOnCap).toBe(false);
        expect(restsOnCap(w.sim.physics, n.pos, n.vel, 0.35, 1.7)).toBe(false);
      } else {
        expect(rejected).toBe(false);
        expect(n.pos.y).toBeGreaterThan(0.95);
      }
    }, 60_000);
});

describe('#470 round 7 gate C: "is it supported" answers false over a cap', () => {
  for (const flagged of [true, false])
    it(`the blades' staticSupport${flagged ? ': false over a chip under a settled blade' : ' (twin): true'}`, () => {
      const w = enemiesSetup([eSpawn(901, eat(0, 0, 0), 0)], eat(0, 0, 20), enemiesFlat([]));
      w.run(1);
      const n = w.ninjas[0];
      expect(priv(n).staticSupport(w.ctx())).toBe(true);
      w.sim.physics.addSolid(chip(n.pos.x, n.pos.y, n.pos.z, flagged));
      expect(priv(n).staticSupport(w.ctx())).toBe(!flagged);
    });
  for (const flagged of [true, false])
    it(`steer's safeFooting${flagged ? ': false over a chip' : ' (twin): true'}`, () => {
      const r = rig({ x: 20, y: 0, z: 20 }, { level: flatLevel([chip(0, 0, 0, flagged)]) });
      expect(safeFooting(r.sim.physics, { x: 0, y: 0, z: -1 }, 0, 0)).toBe(!flagged);
    });
});

describe('#470 round 7 gate B GROUP: a body put on an OPEN flagged cap (a teleport, a blink, an appear) by a class that runs physics every tick is shed, never left at rest on it', () => {
  const CAP = (): Solid => ({ id: 8001, box: box3(-0.6, 0, -0.6, 0.6, 0.8, 0.6), material: 'stone', slideTop: true }) as Solid;
  const kinds: [string, Partial<EnemySpawn>, unknown][] = [
    ['blade', { kind: 'ninja', class: 'blade' }, createNinja],
    ['archer', { kind: 'ninja', class: 'archer' }, createArcher],
    ['bandit', { kind: 'ninja', class: 'bandit' }, createBandit],
    ['heavy', { kind: 'ninja', class: 'heavy' }, createHeavy],
    ['phantom', { kind: 'ninja', class: 'phantom' }, createPhantom],
    ['the master', { kind: 'shogun', boss: 'shogun' }, createShogunMaster],
    ['the Empress', { kind: 'shogun', boss: 'dragonEmpress' }, createDragonEmpress],
    ['the Ronin', { kind: 'shogun', boss: 'hollowRonin' }, createHollowRonin],
    ['the King', { kind: 'shogun', boss: 'banditKing' }, createBanditKing],
  ];
  for (const [name, sp, make] of kinds)
    it(name, () => {
      const r = rig({ x: 25, y: 0, z: 25 }, { level: flatLevel([CAP()]) });
      const kit = createCombatKit();
      const e = (make as (s: EnemySpawn, l: unknown, d: unknown) => { pos: Vec3; vel: Vec3 })({ id: 70, pos: { x: 0, y: 0, z: -4 }, yaw: 0, groupId: 9, ...sp } as EnemySpawn, r.sim.level, { shuriken: kit.shuriken });
      r.sim.add(e as never);
      r.run(10);
      Object.assign(e.pos, { x: 0.1, y: 0.801, z: 0.05 }); // (teleported onto the cap's top)
      Object.assign(e.vel, { x: 0, y: 0, z: 0 });
      r.run(60);
      expect(restsOnCap(r.sim.physics, e.pos, e.vel, 0.35, 1.7)).toBe(false);
      expect(e.pos.y < 0.5 || Math.abs(e.pos.x) > 0.6 || Math.abs(e.pos.z) > 0.6).toBe(true);
    }, 60_000);
  it('the player', () => {
    const r = rig({ x: 0, y: 0, z: -4 }, { level: flatLevel([CAP()]) });
    r.run(10);
    Object.assign(r.p.body.pos, { x: 0.1, y: 0.801, z: 0.05 });
    Object.assign(r.p.body.vel, { x: 0, y: 0, z: 0 });
    r.p.body.grounded = true;
    r.run(60);
    expect(restsOnCap(r.sim.physics, r.p.pos, r.p.vel, BODY_R, STAND_HEIGHT)).toBe(false);
  });
});
