// BREAKING THE TRUCE COSTS ITS SHELTER (the Mechanics Lead's ruling on the rim dance, be38b68a): for 4 s after a hit of his
// damages or wakes a hunt member, the glade shelters him no longer — marks open, cuts land on him inside it, each with its
// full warning; each further such hit restarts it; when it runs out with him inside, the shelter returns (a cut already
// telegraphed may land). A refused hit breaks nothing. The real player, the fixture field's glade (0, 45) r 8.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { HUNT_TRUCE } from './hunt';
import { at, GLADE, huntField, huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 300_000;
const EDGE = GLADE.pos.z + GLADE.radius; // (the north rim, z 53)

interface Run { releases: number; hunterHits: number; kills: number; pips: number; died: boolean; tells: number; firstCutAfterHit: number[]; trace: number; broken: number; restored: number; deathsUnanswered: number; quietAfter: number; hitsAfterRestore: number }

/** The rim loop: he steps 0.3 m out over the north rim, throws (or casts) at the nearest hunter north of him, steps back
 *  0.5 m in, waits `wait` s inside; `loops` (Infinity: until `seconds`). Then he stays inside. */
function rim(kind: 'throw' | 'fire', o: { activation?: boolean; seconds?: number; loops?: number; wait?: number; depth?: number } = {}): Run {
  const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 66), at(6, 0, 70), at(-6, 0, 74)] });
  const w = huntWorldReal(f.level, at(0, 0, EDGE - 0.5), 0, { activation: o.activation ?? true }) as B;
  const p = w.player as B;
  p.health.hp = p.health.max = 6;
  if (kind === 'fire') p.combat.grantAbility('fire');
  const hp0 = p.hp();
  const r: Run = { releases: 0, hunterHits: 0, kills: 0, pips: 0, died: false, tells: 0, firstCutAfterHit: [], trace: 0, broken: 0, restored: 0, deathsUnanswered: 0, quietAfter: -1, hitsAfterRestore: 0 };
  const ids = new Set((w.hunters as B[]).map((h) => h.id));
  const groupOf = new Map((w.hunters as B[]).map((h) => [h.id, h.groupId]));
  const answered = new Set<number>(); // groups that have telegraphed at him
  let lastHisHit = -99, lastRestore = -99;
  w.sim.events.on('enemyTelegraph', (e: B) => {
    r.tells++;
    answered.add(groupOf.get(e.enemyId) ?? -1);
  });
  w.sim.events.on('throw', (e: B) => e.ownerId === p.id && r.releases++);
  w.sim.events.on('hit', (e: B) => {
    if (e.attackerId === p.id && ids.has(e.targetId) && e.damage > 0) {
      r.hunterHits++;
      lastHisHit = w.sim.time;
      if (e.killed) {
        r.kills++;
        if (!answered.has(groupOf.get(e.targetId) ?? -2)) r.deathsUnanswered++;
      }
    }
    if (e.targetId === p.id && e.damage > 0) {
      if (lastHisHit > -99) r.firstCutAfterHit.push(w.sim.time - lastHisHit);
      if (lastRestore > lastHisHit) r.hitsAfterRestore++;
    }
  });
  w.sim.events.on('huntTruce' as never, (e: B) => {
    if (e.state === 'broken') r.broken++;
    else {
      r.restored++;
      lastRestore = w.sim.time;
    }
  });
  const aim = (actions: B[] = [], down: B[] = [], yaw = 0) => {
    const i = scriptedInput(down, actions, [], yaw);
    const t = (w.hunters as B[]).filter((h) => h.alive() && !h.isDead()).sort((a, b) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z))[0];
    const eye: Vec3 = { x: p.pos.x, y: p.pos.y + 1.55, z: p.pos.z };
    i.cameraPos = { x: eye.x - Math.sin(yaw) * 3, y: eye.y + 0.8, z: eye.z - Math.cos(yaw) * 3 };
    const tx = (t ? t.pos.x : 0) - eye.x, ty = (t ? t.pos.y + 1 : eye.y) - eye.y, tz = (t ? t.pos.z : 80) - eye.z, tl = Math.hypot(tx, ty, tz) || 1;
    i.aimDir = { x: tx / tl, y: ty / tl, z: tz / tl };
    return i;
  };
  let phase: 'out' | 'throw' | 'in' | 'wait' | 'stay' = 'out', phaseT = 0, rel0 = 0, loops = 0;
  const N = Math.round((o.seconds ?? 180) / FIXED_DT);
  let h = 0;
  for (let n = 0; n < N && p.alive(); n++) {
    const t = w.sim.time, z = p.pos.z;
    if (phase === 'out') {
      if (z >= EDGE + 0.3) {
        phase = 'throw';
        phaseT = t;
        rel0 = r.releases;
        w.step(aim([kind === 'fire' ? 'ability2' : 'throw']));
      } else w.step(aim([], ['forward']));
    } else if (phase === 'throw') {
      if (r.releases > rel0 || t - phaseT > 2) phase = 'in';
      w.step(aim());
    } else if (phase === 'in') {
      if (z <= EDGE - (o.depth ?? 0.5)) {
        phase = ++loops >= (o.loops ?? Infinity) ? 'stay' : 'wait';
        phaseT = t;
      }
      w.step(aim([], ['back']));
    } else if (phase === 'wait') {
      if (t - phaseT >= (o.wait ?? 2)) phase = 'out';
      w.step(aim());
    } else w.step(aim([], z > EDGE - (o.depth ?? 0.5) ? ['back'] : [])); // (stays inside: a knockback toward the rim is walked back)
    const s = (w.hunters as B[]).map((q) => `${q.id}:${q.pos.x},${q.pos.z},${q.hp()}`).join(';') + `|${p.pos.x},${p.pos.z},${p.hp()}`;
    for (let k = 0; k < s.length; k++) h = (Math.imul(h, 31) + s.charCodeAt(k)) | 0;
  }
  r.trace = h >>> 0;
  r.pips = hp0 - p.hp();
  r.died = !p.alive();
  r.quietAfter = lastRestore;
  return r;
}

