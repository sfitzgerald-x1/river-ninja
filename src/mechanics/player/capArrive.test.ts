// #470 round 7: Sol's four, each reproduced as Sol did it (the flagged chip inserted on the completion tick or after
// take-off, under the cached destination) and each with its unflagged twin. Gate B (ARRIVE): a body arriving on a cap by
// its own logic is not grounded, emits no `land`, takes no "landed" transition and deals no landing strike; the shared
// exit takes it, and it is never left AT REST on the cap. Gate C (SUPPORT): "is it supported" answers false over a cap.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { createBandit } from '../bandit';
import { KING_H, KING_R } from '../bandit/king';
import { at, flatLevel as banditFlat } from '../bandit/testkit';
import { setupReal as kingWorld } from '../bandit/kingkit';
import { createCombatKit } from '../combat/kit';
import { court } from '../empress/testkit';
import { H as EH, R as ER } from '../empress/empress';
import { isPhantom } from '../phantom';
import { H as PH_H, landingPoseFree, R as PH_R } from '../phantom/appear';
import { flatLevel as phantomFlat, setupReal as phantomWorld, spawn as phantomSpawn } from '../phantom/testkit';
import { onCap } from '../shared/kinematics';
import { flatLevel } from './kickkit';
import { BODY_R, STAND_HEIGHT } from './motor';
import { rig } from './testkit';

type Fn = (...a: unknown[]) => unknown;
const priv = (o: unknown) => o as Record<string, Fn> & Record<string, unknown>;
let nid = 7900;
/** A 0.08 m chip, `h` tall, its top `h` above `y`, centred `off` from (x, z) — flagged or not. */
const chip = (x: number, y: number, z: number, h: number, flagged: boolean, off: [number, number] = [0.2, 0.15]): Solid =>
  ({ id: nid++, box: box3(x + off[0] - 0.04, y - 0.01, z + off[1] - 0.04, x + off[0] + 0.04, y + h, z + off[1] + 0.04), material: 'stone', ...(flagged ? { slideTop: true } : {}) }) as Solid;
/** At rest on a cap: on one by the shared probe, and not moving. */
const restsOnCap = (ph: PhysicsWorld, p: Vec3, v: Vec3, r: number, h: number) => onCap(ph, p, r, h) && Math.hypot(v.x, v.y, v.z) < 0.05;

describe("#470 round 7, Sol's (1): Motor.reset never LEAVES him at a pose on a cap", () => {
  for (const flagged of [true, false])
    it(`reset at (0, 0.05, 0) over the 25 mm off-centre chip${flagged ? ': relocated off it' : ' (unflagged twin): left where asked'}`, () => {
      const r = rig({ x: 20, y: 0, z: 20 }, { level: flatLevel([{ id: 7801, box: box3(0.11, 0, 0.06, 0.27, 0.025, 0.22), material: 'stone', ...(flagged ? { slideTop: true } : {}) } as Solid]) });
      r.p.body.reset({ x: 0, y: 0.05, z: 0 }, r.sim.physics, 0);
      if (flagged) {
        expect(onCap(r.sim.physics, r.p.body.pos, BODY_R, STAND_HEIGHT)).toBe(false);
        r.run(60);
        expect(restsOnCap(r.sim.physics, r.p.pos, r.p.vel, BODY_R, STAND_HEIGHT)).toBe(false);
      } else expect([r.p.body.pos.x, r.p.body.pos.y, r.p.body.pos.z]).toEqual([0, 0.05, 0]);
    });
});

