// HE RESTS UP ON A WALL OR A ROOF OF THE GARDEN WHERE ITS WHITES CANNOT REACH HIM (the combat coder's rests, on the built palace): they lose
// him and give up their search. He is still in their court: they withdraw and come back, none stands about unaware, no heart comes back, and
// their gate stays shut.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../../core/barredGates';
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { deliverHit, makeHit } from '../shared/damage';
import { HEALTH_RULES } from '../player/player';
import { regenSuppressed } from '../shared/engagement';
import { box3 } from '../../core/math';
import { at as flat, setupReal, solid, TESTKIT, upOf } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const ACT = TESTKIT.activation;
// (hearts by waiting are off in the game, REWARD.regenByWaiting: these rows keep it right that a court's whites hold them back, so it is on here)
const WAITING = { ...HEALTH_RULES };
beforeAll(() => void Object.assign(HEALTH_RULES, { regenByWaiting: true }));
afterAll(() => void Object.assign(HEALTH_RULES, { regenByWaiting: false }, WAITING));
afterEach(() => void (TESTKIT.activation = ACT));
const L = buildJourney(1), UP = upOf(L), at = (x: number, y: number, z: number) => flat(x, y + UP, z), WHITES = L.spawns.enemies.filter((e) => e.groupId === 507);

function rest(q: B, yaw: number, awake = true) {
  const w = setupReal(WHITES, { ...q, y: q.y + 0.02 }, L, yaw) as B, p = w.player, cam = new ThirdPersonCamera();
  const gates = new BarredGates(w.sim, { warn: () => undefined, error: () => undefined });
  if (!awake) for (const h of w.phantoms) (h.courtAwake = () => false), (h.giveUp = h.becomeUnaware); // (as it was before both rules)
  Object.assign(p.health, { max: 999, hp: 500 });
  cam.yaw = yaw;
  cam.snap(p.pos, yaw);
  let hp = 500, back = 0, cuts = 0, unaware = 0, any = 0;
  w.sim.events.on('hit', (e: B) => e.targetId === p.id && e.damage > 0 && cuts++);
  const step = () => {
    const i = scriptedInput([], [], [], yaw);
    cam.yaw = yaw;
    cam.follow(p.pos, FIXED_DT, w.sim.physics);
    Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
    w.step(i);
    gates.step();
  };
  for (let k = 0; k < 6; k++) step();
  w.phantoms[0].notice(w.ctx(), { ...p.pos }, 'group');
  for (let k = 0; k < 215 * 60; k++) {
    step();
    if (Math.hypot(p.pos.x - q.x, p.pos.z - q.z) > 0.5 || Math.abs(p.pos.y - q.y) > 0.8) (Object.assign(p.pos, q, { y: q.y + 0.02 }), Object.assign(p.vel, flat(0, 0, 0)));
    back += Math.max(0, p.health.hp - hp);
    hp = p.health.hp;
    if (w.phantoms.every((h: B) => h.awareness() === 'unaware')) unaware += FIXED_DT;
    if (k > 60 && w.phantoms.some((h: B) => h.awareness() === 'unaware')) any += FIXED_DT;
  }
  return { back, cuts, unaware, any, open: gates.isOpen(4) };
}

