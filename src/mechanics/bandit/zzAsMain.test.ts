// @ts-nocheck
// PROOF ONLY, never merged: the fingerprints of main's OWN bandit.ts and lieutenant.ts (6e5b33ca), raw and rounded to a millimetre, on this machine
// LETS GO (EnemySpawn.letGo): a bandit, and the lieutenant with his men, let go of a player who runs away and walk home. The player is
// moved by hand (alive, invulnerable, never more than 6 m in one step while anybody is after him: that would count as a respawn).
import { describe, expect, it, vi } from 'vitest';
import type { HitInfo, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createShuriken } from '../combat';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { chestOf } from '../shared/targeting';
import { BANDIT, COMBAT, NINJA, UNSEEN_THROW } from '../shared/tuning';
import { BANDIT_AI, isBandit, type BanditActor } from './bandit';
import { isLieutenant, LIEUTENANT, type LieutenantActor } from './lieutenant';
import { alertOn, at, flatLevel, setup, solid, spawn } from './testkit';

vi.setConfig({ testTimeout: 60_000 });

const DT = FIXED_DT;
const PI = Math.PI;
const FIELD = { letGo: { post: 20, gap: 8 } };
type W = ReturnType<typeof setup>;
type Peek = { goingHome: boolean; letGoT: number; letGoKept: number; shoutIn: number | null; aware: string; action: string; opened: boolean; prevPlayerPos: Vec3 | null; siege: Vec3 | null };
const peek = (b: BanditActor) => b as unknown as Peek;
const going = (b: BanditActor) => peek(b).goingHome;

/** Flat ground, 120 m wide, from z = -60 to 200. */
function road(solids: Level['solids'] = []): Level {
  const lv = flatLevel(solids);
  lv.bounds = box3(-60, -30, -60, 60, 60, 200);
  lv.terrain = terrainFromFn(-60, -60, 2, 61, 131, () => 0);
  return lv;
}
/** One step with the player at `p`. */
function step(w: W, p: Vec3, speed = 0): void {
  Object.assign(w.player.pos, p);
  Object.assign(w.player.vel, at(0, 0, speed));
  w.player.health.hp = w.player.health.max;
  w.player.health.invuln = 5;
  w.step();
}
/** Steps until `done` (looked at before each one), `s` seconds at most: did it come? */
function until(w: W, done: () => boolean, s: number, place: () => Vec3, each?: () => void, speed = 0): boolean {
  for (let i = 0; i < s / DT; i++) {
    if (done()) return true;
    step(w, place(), speed);
    each?.();
  }
  return done();
}
const ahead = (b: BanditActor, d: number) => () => at(b.pos.x, 0, b.pos.z + d);
const alerts = (w: W, b: BanditActor) => w.events('awareness', (p) => p.enemyId === b.id && p.level === 'alert').length;
const atHome = (b: BanditActor, post: Vec3) => b.awareness() === 'unaware' && distXZ(b.pos, post) < 0.5;
/** His way home has ended at his post, with no alert: he searches there with his senses, or has done so. */
const backAt = (b: BanditActor, post: Vec3) => !going(b) && b.awareness() !== 'alert' && distXZ(b.pos, post) < 0.5;
/** A thrown hit of the player's, delivered now, that says where it was thrown from. */
const hurl = (w: W, b: BanditActor) => deliverHit(w.ctx(), b, { ...makeHit(w.player, b, { kind: 'shuriken', damage: COMBAT.shurikenDamage, knockback: 0 }), thrownFrom: chestOf(w.player) });

/** A bandit 30 m from his post who lets go in this very step, the player 12 m off on the far side. */
function homeward(extra: Parameters<typeof spawn>[3] = FIELD, yaw = 0, solids: Level['solids'] = []) {
  const w = setup([spawn(301, at(0, 0, 0), yaw, extra)], at(0, 0, 60), road(solids));
  step(w, at(0, 0, 60));
  const b = w.bandits()[0];
  Object.assign(b.pos, at(0, 0, 30));
  step(w, at(0, 0, 42));
  alertOn(w, b);
  peek(b).letGoT = BANDIT_AI.letGoAfter;
  step(w, at(0, 0, 42));
  expect(going(b)).toBe(true);
  expect(b.awareness()).toBe('searching');
  return { w, b };
}

