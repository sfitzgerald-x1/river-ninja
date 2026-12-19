// K9.3 — SAME IDS ACROSS A RE-SPAWN. The game's run resume removes an unbeaten boss's whole group and adds fresh actors
// WITH THE SAME SPAWN IDS (calling `retire` where an actor has it — the King and the bandit get theirs in K-RESUME). A
// newcomer whose predecessor is no longer in the sim purges its claims and takes its place silently; only a second King
// (or bandit) LIVE IN THE SIM under the group is a duplicate — inert in every build, throwing in dev / tests, logged
// once in production. Real player + real kit.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Actor, EnemySpawn } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { createShogun } from '../boss';
import { createCombatKit } from '../combat';
import { squadFor } from '../enemies';
import { CAMP, campLevel, kingSpawn, PLATFORM } from './arena';
import { aimedAt } from './botkit';
import { createBanditActor, isBandit, type BanditActor } from './bandit';
import { echoOwner, KING_OF_SQUAD } from './common';
import { isKing, withBanditKing, type BanditKing } from './king';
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

const ring = (): EnemySpawn[] => [0, 1, 2].map((i) => spawn(650 + i, at(CAMP.kingPos.x - 3 + i * 3, 0, CAMP.kingPos.z + 3), Math.PI, { groupId: CAMP.groupId }));
const group = (w: W) => w.sim.actors.filter((a) => (isKing(a) || isBandit(a)) && a.groupId === CAMP.groupId) as (BanditKing | BanditActor)[];
const attackInput = (w: W, k: Actor) => (n: number) => scriptedInput(n % 9 === 0 ? ['forward'] : [], n % 9 === 0 ? ['attack'] : [], [], Math.atan2(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z));
/** A fresh King + three henchmen under the SAME spawn ids (the resume's re-spawn), added to the sim. */
function respawnFresh(w: W): { king: BanditKing; hench: BanditActor[] } {
  const deps = { shuriken: createCombatKit().shuriken };
  const king = withBanditKing(createShogun, { henchmen: true })(kingSpawn(), w.sim.level, deps) as BanditKing;
  const hench = ring().map((s) => createBanditActor(s, w.sim.level, deps));
  w.sim.add(king);
  for (const h of hench) w.sim.add(h);
  return { king, hench };
}