describe('a rest in the garden is no way out of its court', () => {
  it('215 s on W4 and on the pagoda’s roof: no white ever unaware, no heart back, gate 4 shut; without the rules they are, and one does come back on W4', { timeout: 600_000 }, () => {
    const W4 = at(-1.8, 70.5, 835.3), out: string[] = [];
    const rows = [[W4, 0], [W4, 1], [W4, 2], [W4, 3], [at(-25.3, 72.8, 846.8), 0], [at(-24.8, 72.8, 847.8), 2], [at(-23.3, 72.8, 848.8), 2], [at(-22.8, 72.8, 846.8), 0]] as const;
    for (const [q, f] of rows) {
      const r = rest(q, (f * Math.PI) / 2);
      out.push(`(${q.x}, ${q.z}) ${f * 90}°: ${r.back} back, ${r.cuts} cuts, one unaware ${r.any.toFixed(0)} s`);
      expect([q.x, f, r.back, r.open, r.any]).toEqual([q.x, f, 0, false, 0]);
    }
    const old = rest(W4, Math.PI, false);
    console.log(`[rest] ${out.join(' · ')} | without the rule, W4 180°: ${old.back} back, both unaware ${old.unaware.toFixed(0)} s`);
    expect(old.back).toBeGreaterThan(0);
  });

  // W4, FIGHT 13 (the palace's bench, and it was so long before): after its leap a white stood with its back to him 0.7 m away, searched
  // from its own facing, never looked round to him, gave him up and stayed there unaware until the fight was cut off.
  const behind = (outside: boolean, court = true, hidden = false) => {
    const him = at(4.1, 70.52, 834.9), es = WHITES.slice(0, 1).map((e) => (court ? e : { ...e, ambush: { ...e.ambush!, leash: undefined } }));
    const w = setupReal(es, him, L, Math.PI) as B, h = w.phantoms[0] as B, p = w.player;
    Object.assign(p.health, { max: 999, hp: 500 });
    w.step();
    h.notice(w.ctx(), { ...p.pos }, 'group');
    for (let k = 0; k < 1200 && !(h.alive() && h.seq === 'none' && h.awareness() === 'alert' && !h.withdrawn()); k++) w.step();
    Object.assign(h.pos, at(4.8, 70.5, 834.9)), Object.assign(h.vel, flat(0, 0, 0));
    if (hidden) p.stealth = () => ({ sneaking: true, hidden: true, hiddenRange: 0.1, noiseRadius: 0 });
    h.becomeSearching(w.ctx());
    h.lastKnown = { ...h.pos };
    let cuts = 0, unaware = Infinity, gone = Infinity, cut = Infinity;
    w.sim.events.on('hit', (e: B) => e.targetId === p.id && e.damage > 0 && (cuts++, (cut = Math.min(cut, w.sim.time - t0))));
    const t0 = w.sim.time;
    for (let k = 0; k < 60 * 60; k++) {
      if (gone === Infinity && unaware === Infinity) (h.yaw = h.wantYaw = Math.PI / 2); // (its back stays to him until it gives up)
      Object.assign(p.pos, outside && k > 30 ? at(4.1, 70.52, 760) : him), Object.assign(p.vel, flat(0, 0, 0));
      w.step();
      if (h.awareness() === 'unaware') unaware = Math.min(unaware, w.sim.time - t0);
      if (h.withdrawn()) gone = Math.min(gone, w.sim.time - t0);
    }
    return { cuts, unaware, gone, cut };
  };
  it('its back to him, 0.7 m away, it finds nobody: it withdraws after 1 s and cuts him within 7; he is hidden: only after its whole search; he has left the court, or it has none: it turns unaware as ever', { timeout: 240_000 }, () => {
    const f = (r: ReturnType<typeof behind>) => `unaware ${r.unaware.toFixed(1)} s, withdrawn ${r.gone.toFixed(1)} s, first cut ${r.cut.toFixed(1)} s, ${r.cuts} cuts`;
    const a = behind(false), b = behind(true), c = behind(false, false), d = behind(false, true, true);
    console.log(`[behind] in its court: ${f(a)} | he has left it: ${f(b)} | no court: ${f(c)} | he is hidden: ${f(d)}`);
    expect([a.unaware, a.gone <= 1.1, a.cut < 7]).toEqual([Infinity, true, true]);
    expect([d.unaware, d.gone > 4.9]).toEqual([Infinity, true]);
    expect([b.unaware < 10, b.gone]).toEqual([true, Infinity]);
    expect([c.unaware < 10, c.gone]).toEqual([true, Infinity]);
  });

  // (the reviewer's three on the first version of that second: a second that came due while it was hurt fired later, he hidden or seen by then;
  // an earlier search's time counted in the next; its time to close in after a return was cut short)
  for (const activation of [false, true])
    it(`that second is one search's own, and never overrides what it sees (activation ${activation ? 'on' : 'off'})`, { timeout: 120_000 }, () => {
      const him = at(4.1, 70.52, 834.9), BACK = Math.PI / 2;
      const rig = () => {
        TESTKIT.activation = activation;
        const w = setupReal(WHITES.slice(0, 1), him, L, Math.PI) as B, h = w.phantoms[0] as B, p = w.player;
        w.step();
        h.notice(w.ctx(), { ...p.pos }, 'group');
        for (let k = 0; k < 1200 && !(h.alive() && h.seq === 'none' && h.awareness() === 'alert'); k++) w.step();
        Object.assign(p.health, { max: 999, hp: 500 });
        let hide = 'open';
        p.stealth = () => ({ sneaking: hide !== 'open', hidden: hide !== 'open', hiddenRange: 0.1, noiseRadius: 0, untargetable: hide === 'phase', phased: hide === 'phase' });
        Object.assign(h.pos, at(4.8, 70.5, 834.9)), Object.assign(h.vel, flat(0, 0, 0));
        h.becomeSearching(w.ctx());
        Object.assign(h, { lastKnown: { ...h.pos }, flourish: 0 });
        const step = (how = 'open', yaw = BACK) => ((hide = how), (h.yaw = h.wantYaw = yaw), Object.assign(p.pos, him), Object.assign(p.vel, flat(0, 0, 0)), w.step(), h.withdrawn() as boolean);
        const until = (n: number, how?: (k: number) => string) => {
          for (let k = 1; k <= n; k++) if (step(how?.(k))) return k;
          return 0;
        };
        return { h, step, until };
      };
      const due = ['cover', 'phase', 'seen'].map((mode) => {
        const r = rig();
        r.until(59);
        Object.assign(r.h, { react: 'hurt', reactT: 0.19 });
        const hurt = r.step();
        return [hurt, mode === 'seen' ? r.step('open', -BACK) : r.step(mode)];
      });
      expect(due).toEqual([[false, false], [false, false], [false, false]]);
      const again = rig();
      again.until(45);
      again.step('open', -BACK);
      expect(again.h.awareness()).toBe('alert');
      again.h.sinceSeen = 3.1;
      expect(again.until(90), 'a new search: its own 60 steps').toBe(60);
      expect(rig().until(140, (k) => (k > 30 && k <= 60 ? 'phase' : 'open')), 'one search: 30 + 30 steps in the open, the hidden ones between not counted').toBe(90);
      const close = rig();
      close.h.closeLeft = 4;
      const out = close.until(400);
      console.log(`[second] with 4 s to close in: away after ${(out / 60).toFixed(2)} s, ${close.h.closeLeft.toFixed(2)} s of them left`);
      expect(out === 0 || close.h.closeLeft <= 0).toBe(true);
    });

  /** both up in their court and made unaware there, he on W4 (his hearts are held) */
  const lost = (es = WHITES) => {
    const w = setupReal(es, at(-1.8, 70.52, 835.3), L, Math.PI) as B;
    Object.assign(w.player.health, { max: 999, hp: 500, invuln: 1e9 });
    w.step();
    w.phantoms[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    for (let k = 0; k < 600 && !w.phantoms.every((h: B) => h.alive() && h.seq === 'none' && h.awareness() !== 'unaware'); k++) w.step();
    for (const h of w.phantoms) (h.becomeUnaware(w.ctx()), Object.assign(h.pos, h.post));
    return w;
  };
  const held = (w: B) => regenSuppressed(w.ctx(), w.player);

  it('he walks out: they let him go, and a heart comes back 15 + 60 s later (with hearts by waiting on), none by today’s rule; both dead: nothing holds it at once', { timeout: 120_000 }, () => {
    const w = lost();
    expect([held(w), w.phantoms.map((h: B) => h.awareness())]).toEqual([true, ['unaware', 'unaware']]);
    const t0 = w.sim.time;
    let heart = -1, free = -1;
    for (let k = 0; k < 90 * 60 && heart < 0; k++) {
      Object.assign(w.player.pos, at(0, 70.501, 829)); // (south of its box, which ends at z 833)
      Object.assign(w.player.vel, flat(0, 0, 0));
      w.step();
      if (free < 0 && !held(w)) free = w.sim.time - t0;
      if (w.player.health.hp > 500) heart = w.sim.time - t0;
    }
    console.log(`[rest] out of the court: let go after ${free.toFixed(2)} s, a heart after ${heart.toFixed(2)} s`);
    expect(free).toBeLessThanOrEqual(1.1);
    expect(heart - free).toBeGreaterThan(74.9);
    expect(heart - free).toBeLessThan(75.2);
    // (today's rule: none comes back by itself, however long he waits out there)
    expect(WAITING.regenByWaiting, 'the rule the game ships with, read before this file switches it on').toBe(false);
    const hp = w.player.health.hp;
    Object.assign(HEALTH_RULES, { regenByWaiting: false });
    for (let k = 0; k < 90 * 60; k++) (Object.assign(w.player.pos, at(0, 70.501, 829)), w.step());
    Object.assign(HEALTH_RULES, { regenByWaiting: true });
    expect(w.player.health.hp).toBe(hp);
    const d = lost();
    for (const h of d.phantoms) deliverHit(d.ctx(), h, makeHit(d.player, h, { kind: 'shuriken', damage: 999, knockback: 0 }));
    expect(d.phantoms.map((h: B) => h.hp())).toEqual([0, 0]);
    d.step();
    expect(held(d)).toBe(false);
  });

  it('one its gate gives up on does not hold them: outside the court, under the ground, inside a wall; nor does a white that has no court', () => {
    const w = lost([WHITES[0]]), h = w.phantoms[0], post = { ...h.post }, box = WHITES[0].ambush!.leash!;
    const here = (q: B) => (Object.assign(h.pos, q), held(w));
    expect(here(post)).toBe(true);
    expect(here({ ...post, x: box.max.x + 0.5 })).toBe(false);
    expect(here({ ...post, y: w.sim.physics.terrainHeight(post.x, post.z) - 3.1 })).toBe(false);
    w.sim.physics.setDynamicSolids([solid(box3(post.x - 1, post.y - 1, post.z - 1, post.x + 1, post.y + 3, post.z + 1))]);
    expect(here(post)).toBe(false);
    w.sim.physics.setDynamicSolids([]);
    expect(here(post)).toBe(true);
    const road = lost([{ ...WHITES[0], ambush: { ...WHITES[0].ambush!, leash: undefined, armAfter: undefined } } as B]);
    expect([road.phantoms[0].awareness(), held(road)]).toEqual(['unaware', false]);
  });
});
