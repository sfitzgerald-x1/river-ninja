// K-RESUME.1 — the K-RESUME review's two blockers and its hardening note, pinned from the reviewer's probes
// (f15993bd, rn-kresume-8OW1NZ): an ambush springs only on a LIVING player's ENTRY; a late `retire` of a replaced
// instance never touches the fresh encounter; a fallen King keeps his id. Real player (autoRespawn off) + real kit.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { CAMP, campLevel, kingSpawn } from './arena';
import { createBanditActor } from './bandit';
import { KING_OF_SQUAD } from './common';
import { makeBanditKing } from './king';
import { at, setupReal, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

type W = ReturnType<typeof setupReal>;
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const NODE_ENV = env.NODE_ENV;
afterEach(() => {
  env.NODE_ENV = NODE_ENV;
});
const deps = () => ({ shuriken: createCombatKit().shuriken });
const hit = (w: W, t: Actor, damage = 10000) => deliverHit(w.ctx(), t, makeHit(w.player, t, { kind: 'swipe', damage, knockback: 0 }));
function killPlayer(w: W, by: Actor): void {
  for (let i = 0; i < 120 && w.player.alive(); i++) {
    deliverHit(w.ctx(), w.player, makeHit(by, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 }));
    if (w.player.alive()) w.step();
  }
  expect(w.player.alive()).toBe(false);
}
const guards = () => [0, 1, 2].map((i) => spawn(650 + i, at(2 + i * 1.5, 0, 7), Math.PI, { groupId: CAMP.groupId, rest: 'sit' }));
const plain = () => ({ ...campLevel(), bounds: box3(-200, -30, -200, 200, 60, 200), terrain: terrainFromFn(-200, -200, 1, 401, 401, () => 0) });
const ROAD = { goal: at(-40, 0, -40), outside: at(-40, 0, -48), group: 77 };
const roadSpecs = (first = 710) => [-5, 5].map((x, i) => spawn(first + i, at(ROAD.goal.x + x, 0, ROAD.goal.z + 4), 0, { groupId: ROAD.group, ambush: { at: ROAD.goal, radius: 2.5 } }));
const drive = scriptedInput(['forward', 'sprint'], [], [], 0);

