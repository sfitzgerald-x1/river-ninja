// The boss reviewer's read of e6daea2, its one finding pinned (fixtures from its probes): the fixed tell point is
// RE-VALIDATED every tick of the tell with the same spot filter that chose it — a solid rising through it (tell tick 5
// or 18), the platform under it retracting (tick 5), a ward or gate going solid across it (tick 10): the step is
// CANCELLED (teleportCancelled, nothing struck), never held inside the solid nor swung from below the shown point.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, type Vec3 } from '../../../core/math';
import { bodyBox } from '../../../core/physics';
import { makeHit } from '../../shared/damage';
import { fireField } from '../../shared/fire';
import { at, engage, masterSpawn, pastEngageBeat, pastPostRoar, setupReal, solid, templeHall } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const clone = (p: Vec3) => ({ ...p });
function make() {
  const w = setupReal(at(0, 0, 2), masterSpawn(), templeHall());
  const b = w.master as B;
  const p = w.player as B;
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  b.health.hp = 1;
  b.receiveHit(makeHit(p, b, { kind: 'swipe', heavy: false, damage: 200, knockback: 0 }), w.ctx());
  for (let i = 0; i < 300 && b.breaking; i++) w.step();
  pastPostRoar(w);
  b.cooldown = 0;
  return { w, b, p };
}
const after = (w: B, type: string, t: number, f: (e: B) => boolean = () => true) => w.events(type).filter((e: B) => e.time >= t - 1e-9 && f(e));
function show(s: ReturnType<typeof make>, t: number) {
  for (let i = 0; i < 160 && s.b.state !== 'stepTell'; i++) s.w.step(emptyInput());
  expect(s.b.state).toBe('stepTell');
  const q = after(s.w, 'enemyTelegraph', t, (e) => e.p.enemyId === s.b.id && e.p.kind === 'leap')[0];
  return { portal: clone(q.p.pos as Vec3), tq: q.time as number };
}
function outcome(s: ReturnType<typeof make>, tq: number) {
  const { w, b } = s;
  let inside = 0;
  const R = (b.bounds().max.x - b.bounds().min.x) / 2;
  for (let i = 0; i < 40 && b.state === 'stepTell'; i++) {
    w.step(emptyInput());
    if (b.state === 'stepTell' && !w.sim.physics.isFree(bodyBox({ pos: { ...b.pos, y: b.pos.y + 0.03 }, radius: R, height: 1.45 }))) inside++;
  }
  w.run(0.5);
  const cut = after(w, 'swipe', tq, (e) => e.p.ownerId === b.id)[0];
  const cancel = after(w, 'teleportCancelled', tq)[0];
  return { cut: !!cut, cancel: !!cancel, at: cancel ? Math.round((cancel.time - tq) / DT) : -1, inside, cutY: cut ? (cut.p.pos as Vec3).y : null };
}

