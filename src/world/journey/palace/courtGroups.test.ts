// A COURT'S SECOND SQUAD STAYS IN ITS COURT: the reason the level's older ambush rules leave out every group with an `ambush.leash`
// (`forestLoop.test.ts`; the Mechanics Lead's ruling and his condition). Those rules keep an ambush's circle clear of roads, posts
// and shrines because an ambush springs anywhere in its circle. A leashed group's circle only has to COVER its court, so it runs on
// over walls and other courts; that is harmless only while both rows hold on the built level, for every such group on it:
//   (1) IT NEVER SPRINGS FOR A PLAYER OUTSIDE ITS BOX: its first squad dead, he stands inside the circle but outside the box, 20 s at each
//       of several real standing places — no cue, no arrival, nobody awake; a step inside the box then springs it (it was armed);
//   (2) IT NEVER ARRIVES OUTSIDE IT: with him inside and the group risen, every arrival in 30 s has its feet in the box, on real footing.
//       And EVERY CUE IS ACCOUNTED FOR (the lead's ruling on the returns; contract `ambush`): one for the rising, one for each return a
//       withdrawn white begins, at the place it comes to, its portal there at least 0.8 s later; one called off opens none; nobody on its
//       feet gives one.
// If either fails, the exemption goes, not the row.
import { beforeAll, describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import type { Box3, Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { validReturnPose } from '../../../game/resume';
import { setupReal } from '../../../mechanics/phantom/testkit';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { onCapAt } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../../ascent/journey';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const T = { timeout: 1_800_000 };
/** places tried outside each box and inside it, spread as far apart as they go */
const PLACES = 8;
/** the two the palace has today (507 and 517 went with the old garden and the upper ward; the Garden of the Four Seasons has its own battle): a third joins by itself, one that loses its leash is missed here */
const GROUPS = [502, 514];

const inXZ = (b: Box3, p: { x: number; z: number }) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z;
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

describe('every ambush group with a leash keeps to its court (what exempts it from the forest’s ambush rules)', () => {
  let L: Level, ph: PhysicsWorld;
  beforeAll(() => {
    L = buildJourney(1);
    ph = new PhysicsWorld(L);
  }, T.timeout);

  const groupOf = (g: number) => L.spawns.enemies.filter((e) => e.groupId === g);
  /** where a body really stands over (x, z): the resume's own standing test, from the walks' height down to the ground */
  const standing = (x: number, z: number, y: number): Vec3 | null => validReturnPose(ph, { x, y: y + 3, z }) ?? validReturnPose(ph, { x, y, z });
  /** Set down at `q`, does a body stay there? (Beside a kerb its feet are held up though the ground under its middle lies lower.) */
  const rests = (q: Vec3): boolean => {
    const b = { pos: { x: q.x, y: q.y + 0.01, z: q.z }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
    let grounded = false;
    for (let i = 0; i < 30; i++) {
      b.vel.y -= 20 * FIXED_DT;
      grounded = ph.moveAndCollide(b, FIXED_DT, { wasGrounded: grounded }).grounded;
    }
    return grounded && Math.hypot(b.pos.x - q.x, b.pos.y - q.y, b.pos.z - q.z) < 0.05;
  };
  /** `PLACES` standing places among those that pass, each the farthest from the ones before it */
  const spread = (at: Vec3, r: number, ok: (p: Vec3) => boolean): Vec3[] => {
    const all: Vec3[] = [];
    for (let x = Math.ceil(at.x - r); x <= at.x + r; x += 1.5)
      for (let z = Math.ceil(at.z - r); z <= at.z + r; z += 1.5) {
        if (Math.hypot(x - at.x, z - at.z) > r - 0.5) continue;
        const p = standing(x, z, at.y);
        if (p && ok(p)) all.push(p);
      }
    const out: Vec3[] = [];
    while (out.length < PLACES && all.length) {
      const d = (p: Vec3) => (out.length ? Math.min(...out.map((q) => Math.hypot(p.x - q.x, p.z - q.z))) : -Math.hypot(p.x - at.x, p.z - at.z));
      const best = all.reduce((m, p) => (d(p) > d(m) ? p : m));
      if (out.length && d(best) < 1) break;
      out.push(best);
    }
    return out;
  };
  /** the group with its first squad, which he meets from far outside (a player first seen in the circle has resumed there: a rest)
   *  and which then dies by his blows */
  const court = (g: number) => {
    const whites = groupOf(g), amb = whites[0].ambush!;
    const reds = L.spawns.enemies.filter((e) => amb.armAfter!.includes(e.groupId));
    const w = setupReal([...whites, ...reds] as EnemySpawn[], { ...L.spawns.player }, L);
    Object.assign((w.player as B).health, { max: 9999, hp: 9999 });
    const put = (p: Vec3) => (Object.assign((w.player as B).pos, p), Object.assign((w.player as B).vel, { x: 0, y: 0, z: 0 }));
    const ids = new Set(whites.map((e) => e.id));
    const mine = (w.enemies as B[]).filter((e) => ids.has(e.id));
    w.step();
    for (const r of w.enemies as B[]) if (!ids.has(r.id)) deliverHit(w.ctx(), r, makeHit(w.player, r, { kind: 'swipe', damage: 999, knockback: 0 }));
    expect((w.enemies as B[]).filter((e) => !ids.has(e.id) && e.hp() > 0).length, `${g}: its first squad is dead`).toBe(0);
    return {
      w, put, mine,
      cues: () => w.events('ambush', (p) => p.groupId === g).length,
      arrivals: () => w.events('teleport', (p) => p.phase === 'appear' && ids.has(p.actorId as number)),
      stand: (p: Vec3, s: number, each?: () => void) => { for (let i = 0; i < s / FIXED_DT; i++) { put(p); w.step(); each?.(); } put(p); },
    };
  };

  /** Follows a group step by step: the returns its whites begin, read from their own state, not from the cue. Faults go to `bad`. */
  const returnsOf = (c: ReturnType<typeof court>, g: number, bad: string[]) => {
    type Back = { id: number; t: number; pos: Vec3; portal: number | null; off: boolean };
    const backs: Back[] = [], open = new Map<number, Back>(), was = new Map<number, { waits: boolean; gone: boolean }>();
    const near = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.01;
    const see = () => { for (const e of c.mine) was.set(e.id, { waits: e.perchWait, gone: e.withdrawn() }); };
    let cues = c.cues(), portals = c.arrivals().length;
    see();
    const each = () => {
      const t = c.w.sim.time, said = c.w.events('ambush', (p) => p.groupId === g).slice(cues).map((e) => e.p.pos as Vec3), opened = c.arrivals().slice(portals);
      cues += said.length;
      portals += opened.length;
      for (const e of c.mine) {
        const before = was.get(e.id)!, back = open.get(e.id);
        if (back && e.perchWait) (back.off = true), open.delete(e.id);
        if (before.waits && !e.perchWait && e.perchReturn) {
          const b: Back = { id: e.id, t, pos: { ...e.appearAt }, portal: null, off: false }, k = said.findIndex((q) => near(q, b.pos));
          backs.push(b);
          open.set(e.id, b);
          if (k < 0) bad.push(`${t.toFixed(2)} s: ${e.id} begins its return to ${show(b.pos)} without a cue there`);
          else said.splice(k, 1);
          if (!before.gone) bad.push(`${t.toFixed(2)} s: ${e.id} gives a cue on its feet`);
        }
      }
      for (const q of said) bad.push(`${t.toFixed(2)} s: a cue at ${show(q)} that belongs to no return`);
      for (const o of opened) {
        const id = o.p.actorId as number, to = o.p.to as Vec3, back = open.get(id);
        if (back) {
          back.portal = t - back.t;
          open.delete(id);
          if (back.portal < 0.8 - 1e-6) bad.push(`${t.toFixed(2)} s: ${id}'s portal only ${back.portal.toFixed(2)} s after its cue`);
          if (!near(to, back.pos)) bad.push(`${t.toFixed(2)} s: ${id}'s portal at ${show(to)}, its cue at ${show(back.pos)}`);
        } else if (was.get(id)!.waits) bad.push(`${t.toFixed(2)} s: ${id}'s portal at ${show(to)} with no cue since it withdrew`);
      }
      see();
    };
    return { backs, each };
  };

  it('the groups are the palace’s two, each with one box and one circle for all its members and a first squad that is posted', () => {
    // (the waiting heavy carries a `leash` too, but never springs or arrives: he stands at his post in plain sight — `garrison.test.ts`)
    expect(L.spawns.enemies.filter((e) => e.ambush?.leash && e.class !== 'phantom').map((e) => [e.id, e.class])).toEqual([[3020, 'heavy']]);
    const leashed = [...new Set(L.spawns.enemies.filter((e) => e.ambush?.leash && e.class === 'phantom').map((e) => e.groupId))].sort((a, b) => a - b);
    expect(leashed).toEqual(GROUPS);
    for (const g of leashed) {
      const m = groupOf(g);
      expect(new Set(m.map((e) => JSON.stringify([e.ambush?.leash, e.ambush?.at, e.ambush?.radius, e.ambush?.armAfter]))).size, `${g}`).toBe(1);
      expect(m[0].ambush!.armAfter!.every((r) => groupOf(r).length > 0), `${g}: its first squad`).toBe(true);
    }
  });

  it.each(GROUPS)('(1) group %i: he stands in its circle but outside its box, its first squad dead — nothing rises; inside the box it does', T, (g) => {
    const { at, radius, leash } = groupOf(g)[0].ambush!;
    const box = leash!;
    const inside = spread(at, radius, (p) => inXZ(box, p) && Math.abs(p.y - at.y) < 1.2);
    expect(inside.length, `${g}: standing places in its box`).toBeGreaterThanOrEqual(4);
    // (0.5 m clear of the box's edge: his feet, not a rounding)
    const outside = spread(at, radius, (p) => p.x < box.min.x - 0.5 || p.x > box.max.x + 0.5 || p.z < box.min.z - 0.5 || p.z > box.max.z + 0.5);
    console.log(`COURT GROUP ${g}: circle ${radius} m round (${at.x}, ${at.z}); outside its box he stands at ${outside.map(show).join(' ') || 'nowhere'}`);
    expect(outside.length, `${g}: standing places in its circle, outside its box`).toBeGreaterThanOrEqual(4);
    const bad: string[] = [];
    const c = court(g);
    for (const p of outside) {
      let awake = 0;
      c.stand(p, 20, () => { if (c.mine.some((e) => e.awareness() !== 'unaware')) awake++; });
      if (c.cues() || c.arrivals().length || awake) bad.push(`${show(p)}: ${c.cues()} cues, ${c.arrivals().length} arrivals, awake ${(awake * FIXED_DT).toFixed(1)} s`);
      if (c.cues()) break;
    }
    expect(bad).toEqual([]);
    // (the same world, the same dead: the box is what held it)
    c.stand(inside[0], 1);
    expect(c.cues(), `${g}: he steps inside its box, at ${show(inside[0])}`).toBe(1);
  });

  it.each(GROUPS)('(2) group %i: he stands inside, the group risen — every arrival in 30 s has its feet in the box, on real footing', T, (g) => {
    const { at, radius, leash } = groupOf(g)[0].ambush!;
    const box = leash!;
    const inside = spread(at, radius, (p) => inXZ(box, p) && Math.abs(p.y - at.y) < 1.2);
    const bad: string[] = [];
    const rows: string[] = [];
    for (const p of inside) {
      const c = court(g), faults: string[] = [];
      c.stand(p, FIXED_DT);
      expect(c.cues(), `${g}: risen, he at ${show(p)}`).toBe(1);
      const { backs, each } = returnsOf(c, g, faults);
      c.stand(p, 30 - FIXED_DT, each);
      bad.push(...faults.map((f) => `he at ${show(p)}, ${f}`));
      expect(c.cues(), `${g}: he at ${show(p)}, one cue for the rising and one for each return`).toBe(1 + backs.length);
      const all = c.arrivals().map((e) => e.p.to as Vec3);
      const ran = backs.filter((b) => b.portal !== null);
      rows.push(`${show(p)} ${all.length}${backs.length ? ` (${backs.length} returns with their cues: ${ran.length} came, ${ran.length ? `${Math.min(...ran.map((b) => b.portal!)).toFixed(2)} s after it at the soonest, ` : ''}${backs.filter((b) => b.off).length} called off)` : ''}`);
      if (!all.length) bad.push(`he at ${show(p)}: nobody arrived in 30 s`);
      for (const q of all) {
        const s = ph.groundHeight(q.x, q.z, q.y + 0.3);
        if (!inXZ(box, q)) bad.push(`he at ${show(p)}: arrives outside the box at ${show(q)}`);
        if (Math.abs(s.y - q.y) > 0.3 - 1e-6 && !rests(q)) bad.push(`he at ${show(p)}: arrives ${(q.y - s.y).toFixed(2)} m off the floor at ${show(q)}`);
        if (s.solid?.slideTop || onCapAt(ph, q.x, q.y, q.z, 0.35, 1.7)) bad.push(`he at ${show(p)}: arrives on a slide-off top (${s.solid?.tag ?? 'cap'}) at ${show(q)}`);
      }
    }
    console.log(`COURT GROUP ${g}: arrivals in 30 s by where he stands: ${rows.join('; ')}`);
    expect(bad).toEqual([]);
  });
});