describe('K-RESUME.1 B1: a road ambush springs only on a LIVING player entering its trigger', () => {
  it('(a) resumed STANDING INSIDE a re-armed trigger: no ambush while he stands there; he leaves and re-enters → exactly one', () => {
    const w = setupReal(roadSpecs(), ROAD.outside, plain(), 0, { autoRespawn: false });
    for (let n = 0; n < 300 && w.events('ambush').length === 0; n++) w.step(drive);
    expect(w.events('ambush')).toHaveLength(1);
    w.run(2);
    killPlayer(w, w.bandits()[0]);
    w.run(12);
    expect(w.bandits().every((b) => b.isLurking())).toBe(true);
    w.player.respawn(ROAD.goal, w.ctx());
    const n0 = w.events('ambush').length;
    w.run(1.5);
    expect(w.events('ambush').length - n0).toBe(0);
    Object.assign(w.player.pos, ROAD.outside);
    w.step();
    const n1 = w.events('ambush').length;
    for (let n = 0; n < 150 && w.events('ambush').length === n1; n++) w.step(drive);
    expect(w.events('ambush').length - n0).toBe(1);
  });

  it('two ordinary death / re-entry cycles each re-arm ONE ambush (resumed outside)', () => {
    const w = setupReal(roadSpecs(720), ROAD.outside, plain(), 0, { autoRespawn: false });
    const enter = () => {
      const n = w.events('ambush').length;
      for (let t = 0; t < 200 && w.events('ambush').length === n; t++) w.step(drive);
      expect(w.events('ambush')).toHaveLength(n + 1);
    };
    enter();
    for (let round = 0; round < 2; round++) {
      w.run(1.5);
      killPlayer(w, w.bandits()[0]);
      w.run(12);
      expect(w.bandits().every((b) => b.isLurking())).toBe(true);
      w.player.respawn(ROAD.outside, w.ctx());
      enter();
    }
    expect(w.events('ambush')).toHaveLength(3);
  });

  it('(b) a real shuriken already in flight when the player dies: the lurker takes its damage only — no ambush, no alert, still lying in wait', () => {
    const s = spawn(710, at(-45, 0, -36), 0, { groupId: ROAD.group, ambush: { at: ROAD.goal, radius: 2.5 } });
    const w = setupReal([s], at(-45, 0, -44), plain(), 0, { autoRespawn: false });
    w.step();
    const b = w.bandits()[0];
    expect(b.isLurking()).toBe(true);
    throwShuriken(w.ctx(), deps().shuriken, { ownerId: w.player.id, faction: 'player', pos: { ...w.player.pos, y: 1.05 }, vel: at(0, 0, 24), damage: 5, gravity: 0, hitKind: 'shuriken' });
    killPlayer(w, b);
    const t = w.sim.time;
    w.run(2);
    const hits = w.events('hit', (p) => p.targetId === b.id).filter((e) => e.time > t - 1e-9);
    expect(hits.length).toBe(1);
    expect(b.hp()).toBeLessThan(b.maxHp());
    expect(w.events('ambush')).toHaveLength(0);
    expect(b.awareness()).toBe('unaware');
    expect(b.isLurking()).toBe(true);
  });

  it('(b) the same late shuriken at a SEATED henchman: damage only (still seated, unaware); at the KING: cut (no damage, no engagement, no alert)', () => {
    // the three henchmen seated at the fire; the player outside the palisade, unseen
    const sitters = [0, 1, 2].map((i) => spawn(650 + i, at(CAMP.fire.x - 1.5 + i * 1.5, 0, CAMP.fire.z + 1.6), Math.PI, { groupId: CAMP.groupId, rest: 'sit' }));
    const w = setupReal([kingSpawn(), ...sitters], at(0, 0, -40), campLevel(), 0, { autoRespawn: false });
    w.run(0.3);
    const k = w.king();
    const sitter = w.bandits().find((b) => b.isSeated() && b.awareness() === 'unaware')!;
    expect(sitter).toBeDefined();
    killPlayer(w, k);
    const t = w.sim.time;
    // the late shuriken (thrown before the death) lands now — delivered through the shared hit path
    const late = (target: Actor) => deliverHit(w.ctx(), target, makeHit(w.player, target, { kind: 'shuriken', damage: 5, knockback: 0 }));
    const rs = late(sitter);
    const rk = late(k);
    w.run(2);
    expect(rs.applied).toBe(true);
    expect(sitter.hp()).toBe(sitter.maxHp() - 5);
    expect(sitter.isSeated()).toBe(true);
    expect(sitter.awareness()).toBe('unaware');
    expect(rk.applied).toBe(false);
    expect(k.hp()).toBe(k.maxHp());
    expect(w.events('bossEngaged').filter((e) => e.time > t - 1e-9)).toHaveLength(0);
    expect(k.awareness()).toBe('unaware');
    for (const b of w.bandits()) expect(b.awareness()).toBe('unaware');
  });
});