describe("#470 round 7, Sol's (2): the mantle's completion and unwedgeTarget", () => {
  for (const flagged of [true, false])
    it(`a mantle onto a 1.6 m terrace, a 0.5 mm off-centre chip inserted on the COMPLETION tick under its end${flagged ? ': not grounded on it, never at rest on it' : ' (twin): grounded there'}`, () => {
      const wall = { id: 7802, material: 'stone', box: box3(-5, 0, 2, 5, 1.6, 20) } as Solid;
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([wall]) });
      let inserted = false;
      let after: { grounded: boolean; pos: Vec3 } | null = null;
      for (let i = 0; i < 150 && !after; i++) {
        const m = priv(r.p.body);
        if (!inserted && r.p.body.mode === 'mantle' && (m.modeTime as unknown as number) + FIXED_DT >= (m.mantleDur as unknown as number) - 1e-9) {
          const path = m.mantlePath as unknown as Vec3[];
          const to = path[path.length - 1];
          // (at the terrace's top under the end pose — the feet ride 1 cm over it during the mantle: a chip at the feet
          //  would stand inside his body and abort the mantle)
          r.sim.physics.addSolid(chip(to.x, r.sim.physics.groundHeight(to.x, to.z, to.y + 0.1).y, to.z, 0.0005, flagged));
          inserted = true;
          r.step({ yaw: 0, down: ['forward'] });
          after = { grounded: r.p.body.grounded, pos: { ...r.p.pos } };
          break;
        }
        r.step({ yaw: 0, down: ['forward'] });
      }
      expect(inserted).toBe(true);
      if (flagged) {
        expect(after!.grounded).toBe(false);
        r.run(60);
        expect(restsOnCap(r.sim.physics, r.p.pos, r.p.vel, BODY_R, STAND_HEIGHT)).toBe(false);
      } else expect(after!.grounded).toBe(true);
    });
  for (const flagged of [true, false])
    it(`unwedgeTarget with a 1 mm chip at the cached target (1, 0.002, 0)${flagged ? ': not that pose' : ' (twin): that pose'}`, () => {
      const r = rig({ x: 0, y: 0, z: 0 }, { level: flatLevel([{ id: 7803, box: box3(0.96, 0, -0.04, 1.04, 0.001, 0.04), material: 'stone', ...(flagged ? { slideTop: true } : {}) } as Solid]) });
      r.run(5);
      const v = r.p.body.unwedgeTarget({ x: 1, y: 0.002, z: 0 });
      if (flagged) expect(v === null || !onCap(r.sim.physics, v, BODY_R, STAND_HEIGHT)).toBe(true);
      else expect(v && Math.hypot(v.x - 1, v.z)).toBeLessThan(1e-6);
    });
});