describe('K9.3: same ids across a re-spawn — one King per group', () => {
  it('the resume path WITHOUT retire: an engaged King + henchmen are removed and fresh ones with the same ids added in the same step (the player mid-swing in reach) → no exception, the fresh group fights for 600 ticks, nothing of the old group survives', () => {
    const w = setupReal([kingSpawn(), ...ring()], at(4, 0, 3.5), campLevel());
    let n = 0;
    const old = () => group(w);
    for (let i = 0; i < 240; i++) w.step(attackInput(w, w.king())(n++)); // engaged, swings, reservations, tokens
    const oldKing = w.king();
    expect(oldKing.bossInfo().engaged).toBe(true);
    const sq = squadFor(w.sim.physics, CAMP.groupId);
    const oldObjs = new Set<unknown>(old());
    expect(sq.members.size).toBeGreaterThan(0);
    // the game's resume, minus retire (main today): remove the group, add fresh actors under the same ids, same step
    for (const a of old()) w.sim.actors.splice(w.sim.actors.indexOf(a), 1);
    const fresh = respawnFresh(w);
    let swings = 0;
    let engagedTicks = 0;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === fresh.king.id || fresh.hench.some((h) => h.id === e.enemyId)) swings++;
    });
    expect(() => {
      for (let i = 0; i < 600; i++) {
        w.step(attackInput(w, fresh.king)(n++));
        if (fresh.king.bossInfo().engaged) engagedTicks++;
      }
    }).not.toThrow();
    // no claim of the old group survives: every roster entry, token and reservation is a fresh actor's (or a fresh echo)
    for (const [id, m] of sq.members) {
      expect(oldObjs.has(m), `old member ${id} still in the roster`).toBe(false);
      if (id < 0) expect(echoOwner(id)).toBe(fresh.king.id);
    }
    for (const id of sq.melee) expect(oldObjs.has(sq.members.get(id))).toBe(false);
    expect(KING_OF_SQUAD.get(sq)).toBe(fresh.king);
    console.log(`[k9.3] after a re-spawn without retire: the fresh King engaged ${engagedTicks} of 600 ticks, ${swings} tells from the fresh group; roster ${[...sq.members.keys()].join(',')}`);
    expect(engagedTicks).toBeGreaterThan(300);
    expect(swings).toBeGreaterThan(0);
  });

  it('a LIVE duplicate King in the sim (dev / tests): it throws — and is already inert; the original keeps his squad, henchmen and fight', () => {
    const w = setupReal([kingSpawn(), ...ring()], at(4, 0, 3.5), campLevel());
    for (let i = 0; i < 60; i++) w.step();
    const original = w.king();
    const dupe = withBanditKing(createShogun, { henchmen: true })({ ...kingSpawn(), id: 901, pos: at(-4, 0, 6) }, w.sim.level, { shuriken: createCombatKit().shuriken }) as BanditKing;
    w.sim.add(dupe);
    expect(() => w.step()).toThrow(/second live Bandit King/);
    expect(dupe.alive()).toBe(false);
    expect(dupe.gone()).toBe(true);
    expect(KING_OF_SQUAD.get(squadFor(w.sim.physics, CAMP.groupId))).toBe(original);
  });

  it('a LIVE duplicate King in PRODUCTION (NODE_ENV=production): no throw, logged once, INERT (no squad, no tell, never hit) and removed; the original is untouched for 600 ticks', () => {
    env.NODE_ENV = 'production';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = setupReal([kingSpawn(), ...ring()], at(4, 0, 3.5), campLevel());
    for (let i = 0; i < 60; i++) w.step();
    const original = w.king();
    const sq = squadFor(w.sim.physics, CAMP.groupId);
    const before = [...sq.members.keys()].filter((id) => id > 0).sort();
    const dupe = withBanditKing(createShogun, { henchmen: true })({ ...kingSpawn(), id: 901, pos: at(-4, 0, 6) }, w.sim.level, { shuriken: createCombatKit().shuriken }) as BanditKing;
    w.sim.add(dupe);
    let dupeTells = 0;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === dupe.id) dupeTells++;
    });
    let n = 0;
    let engaged = 0;
    expect(() => {
      for (let i = 0; i < 600; i++) {
        w.step(attackInput(w, original)(n++));
        if (original.bossInfo().engaged) engaged++;
      }
    }).not.toThrow();
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('second live Bandit King')).length).toBe(1);
    warn.mockRestore();
    expect(dupe.alive()).toBe(false);
    expect(w.sim.actors.includes(dupe)).toBe(false); // gone → removed
    expect(sq.members.has(dupe.id)).toBe(false);
    expect(dupeTells).toBe(0);
    expect(KING_OF_SQUAD.get(sq)).toBe(original);
    expect(original.henchmenList().length).toBeGreaterThan(0);
    for (const id of before) expect(sq.members.has(id) || !w.sim.actors.some((a) => a.id === id)).toBe(true);
    expect(engaged).toBeGreaterThan(300);
  });

  it('a LIVE duplicate BANDIT under the same id: inert (dev throws; production logs), the original keeps its place', () => {
    const w = setupReal([kingSpawn(), ...ring()], at(4, 0, 3.5), campLevel());
    for (let i = 0; i < 30; i++) w.step();
    const original = w.bandits().find((b) => b.id === 650)!;
    const dupe = createBanditActor(ring()[0], w.sim.level, { shuriken: createCombatKit().shuriken });
    w.sim.add(dupe);
    expect(() => w.step()).toThrow(/second live bandit 650/);
    expect(dupe.alive()).toBe(false);
    expect(squadFor(w.sim.physics, CAMP.groupId).members.get(650)).toBe(original);
  });
});