describe('K-RESUME.1 B2: a LATE retire of a replaced instance never touches the fresh encounter', () => {
  it('the old King retired AFTER a fresh King took over (and engaged): no bossDisengaged, the gate stays shut, the fresh fight runs 600 / 600 ticks', () => {
    const w = setupReal([kingSpawn(), ...guards()], at(4, 0, 1), campLevel(), 0, { autoRespawn: false });
    w.run(0.2);
    const old = w.king();
    const oldGuards = w.bandits();
    old.notice(w.ctx(), w.player.pos, 'hit');
    w.step();
    expect(w.gates.isClosed(CAMP.fortId)).toBe(true);
    for (const a of [old, ...oldGuards]) w.sim.actors.splice(w.sim.actors.indexOf(a), 1);
    const fresh = makeBanditKing(kingSpawn(), w.sim.level, deps(), { henchmen: true });
    const freshGuards = guards().map((s) => createBanditActor(s, w.sim.level, deps()));
    for (const a of [fresh, ...freshGuards]) w.sim.add(a);
    w.step();
    fresh.notice(w.ctx(), w.player.pos, 'hit');
    w.step();
    const sq = squadFor(w.sim.physics, CAMP.groupId);
    const from = w.log.length;
    for (const a of [old, ...oldGuards]) a.retire(w.ctx());
    expect(w.log.slice(from).filter((e) => e.type === 'bossDisengaged')).toHaveLength(0);
    expect(KING_OF_SQUAD.get(sq)).toBe(fresh);
    for (const g of freshGuards) expect(sq.members.get(g.id)).toBe(g);
    let engaged = 0;
    for (let n = 0; n < 600; n++) {
      w.step(n % 40 === 0 ? scriptedInput([], ['dodge'], [], 0) : undefined);
      if (fresh.bossInfo().engaged) engaged++;
      expect(w.gates.isClosed(CAMP.fortId) || !fresh.bossInfo().engaged).toBe(true);
    }
    if (w.player.alive()) expect(engaged).toBe(600);
    else expect(engaged).toBeGreaterThan(0);
  });

  it("a late retire of an OLD road guard keeps the fresh group's ambush mark: one ambush, and a later spring emits none", () => {
    const s = spawn(710, at(-45, 0, -36), 0, { groupId: ROAD.group, ambush: { at: ROAD.goal, radius: 2.5 } });
    const w = setupReal([{ ...s, ambush: undefined }], ROAD.goal, plain(), 0, { autoRespawn: false });
    w.step();
    const old = w.bandits()[0];
    w.sim.actors.splice(w.sim.actors.indexOf(old), 1);
    const fresh = createBanditActor(s, w.sim.level, deps());
    w.sim.add(fresh);
    w.step();
    expect(fresh.isLurking()).toBe(false);
    expect(w.events('ambush')).toHaveLength(1);
    old.retire(w.ctx());
    fresh.springGroup(w.ctx());
    w.run(0.5);
    expect(w.events('ambush')).toHaveLength(1);
    expect(squadFor(w.sim.physics, ROAD.group).members.get(fresh.id)).toBe(fresh);
  });
});

describe('K-RESUME.1 hardening: a FALLEN King keeps his id reserved until he is retired or removed', () => {
  for (const mode of ['test', 'production'] as const)
    it(`${mode}: the same King id authored in two groups — the original falls, the other is touched before any sweep → inert, one bossDefeated`, () => {
      env.NODE_ENV = mode;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const w = setupReal([kingSpawn()], at(4, 0, 3.5), campLevel(), 0, { autoRespawn: false });
        w.step();
        const original = w.king();
        const pending = makeBanditKing({ ...kingSpawn(), groupId: CAMP.groupId + 1 }, w.sim.level, deps());
        w.sim.add(pending);
        expect(hit(w, original).killed).toBe(true);
        let threw = false;
        let second: { killed: boolean } | null = null;
        try {
          second = hit(w, pending);
        } catch (e) {
          threw = true;
          expect(String(e)).toMatch(/second live Bandit King/);
        }
        expect(threw).toBe(mode === 'test');
        if (second) expect(second.killed).toBe(false);
        expect(pending.alive()).toBe(false);
        expect(w.events('bossDefeated')).toHaveLength(1);
      } finally {
        warn.mockRestore();
      }
    });
});