describe("#470 round 7, Sol's (3): scripted enemy landings — a 0.5 mm chip inserted under the destination after take-off", () => {
  for (const flagged of [true, false])
    it(`the Bandit King's chop leap${flagged ? ': no `land`, no chop strike, never at rest on the cap' : ' (twin): lands and strikes'}`, () => {
      const w = kingWorld([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 0), yaw: 0, groupId: 9 } as EnemySpawn], at(0, 0, 30), banditFlat(), 0, { henchmen: false, autoRespawn: false });
      const k = w.king();
      const log: { type: string; p: Record<string, unknown> }[] = [];
      for (const type of ['land', 'hit', 'groundTell', 'groundTellLit', 'groundTellEnd', 'groundTellCancel'] as const) (w.sim.events.on as (t: string, f: (p: Record<string, unknown>) => void) => void)(type, (p) => log.push({ type, p }));
      w.step();
      k.notice(w.ctx(), w.player.pos, 'hit');
      priv(k).beginLeap(w.ctx(), at(0, 0, 8));
      const b = priv(k).leapTo as unknown as Vec3;
      expect(b).toBeTruthy();
      w.step(); // (airborne)
      w.sim.physics.addSolid(chip(b.x, b.y, b.z, 0.0005, flagged));
      const tellId = log.find((e) => e.type === 'groundTell' && e.p.ownerId === k.id)?.p.tellId;
      expect(tellId).toBeDefined();
      const states: string[] = [];
      for (let i = 0; i < 150; i++) {
        Object.assign(w.player.pos, { x: b.x + 2.2, y: 0.001, z: b.z }); // (inside the chop's ring)
        w.player.health.hp = w.player.health.max;
        w.step();
        states.push(priv(k).state as unknown as string);
      }
      const ofTell = (type: string) => log.filter((e) => e.type === type && e.p.tellId === tellId).length;
      const lands = log.filter((e) => e.type === 'land' && e.p.id === k.id).length;
      const hits = log.filter((e) => e.type === 'hit' && e.p.attackerId === k.id && e.p.targetId === w.player.id).length;
      if (flagged) {
        expect(lands).toBe(0);
        expect(hits).toBe(0);
        // its tell: called off EXACTLY once, never lit, never ended (kingtells' shape for a leap that ends another way)
        expect(ofTell('groundTellCancel')).toBe(1);
        expect(ofTell('groundTellLit')).toBe(0);
        expect(ofTell('groundTellEnd')).toBe(0);
        // after it: his chop's recover, then back to his ordinary pick, no tell left open
        const firstAfter = states.findIndex((st) => st !== 'leap');
        expect(states[firstAfter]).toBe('recover');
        expect(states.slice(firstAfter).some((st) => st !== 'recover' && st !== 'leap')).toBe(true);
        expect(priv(k).chopTell).toBeNull();
        expect(restsOnCap(w.sim.physics, k.pos, k.vel, KING_R, KING_H)).toBe(false);
      } else {
        expect(lands).toBeGreaterThan(0);
        expect(hits).toBeGreaterThan(0);
      }
    }, 60_000);
  for (const flagged of [true, false])
    it(`the Bandit King's HOP down off a perch toward his post${flagged ? ': no `land`, no tell published, on to `return`, never at rest on the cap' : ' (twin): lands'}`, () => {
      const w = kingWorld([{ id: 901, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 0), yaw: 0, groupId: 9 } as EnemySpawn], at(0, 0, 30), banditFlat(), 0, { henchmen: false, autoRespawn: false });
      const k = w.king();
      const log: { type: string; p: Record<string, unknown> }[] = [];
      for (const type of ['land', 'hit', 'groundTell', 'groundTellLit', 'groundTellEnd', 'groundTellCancel'] as const) (w.sim.events.on as (t: string, f: (p: Record<string, unknown>) => void) => void)(type, (p) => log.push({ type, p }));
      w.step();
      // the hop as walkHome starts it (no tell; a leap flagged `hop`), from where he stands to 4 m on
      const to = at(0, 0, 4);
      Object.assign(k as unknown as Record<string, unknown>, { hop: true, leapFrom: { ...k.pos }, leapTo: { ...to } });
      priv(k).setState('leap', 0.5);
      w.step(); // (airborne)
      w.sim.physics.addSolid(chip(to.x, to.y, to.z, 0.0005, flagged));
      const states: string[] = [];
      for (let i = 0; i < 90; i++) { w.step(); states.push(priv(k).state as unknown as string); }
      const lands = log.filter((e) => e.type === 'land' && e.p.id === k.id).length;
      const tells = log.filter((e) => e.type.startsWith('groundTell') && e.p.ownerId === k.id).length;
      expect(tells).toBe(0); // (a hop publishes no tell, flagged or not)
      if (flagged) {
        expect(lands).toBe(0);
        expect(states[states.findIndex((st) => st !== 'leap')]).toBe('return');
        expect(priv(k).chopTell).toBeNull();
        expect(restsOnCap(w.sim.physics, k.pos, k.vel, KING_R, KING_H)).toBe(false);
      } else expect(lands).toBe(1);
    }, 60_000);
  for (const flagged of [true, false])
    it(`a henchman's vault${flagged ? ': no `land`, never at rest on the cap' : ' (twin): lands'}`, () => {
      const r = rig({ x: 0, y: 0, z: 20 }, { level: flatLevel([]) });
      const kit = createCombatKit();
      const bd = createBandit({ id: 61, kind: 'ninja', class: 'bandit', pos: { x: 0, y: 0, z: 0 }, yaw: 0, groupId: 9 } as EnemySpawn, r.sim.level, { shuriken: kit.shuriken });
      r.sim.add(bd);
      r.run(30);
      const lands: unknown[] = [];
      r.sim.events.on('land', (p) => { if (p.id === bd.id) lands.push(p); });
      const tells: unknown[] = [];
      for (const type of ['groundTell', 'groundTellLit', 'groundTellEnd', 'groundTellCancel'] as const) r.sim.events.on(type, (p) => { if ((p as { ownerId?: number }).ownerId === bd.id) tells.push(p); });
      const to = { x: 0, y: 0, z: 3 };
      priv(bd).vaultIn(r.sim.context(emptyInput(), FIXED_DT), { ...bd.pos }, to, 0.8, { x: 0, y: 0, z: 20 });
      r.run(2);
      const dest = (priv(bd).vaultTo as unknown as Vec3) ?? to;
      r.sim.physics.addSolid(chip(dest.x, dest.y, dest.z, 0.0005, flagged));
      r.run(150);
      expect(tells.length).toBe(0); // (a vault publishes no tell: nothing to settle when it is refused)
      if (flagged) {
        expect(lands.length).toBe(0);
        expect(restsOnCap(r.sim.physics, bd.pos, bd.vel, 0.35, 1.7)).toBe(false);
      } else expect(lands.length).toBe(1);
    }, 60_000);
  for (const flagged of [true, false])
    it(`the Dragon Empress's hop onto her pillar${flagged ? ': no `land`, never at rest on the cap' : ' (twin): lands on it'}`, () => {
      const c = court({ playerAt: { x: 0, y: 0, z: -12 } });
      c.step();
      const lands: unknown[] = [];
      c.sim.events.on('land', (p) => { if (p.id === c.empress.id) lands.push(p); });
      const tells: unknown[] = [];
      for (const type of ['groundTell', 'groundTellLit', 'groundTellEnd', 'groundTellCancel'] as const) c.sim.events.on(type, (p) => { if ((p as { ownerId?: number }).ownerId === c.empress.id) tells.push(p); });
      const to = { x: -4, y: 3, z: 10 };
      expect(priv(c.empress).startHop(to)).toBe(true);
      c.step();
      c.sim.physics.addSolid(chip(to.x, to.y, to.z, 0.0005, flagged));
      c.run(3);
      expect(tells.length).toBe(0); // (a hop publishes no tell: nothing to settle when it is refused)
      if (flagged) {
        expect(lands.length).toBe(0);
        expect(restsOnCap(c.sim.physics, c.empress.pos, c.empress.vel, ER, EH)).toBe(false);
      } else expect(lands.length).toBe(1);
    }, 60_000);
  for (const flagged of [true, false])
    it(`the phantom's leap: the landing pose check${flagged ? ' refuses it, no cut lands, never at rest on the cap' : ' (twin): accepts it'}`, () => {
      const w = phantomWorld([phantomSpawn(1, { x: 0, y: 0, z: 0 }, 0)], { x: 0, y: 0, z: 6 }, phantomFlat());
      const ph = w.sim.actors.find((a) => isPhantom(a))!;
      const hits: unknown[] = [];
      w.sim.events.on('hit', (p) => { if (p.attackerId === ph.id && p.targetId === w.player.id) hits.push(p); });
      const lands: unknown[] = [];
      w.sim.events.on('land', (p) => { if (p.id === ph.id) lands.push(p); });
      w.sim.step(emptyInput(), FIXED_DT);
      const ctx = w.sim.context(emptyInput(), FIXED_DT);
      priv(ph).startLeap(ctx, { ...w.player.pos });
      const to = priv(ph).leapTo as unknown as Vec3;
      w.sim.step(emptyInput(), FIXED_DT);
      w.sim.physics.addSolid(chip(to.x, to.y, to.z, 0.0005, flagged));
      expect(landingPoseFree(w.sim.context(emptyInput(), FIXED_DT), to, [ph])).toBe(!flagged);
      let aimed = 0;
      for (let i = 0; i < 180; i++) {
        w.sim.step(emptyInput(), FIXED_DT);
        if ((ph as unknown as { view(): { strikeAim?: unknown } }).view().strikeAim) aimed++;
      }
      if (flagged) {
        expect(hits.length).toBe(0);
        expect(lands.length).toBe(0);
        expect(aimed).toBe(0); // (no cut drawn from the blocked landing, on that tick or after)
        expect(restsOnCap(w.sim.physics, ph.pos, ph.vel, PH_R, PH_H)).toBe(false);
      }
    }, 60_000);
});