// K9.4 — the reviewer's probes (f15993bd, K9.3 review), pinned: an orphan cleaver, and admission at EVERY entry point.
describe('K9.4: nothing of a removed King lands; a duplicate is inert from its first touch', () => {
  it('BLOCKER 1: a cleaver launched by a King who is then REMOVED (same-id replacement, no retire) cuts itself — it never hits the player', () => {
    let trials = 0;
    for (const start of [at(PLATFORM.min.x + 0.2, PLATFORM.top + 0.001, PLATFORM.min.z + 1.0), at(4, 0, -6), at(-7, 0, 2), at(-8, 0, -5), at(4, 0, -8), at(10, 0, -7)]) {
      const w = setupReal([kingSpawn()], start, campLevel(), Math.PI, { henchmen: false });
      const old = w.king();
      for (let n = 0; n < 450 && w.player.alive() && !w.sim.projectiles.some((p) => p.view().kind === 'cleaver'); n++) w.step(aimedAt(w.player, old, [], n % 24 === 12 ? ['throw'] : []));
      const shot = w.sim.projectiles.find((p) => p.view().kind === 'cleaver');
      if (!shot || !w.player.alive()) continue;
      trials++;
      const from = w.log.length;
      w.sim.actors.splice(w.sim.actors.indexOf(old), 1);
      const fresh = withBanditKing(createShogun, { henchmen: false })(kingSpawn(), w.sim.level, { shuriken: createCombatKit().shuriken }) as BanditKing;
      w.sim.add(fresh);
      for (let n = 0; n < 60 && w.player.alive(); n++) w.step();
      const oldHits = w.log.slice(from).filter((e) => e.type === 'hit' && e.p.attackerId === old.id && e.p.targetId === w.player.id);
      const oldImpacts = w.log.slice(from).filter((e) => e.type === 'projectileImpact' && e.p.projectileId === shot.view().id);
      expect(oldHits).toHaveLength(0);
      expect(oldImpacts).toHaveLength(0);
      expect(w.sim.projectiles.includes(shot)).toBe(false);
    }
    console.log(`[k9.4] orphan cleaver: ${trials} launches replaced mid-flight, 0 hits`);
    expect(trials).toBeGreaterThan(0);
  });

  for (const mode of ['test', 'production'] as const)
    it(`BLOCKER 2 (${mode}): a duplicate King added as the real player's sword goes active is never hit, never engages (every offset 3–36 ticks)`, () => {
      env.NODE_ENV = mode;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        let touched = 0;
        for (let offset = 3; offset <= 36; offset++) {
          const w = setupReal([kingSpawn()], at(-7, 0, 0), campLevel(), 0, { henchmen: false });
          for (let n = 0; n < 15; n++) w.step();
          w.step(scriptedInput([], ['attack'], [], 0));
          for (let n = 1; n < offset; n++) w.step();
          const dupe = withBanditKing(createShogun, { henchmen: false })({ ...kingSpawn(), id: 907, pos: at(-7, 0, 1.75), yaw: Math.PI }, w.sim.level, { shuriken: createCombatKit().shuriken }) as BanditKing;
          const original = w.king();
          const sq = squadFor(w.sim.physics, CAMP.groupId);
          const roster = [...sq.members.entries()];
          const from = w.log.length;
          w.sim.add(dupe);
          let threw = false;
          try {
            w.step();
          } catch (e) {
            threw = true;
            expect(String(e)).toMatch(/second live Bandit King/);
          }
          if (mode === 'production') expect(threw).toBe(false);
          if (threw) touched++;
          const mine = w.log.slice(from).filter((e) => (e.p.targetId === dupe.id || e.p.enemyId === dupe.id || e.p.id === dupe.id));
          expect(mine.map((e) => e.type)).toEqual([]);
          expect(dupe.hp()).toBe(dupe.maxHp());
          expect(dupe.alive()).toBe(false);
          expect(KING_OF_SQUAD.get(sq)).toBe(original);
          for (const [id, m] of roster) if (id > 0) expect(sq.members.get(id)).toBe(m);
        }
        if (mode === 'test') expect(touched).toBe(34);
      } finally {
        warn.mockRestore();
      }
    });

  for (const mode of ['test', 'production'] as const)
    it(`BLOCKER 2 (${mode}): a LURKING duplicate bandit added on the tick the sword is active takes 0 damage, springs no ambush and leaves the roster to the original`, () => {
      env.NODE_ENV = mode;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const spec = spawn(677, at(10, 0, 7), 0, { groupId: CAMP.groupId, ambush: { at: at(10, 0, 5), radius: 1 } });
        const w = setupReal([spec], at(-7, 0, 0), campLevel(), 0, { henchmen: false });
        for (let n = 0; n < 15; n++) w.step();
        const original = w.bandits()[0];
        w.step(scriptedInput([], ['attack'], [], 0));
        for (let n = 0; n < 3; n++) w.step();
        const dupe = createBanditActor({ ...spec, pos: at(-7, 0, 1.75), yaw: Math.PI }, w.sim.level, { shuriken: createCombatKit().shuriken });
        const from = w.log.length;
        w.sim.add(dupe);
        if (mode === 'production') expect(() => w.step()).not.toThrow();
        else expect(() => w.step()).toThrow(/second live bandit 677/);
        for (let n = 0; n < 30 && mode === 'production'; n++) w.step();
        const sq = squadFor(w.sim.physics, CAMP.groupId);
        expect(sq.members.get(original.id)).toBe(original);
        expect(original.alive()).toBe(true);
        expect(original.isLurking()).toBe(true);
        expect(dupe.alive()).toBe(false);
        expect(dupe.hp()).toBe(dupe.maxHp());
        expect(w.log.slice(from).filter((e) => e.type === 'ambush' || (e.type === 'hit' && e.p.targetId === dupe.id))).toEqual([]);
      } finally {
        warn.mockRestore();
      }
    });
});