describe('the review of e6daea2: the shown point is re-validated through the tell', () => {
  it('a solid rising through the shown point on tell tick 5 or 18 cancels the step: never held inside it, nothing struck', () => {
    for (const delay of [5, 18]) {
      const s = make();
      const t = s.w.sim.time;
      expect(s.b.debugStartAttack('step', s.w.ctx())).toBe(true);
      const { portal, tq } = show(s, t);
      s.w.run(delay * DT);
      s.w.sim.physics.setDynamicSolids([solid(box3(portal.x - 0.22, portal.y, portal.z - 0.22, portal.x + 0.22, portal.y + 3, portal.z + 0.22))]);
      const r = outcome(s, tq);
      console.log(`[reviewE6] solid at tell tick ${delay}: cancelled ${r.cancel} (tick ${r.at}), cut ${r.cut}, ticks held inside ${r.inside}`);
      expect(r.cancel).toBe(true);
      expect(r.cut).toBe(false);
      expect(r.inside).toBe(0);
    }
  });

  it('the platform under the shown point retracting on tell tick 5 cancels the step: no cut from below the shown point', () => {
    const control = make();
    const tc = control.w.sim.time;
    expect(control.b.debugStartAttack('step', control.w.ctx())).toBe(true);
    const { portal: q } = show(control, tc);
    const s = make();
    const t = s.w.sim.time;
    expect(s.b.debugStartAttack('step', s.w.ctx())).toBe(true);
    for (let i = 0; i < 160 && after(s.w, 'swipe', t, (e) => e.p.ownerId !== s.b.id).length < 2; i++) s.w.step(emptyInput());
    s.w.sim.physics.setDynamicSolids([solid(box3(q.x - 0.78, -0.01, q.z - 0.78, q.x + 0.78, 0.55, q.z + 0.78), 'stone', 'moving lift')]);
    const { portal, tq } = show(s, t);
    expect(portal.y).toBeGreaterThan(0.5);
    s.w.run(5 * DT);
    s.w.sim.physics.setDynamicSolids([]);
    const r = outcome(s, tq);
    console.log(`[reviewE6] platform retracted at tell tick 5 (point y ${portal.y.toFixed(3)}): cancelled ${r.cancel} (tick ${r.at}), cut ${r.cut}${r.cutY !== null ? ` at y ${r.cutY.toFixed(2)}` : ''}`);
    expect(r.cancel).toBe(true);
    expect(r.cut).toBe(false);
  });

  it('a ward or gate going solid across the shown point mid-tell (tick 10) cancels the step', () => {
    for (const tag of ['ward', 'gate'] as const) {
      const s = make();
      const t = s.w.sim.time;
      expect(s.b.debugStartAttack('step', s.w.ctx())).toBe(true);
      const { portal, tq } = show(s, t);
      s.w.run(10 * DT);
      s.w.sim.physics.setDynamicSolids([solid(box3(portal.x - 3, portal.y, portal.z - 0.2, portal.x + 3, portal.y + 6, portal.z + 0.2), 'stone', tag)]);
      const r = outcome(s, tq);
      console.log(`[reviewE6] a ${tag} across the point at tell tick 10: cancelled ${r.cancel} (tick ${r.at}), cut ${r.cut}, ticks held inside ${r.inside}`);
      expect(r.cancel).toBe(true);
      expect(r.cut).toBe(false);
      expect(r.inside).toBe(0);
    }
  });

  it('(review of c1a24fa) a SHALLOW platform under the point retracting on tell tick 5: 8 cm and 14 cm cancel; 3 cm — he still cuts', () => {
    const rows: string[] = [];
    for (const h of [0.08, 0.14, 0.03]) {
      const control = make();
      const tc = control.w.sim.time;
      expect(control.b.debugStartAttack('step', control.w.ctx())).toBe(true);
      const { portal: q } = show(control, tc);
      const s = make();
      const t = s.w.sim.time;
      expect(s.b.debugStartAttack('step', s.w.ctx())).toBe(true);
      for (let i = 0; i < 160 && after(s.w, 'swipe', t, (e) => e.p.ownerId !== s.b.id).length < 2; i++) s.w.step(emptyInput());
      s.w.sim.physics.setDynamicSolids([solid(box3(q.x - 0.78, -0.01, q.z - 0.78, q.x + 0.78, h, q.z + 0.78), 'stone', 'shallow lift')]);
      const { portal, tq } = show(s, t);
      s.w.run(5 * DT);
      s.w.sim.physics.setDynamicSolids([]);
      const r = outcome(s, tq);
      rows.push(`${Math.round(h * 100)} cm (point y ${portal.y.toFixed(3)}): ${r.cancel ? 'cancelled' : r.cut ? `cut at y ${r.cutY?.toFixed(2)}` : 'neither'}`);
      if (h > 0.05) {
        expect(r.cancel, `${h}`).toBe(true);
        expect(r.cut, `${h}`).toBe(false);
      } else expect(r.cut, `${h}`).toBe(true);
    }
    console.log(`[reviewE6] shallow platforms retracted on tell tick 5 — ${rows.join(' · ')}`);
  });

  it("(review of c1a24fa) a PLAYER-owned ground patch lit on the shown point mid-tell neither cancels nor moves him: he cuts from the point and burns", () => {
    const s = make();
    const t = s.w.sim.time;
    expect(s.b.debugStartAttack('step', s.w.ctx())).toBe(true);
    const { portal, tq } = show(s, t);
    s.w.run(6 * DT);
    const hp0 = s.b.hp();
    fireField(s.w.sim.physics).ignite(s.w.ctx(), { ownerId: s.p.id, faction: 'player', pos: { ...portal }, radius: 0.95, duration: 5, hitKind: 'fire' });
    const r = outcome(s, tq);
    s.w.run(1.5);
    const cut = after(s.w, 'swipe', tq, (e) => e.p.ownerId === s.b.id)[0];
    const from = cut ? Math.hypot((cut.p.pos as Vec3).x - portal.x, (cut.p.pos as Vec3).z - portal.z) : -1;
    console.log(`[reviewE6] player fire on the point at tell tick 6: cancelled ${r.cancel}, cut ${r.cut} from ${from.toFixed(3)} m of the point; his hp ${hp0.toFixed(1)} → ${s.b.hp().toFixed(1)}`);
    expect(r.cancel).toBe(false);
    expect(r.cut).toBe(true);
    expect(from).toBeLessThanOrEqual(0.1);
    expect(s.b.hp()).toBeLessThan(hp0);
  });
});