describe('BREAKING THE TRUCE COSTS ITS SHELTER', () => {
  for (const kind of ['throw', 'fire'] as const)
    it(`the rim loop with ${kind === 'throw' ? 'shurikens' : 'Ink Fire'} for 3 minutes is no longer free: he is struck inside the glade after his hits, each cut fully warned; no hunter dies unanswered`, () => {
      const r = rim(kind);
      console.log(`[shelter ${kind}] releases ${r.releases} · his hits on hunters ${r.hunterHits} · kills ${r.kills} (unanswered ${r.deathsUnanswered}) · pips lost ${r.pips}${r.died ? ' DIED' : ''} · telegraphs at him ${r.tells} · his cuts taken after his hits at ${r.firstCutAfterHit.map((x) => x.toFixed(2)).join(' ') || '-'} s · truce broken ${r.broken}× restored ${r.restored}×`);
      expect(r.hunterHits).toBeGreaterThan(0);
      expect(r.broken).toBeGreaterThan(0);
      expect(r.firstCutAfterHit.length).toBeGreaterThan(0); // (the loop is no longer free: cuts land on him inside)
      expect(r.deathsUnanswered).toBe(0);
    }, BACKSTOP);
  it('one throw, then 10 s and 60 s more inside: one answer while broken, then the shelter is back and holds', () => {
    const r = rim('throw', { loops: 1, seconds: 75, depth: 2 });
    console.log(`[shelter once] his hits ${r.hunterHits} · telegraphs ${r.tells} · his cuts taken at ${r.firstCutAfterHit.map((x) => x.toFixed(2)).join(' ') || '-'} s after his hit · truce broken ${r.broken}× restored ${r.restored}× · cuts taken after the shelter returned (beyond a telegraph already open) ${r.hitsAfterRestore}`);
    expect(r.broken).toBe(1);
    expect(r.restored).toBe(1);
    expect(r.tells).toBeGreaterThan(0);
    for (const d of r.firstCutAfterHit) expect(d).toBeLessThanOrEqual(HUNT_TRUCE.breakFor + 0.8 + 1e-6); // (a cut telegraphed while broken may land after)
    expect(r.hitsAfterRestore).toBe(0);
  }, BACKSTOP);
  it('a REFUSED hit breaks nothing: a throw from outside the bounds at a sleeper beyond the answer range', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 60)] });
    const w = huntWorldReal(f.level, at(0, 0, 95), Math.PI, { activation: true }) as B; // (outside the bounds, ±90)
    const p = w.player as B;
    let broken = 0;
    w.sim.events.on('huntTruce' as never, () => broken++);
    const i = scriptedInput([], ['throw'], [], Math.PI);
    i.cameraPos = { x: 0, y: p.pos.y + 2.4, z: 98 };
    i.aimDir = { x: 0, y: -0.03, z: -1 };
    for (let n = 0; n < 10; n++) w.step(scriptedInput());
    w.step(i);
    for (let n = 0; n < 120; n++) w.step(scriptedInput());
    const h = w.hunters[0] as B;
    console.log(`[shelter refused] hunter hp ${h.hp()} (36: refused) · truce broken events ${broken} · broken now ${w.ctl()?.truceBroken(w.sim.time)}`);
    expect(h.hp()).toBe(36);
    expect(broken).toBe(0);
  }, BACKSTOP);
  it('the loop is identical with activation on and off', () => {
    const on = rim('throw', { activation: true, seconds: 40 }), off = rim('throw', { activation: false, seconds: 40 });
    console.log(`[shelter on/off] #${on.trace.toString(16)} / #${off.trace.toString(16)}`);
    expect(on.trace).toBe(off.trace);
  }, BACKSTOP);
});