describe("#470 round 7, Sol's (4): the bandit's holdSupport and staticSupport over a static chip under a settled bandit", () => {
  for (const flagged of [true, false])
    it(`${flagged ? 'false over a flagged 0.5 mm chip under its footprint' : '(twin) unflagged: unchanged'}`, () => {
      const r = rig({ x: 0, y: 0, z: 20 }, { level: flatLevel([]) });
      const kit = createCombatKit();
      const bd = createBandit({ id: 62, kind: 'ninja', class: 'bandit', pos: { x: 0, y: 0, z: 0 }, yaw: 0, groupId: 9 } as EnemySpawn, r.sim.level, { shuriken: kit.shuriken });
      r.sim.add(bd);
      r.run(60);
      const ctx = () => r.sim.context(emptyInput(), FIXED_DT);
      const hold0 = priv(bd).holdSupport(ctx()), stat0 = priv(bd).staticSupport(ctx());
      expect(hold0).toBe(true);
      expect(stat0).toBe(true);
      r.sim.physics.addSolid(chip(bd.pos.x, bd.pos.y, bd.pos.z, 0.0005, flagged));
      expect(priv(bd).holdSupport(ctx())).toBe(!flagged);
      expect(priv(bd).staticSupport(ctx())).toBe(!flagged);
    });
});