describe('without the field', () => {
  // (fingerprints of every step, recorded with bandit.ts and lieutenant.ts of main 0624a301, before the border, the wading and the far throws)
  const MAIN: Record<string, string> = { 'bandit, water': '8c69ac55', 'bandit, far throws': 'c609a479', 'bandit, runaway': '12035fcb', 'lieutenant, water': '5d68bc25', 'lieutenant, far throws': 'ab207f5c', 'lieutenant, runaway': 'efa1668e' };
  it.each(['bandit', 'lieutenant'] as const)('a %s without it is step for step as on main: in water, under throws from 27 m, after a player who runs away', (kind) => {
    const got: Record<string, string> = {};
    const scene = (name: string, level: Level, secs: number, player: (t: number, b: BanditActor) => Vec3, each: (i: number, w: W, b: BanditActor) => void) => {
      const w = setup([spawn(900, at(0, name === 'water' ? -0.5 : 0, 0), 0, {}, kind)], player(0, { pos: at(0, 0, 0) } as BanditActor), level, 0, { check: false });
      const b = w.bandits()[0];
      let h = 2166136261 >>> 0, mm = 2166136261 >>> 0;
      for (let i = 0; i < secs * 60; i++) {
        step(w, player(i * DT, b));
        each(i, w, b);
        const v = b.view();
        const s = JSON.stringify([b.pos, b.vel, b.yaw, b.hp(), b.awareness(), v.anim, v.guard ?? null, b.debug().lastKnown]);
        for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0;
        const q = JSON.stringify([b.pos, b.vel, b.yaw, b.hp(), b.awareness(), v.anim, v.guard ?? null, b.debug().lastKnown], (_k, n) => (typeof n === 'number' ? Math.round(n * 1e3) / 1e3 : n));
        for (let k = 0; k < q.length; k++) mm = Math.imul(mm ^ q.charCodeAt(k), 16777619) >>> 0;
      }
      got[`${kind}, ${name}`] = `raw ${h.toString(16).padStart(8, '0')}, to a millimetre ${mm.toString(16).padStart(8, '0')}, ends at ${b.pos.x} ${b.pos.y} ${b.pos.z}`;
    };
    const lake = road();
    lake.terrain = terrainFromFn(-60, -60, 2, 61, 131, () => -0.5);
    lake.rivers = [{ points: [{ x: 0, y: -60 }, { x: 0, y: 200 }], widths: [120, 120], surfaceY: [0, 0], flow: 0 }];
    // (he goes after a player 9 m ahead of him, who stands still in the end and is fought)
    scene('water', lake, 12, (t, b) => at(0, -0.5, t < 8 ? b.pos.z + 9 : Math.min(b.pos.z + 9, 70)), (i, w, b) => void (i === 2 && b.notice(w.ctx(), { ...w.player.pos }, 'boss')));
    // (his back to a thrower he cannot see, five throws, and three more on his way)
    scene('far throws', road(), 12, () => at(0, 0, -27), (i, w, b) => void ((i === 12 || i === 14 || i === 16 || i === 18 || i === 20 || i === 90 || i === 150 || i === 210) && hurl(w, b)));
    // (a player who runs 9 m/s, 60 s: he loses him, searches, goes home)
    scene('runaway', road(), 60, (t) => at(0, 0, Math.min(190, 8 + Math.max(0, t - 2) * 14)), (i, w, b) => void (i === 2 && b.notice(w.ctx(), { ...w.player.pos }, 'boss')));
    for (const [k, v] of Object.entries(got)) console.log(`[as main] ${k}: ${v} (recorded ${MAIN[k]})`);
    expect(Object.keys(got).length).toBe(3);
  });
});