// K-RESUME.2 — the K-RESUME.1 review's two road-ambush repros (f15993bd, rn-kresume1-9j77xM), pinned.
describe('K-RESUME.2: every re-armed road ambush needs a real exit, and every tick outside counts', () => {
  const forward = scriptedInput(['forward', 'sprint'], [], [], 0);
  const back = scriptedInput(['forward', 'sprint'], [], [], Math.PI);
  const walkUntil = (w: W, input: ReturnType<typeof scriptedInput>, done: () => boolean) => {
    for (let n = 0; n < 240 && !done(); n++) w.step(input);
    expect(done()).toBe(true);
  };

  it('the LAST SURVIVING lurker (found, never risen; its springer killed) does not rise on a stationary resume inside the trigger; he leaves and re-enters → exactly 1 ambush', () => {
    const goal = at(-40, 0, -40);
    const g = 80;
    const w = setupReal(
      [spawn(716, at(-38.5, 0, -40), 0, { groupId: g, ambush: { at: goal, radius: 2.5 } }), spawn(717, at(-45, 0, -36), 0, { groupId: g, ambush: { at: goal, radius: 2.5 } })],
      goal,
      plain(),
      0,
      { autoRespawn: false },
    );
    w.step();
    const [found, sprung] = w.bandits();
    expect(found.isLurking()).toBe(true);
    expect(sprung.isLurking()).toBe(false);
    expect(w.events('ambush')).toHaveLength(1);
    expect(hit(w, sprung).killed).toBe(true);
    killPlayer(w, found);
    w.run(2);
    // resumed inside the same trigger, > 3 m from the survivor (it no longer counts him as found); he stands still
    w.player.respawn(at(goal.x - 2, 0, goal.z), w.ctx());
    w.run(1.5);
    expect(found.isLurking()).toBe(true);
    expect(w.events('ambush')).toHaveLength(1);
    // out of the trigger, then back in
    walkUntil(w, back, () => w.player.pos.z <= goal.z - 3.5);
    walkUntil(w, forward, () => w.events('ambush').length === 2);
    w.run(0.5);
    expect(w.events('ambush')).toHaveLength(2);
    expect(found.isLurking()).toBe(false);
  });

  it('a 4.4 m excursion past the far edge — the guard discovering him on every tick outside — still counts as the exit: 1 ambush on return', () => {
    const goal = at(-40, 0, -40);
    const w = setupReal([spawn(715, at(-38.9, 0, -36.6), 0, { groupId: 79, ambush: { at: goal, radius: 2.5 } })], at(-40, 0, -48), plain(), 0, { autoRespawn: false });
    const b = w.bandits()[0];
    walkUntil(w, forward, () => w.events('ambush').length === 1);
    w.run(2);
    killPlayer(w, b);
    w.run(12);
    expect(b.isLurking()).toBe(true);
    w.player.respawn(goal, w.ctx());
    walkUntil(w, forward, () => w.player.pos.z >= goal.z + 4.25);
    expect(w.events('ambush')).toHaveLength(1);
    walkUntil(w, back, () => w.player.pos.z <= goal.z + 0.3);
    w.run(0.4);
    expect(w.player.pos.z).toBeGreaterThan(goal.z - 2.5); // never left on the near side
    expect(w.events('ambush')).toHaveLength(2);
  });

  it('resumed inside, he walks out through the FAR edge and back: 0 ambushes on the way out, 1 on the return', () => {
    const goal = at(-40, 0, -40);
    const w = setupReal([spawn(714, at(-45, 0, -36), 0, { groupId: 78, ambush: { at: goal, radius: 2.5 } })], at(-40, 0, -48), plain(), 0, { autoRespawn: false });
    walkUntil(w, forward, () => w.events('ambush').length === 1);
    w.run(2);
    killPlayer(w, w.bandits()[0]);
    w.run(12);
    w.player.respawn(goal, w.ctx());
    walkUntil(w, forward, () => w.player.pos.z >= goal.z + 9);
    expect(w.events('ambush')).toHaveLength(1);
    walkUntil(w, back, () => w.events('ambush').length === 2);
    expect(w.player.pos.z).toBeGreaterThan(goal.z);
  });
});
