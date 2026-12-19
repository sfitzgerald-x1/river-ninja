// The cast-break rule with the REAL player and the production kit (abilities on main): EMPRESS.levitate.breakShurikens
// thrown hits in ONE levitation break her cast — a shuriken counts 1, a DIRECT production Fire ABILITY.fire.castBreakWeight,
// a Fire that reaches her only by its burst's splash 0; hits outside the levitation do not carry over. The production
// Fire's push: none while she levitates; on a pillar top the per-tick ledge guard keeps her up.
import { describe, expect, it } from 'vitest';
import { type Action, type HitInfo } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { ABILITY, EMPRESS } from '../shared/tuning';
import { empressCourt } from './court';
import { court, type Court } from './testkit';

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const e = (w: Court) => w.empress as unknown as Any;
const act = (w: Court) => w.empress.debug().act as string;
const heal = (w: Court) => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
const lev = (w: Court) => act(w) === 'rise' || act(w) === 'charge';

interface Seen {
  kind: string;
  splash: boolean;
  thrown: boolean;
  lev: boolean;
}
function setup() {
  return setupWith(false);
}
function setupWith(heavies: boolean) {
  const w = court({ level: empressCourt({ heavies }), playerAt: { x: 0, y: 0, z: -1 } });
  w.kit.combat.grantAbility!('fire');
  w.empress.force = 'fan';
  const seen: Seen[] = [];
  const emp = w.empress as unknown as { receiveHit(hit: HitInfo, ctx: unknown): unknown };
  const orig = emp.receiveHit.bind(emp);
  emp.receiveHit = (hit, ctx) => {
    const h = hit as HitInfo & { splash?: boolean; thrown?: boolean };
    if (hit.attackerId === w.player.id) seen.push({ kind: hit.kind, splash: !!h.splash, thrown: !!h.thrown, lev: lev(w) });
    return orig(hit, ctx);
  };
  w.step();
  w.engage();
  return { w, seen };
}
/** One step of the real player standing still, aiming at `aim` (her chest by default), pressing `press`. */
function step(w: Court, press: Action[] = [], aim?: Vec3) {
  const p = w.player.pos;
  const q = aim ?? { x: w.empress.pos.x, y: w.empress.pos.y + 0.9, z: w.empress.pos.z };
  const yaw = Math.atan2(q.x - p.x, q.z - p.z);
  const input = scriptedInput([], press, [], yaw);
  input.cameraPos = { ...p, y: p.y + 1.1 };
  const v = { x: q.x - p.x, y: q.y - input.cameraPos.y, z: q.z - p.z };
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  input.aimDir = { x: v.x / l, y: v.y / l, z: v.z / l };
  w.step(input);
  heal(w);
}
/** Run until she levitates (the player standing ≥ 8 m off so she casts), then hold her charge open while `fn` runs. */
function untilLevitating(w: Court) {
  for (let i = 0; i < 900 && act(w) !== 'charge'; i++) step(w);
  expect(act(w)).toBe('charge');
}
/** Throw a sequence of verbs at the levitating Empress, each after the previous one has reached her (charge held open). */
function volley(w: Court, seen: Seen[], verbs: ('S' | 'F')[]) {
  const g = e(w);
  for (const v of verbs) {
    const n = seen.length;
    let pressed = false;
    for (let i = 0; i < 120 && seen.length === n && lev(w); i++) {
      if (act(w) === 'charge') g.actT = Math.min(g.actT as number, 0.2); // hold the charge open: every hit inside ONE levitation
      step(w, pressed ? [] : [v === 'S' ? 'throw' : 'ability2']);
      pressed = true;
    }
  }
}
function release(w: Court) {
  for (let i = 0; i < 240 && lev(w); i++) step(w);
}

describe('the cast-break rule with the real player and the production kit', () => {
  it(`EMPRESS.levitate.breakShurikens (${EMPRESS.levitate.breakShurikens}) thrown hits break a cast: a shuriken 1, a DIRECT Fire ABILITY.fire.castBreakWeight (${ABILITY.fire.castBreakWeight}); one short does not`, () => {
    const rows: string[] = [];
    const cases: [string, ('S' | 'F')[], boolean][] = [
      ['4 shurikens', ['S', 'S', 'S', 'S'], true],
      ['3 shurikens', ['S', 'S', 'S'], false],
      ['Fire + 2 shurikens', ['F', 'S', 'S'], true],
      ['Fire + 1 shuriken', ['F', 'S'], false],
      ['two Fires', ['F', 'F'], true],
      ['one Fire', ['F'], false],
    ];
    for (const [label, verbs, breaks] of cases) {
      const { w, seen } = setup();
      untilLevitating(w);
      const b0 = w.empress.stats.breaks;
      const n0 = seen.length;
      volley(w, seen, verbs);
      if (!breaks) release(w);
      const got = seen.slice(n0);
      const broke = w.empress.stats.breaks - b0;
      rows.push(`${label}: hits ${got.map((h) => `${h.kind}${h.splash ? '(splash)' : ''}`).join(', ')} → ${broke ? 'BROKEN' : 'not broken'}`);
      expect(got.length).toBe(verbs.length);
      expect(got.every((h) => h.lev && (h.kind !== 'fire' || h.thrown) && !h.splash)).toBe(true); // isThrownHit: a shuriken by its kind, the Fire by `thrown`
      expect(got.map((h) => (h.kind === 'fire' ? 'F' : 'S'))).toEqual(verbs);
      expect(broke).toBe(breaks ? 1 : 0);
    }
    console.log(`break rule:\n  ${rows.join('\n  ')}`);
  });

  it('a Fire that reaches her only by its burst (aimed at the floor short of her) counts none; hits before her levitation do not carry over', () => {
    // splash only: a post 1 m in front of her hides her chest from the player (so the auto-aim cannot pick her); the Fire,
    // aimed at the floor 1.5 m beside the post, bursts there — 3.5 m burst, in clear sight of her body past the post
    const a = setup();
    untilLevitating(a.w);
    const g = e(a.w);
    const P = a.w.player.pos;
    const Q = a.w.empress.pos;
    expect(Math.abs(Q.x - P.x)).toBeLessThan(0.5); // she charges straight ahead of him (+Z): the post is axis-aligned
    a.w.sim.physics.setDynamicSolids([{ id: 996, material: 'stone', box: box3(Q.x - 0.2, 0, Q.z - 1.1, Q.x + 0.2, 6, Q.z - 0.9) }]);
    const floor = { x: Q.x + 1.5, y: 0, z: Q.z - 1 };
    const n0 = a.seen.length;
    const s0 = g.shurikenHits as number;
    let fired = false;
    a.w.sim.events.on('throw', (ev) => {
      if (ev.ownerId === a.w.player.id && ev.kind === 'fireBolt') fired = true;
    });
    // ONE press (a TAP): with the abilities-v2 kit Fire is hold-to-charge, so pressing on every step until the bolt
    // leaves reads as a HOLD (a level-2 bolt whose release re-picks its target — her — and bursts on the post)
    for (let i = 0; i < 90 && a.seen.length === n0; i++) {
      if (act(a.w) === 'charge') g.actT = Math.min(g.actT as number, 0.2);
      step(a.w, i === 0 ? ['ability2'] : [], floor);
    }
    const splash = a.seen.slice(n0);
    const countAfter = (g.shurikenHits as number) - s0;
    release(a.w);
    console.log(`splash only: Fire cast ${fired}; she took ${JSON.stringify(splash)}; her break count rose by ${countAfter}; breaks ${a.w.empress.stats.breaks}`);
    expect(fired).toBe(true);
    expect(splash.length).toBe(1);
    expect(splash[0].kind).toBe('fire');
    expect(splash[0].splash).toBe(true);
    expect(countAfter).toBe(0);
    expect(a.w.empress.stats.breaks).toBe(0);

    // carry-over: three shurikens land while she is on the ground; then one in her levitation → no break
    const b = setup();
    const n1 = b.seen.length;
    for (let k = 0; k < 3; k++) {
      const n = b.seen.length;
      for (let i = 0; i < 90 && b.seen.length === n; i++) step(b.w, i === 0 ? ['throw'] : []);
    }
    const before = b.seen.slice(n1);
    const grounded = before.every((h) => !h.lev);
    untilLevitating(b.w);
    volley(b.w, b.seen, ['S']);
    release(b.w);
    console.log(`carry-over: ${before.length} shurikens before her levitation (all on the ground: ${grounded}), then 1 in it → breaks ${b.w.empress.stats.breaks}`);
    expect(before.length).toBe(3);
    expect(grounded).toBe(true);
    expect(b.w.empress.stats.breaks).toBe(0);
  });

  it("the production Fire's push (10 m/s): none while she levitates; on a pillar top the ledge guard keeps her up", () => {
    // levitating: a direct Fire does not move her
    const a = setup();
    untilLevitating(a.w);
    const g = e(a.w);
    const p0 = { ...a.w.empress.pos };
    const n0 = a.seen.length;
    let drift = 0;
    for (let i = 0; i < 90; i++) {
      if (act(a.w) === 'charge') g.actT = Math.min(g.actT as number, 0.2);
      step(a.w, i === 0 ? ['ability2'] : []);
      drift = Math.max(drift, Math.hypot(a.w.empress.pos.x - p0.x, a.w.empress.pos.z - p0.z));
    }
    const levHit = a.seen.slice(n0);
    // on a pillar top (the 4.5 m pillar at (−12, 9), 1.4 m square), the player 8 m to its side: a direct Fire
    const b = court({ level: empressCourt({ heavies: false }), playerAt: { x: -4, y: 0, z: 9 } });
    b.kit.combat.grantAbility!('fire');
    b.step();
    b.empress.pos = { x: -11.6, y: 4.5, z: 9 };
    const top = { ...b.empress.pos };
    let hitAt = -1;
    let minY = Infinity;
    let maxShift = 0;
    let leftBy = '';
    const seenB: string[] = [];
    const emp = b.empress as unknown as { receiveHit(hit: HitInfo, ctx: unknown): unknown };
    const orig = emp.receiveHit.bind(emp);
    emp.receiveHit = (hit, ctx) => {
      if (hit.attackerId === b.player.id) {
        seenB.push(hit.kind);
        if (hitAt < 0) hitAt = 0;
      }
      return orig(hit, ctx);
    };
    for (let i = 0; i < 120; i++) {
      step(b, i === 0 ? ['ability2'] : []);
      if (hitAt >= 0 && hitAt <= 30) {
        hitAt++;
        const ac = act(b);
        if (ac === 'move' || ac === 'recover' || ac === 'flinch' || ac === 'stagger') {
          minY = Math.min(minY, b.empress.pos.y);
          maxShift = Math.max(maxShift, Math.hypot(b.empress.pos.x - top.x, b.empress.pos.z - top.z));
        } else if (!leftBy && b.empress.pos.y < 4.4) leftBy = ac;
      }
    }
    console.log(`push: levitating — direct Fire hits ${JSON.stringify(levHit.map((h) => h.kind))}, horizontal drift ${drift.toFixed(3)} m; pillar top — hits ${JSON.stringify(seenB)}, pushed ${maxShift.toFixed(2)} m, lowest ${minY.toFixed(2)} m while on foot${leftBy ? `; left the top by her own '${leftBy}'` : ''}`);
    expect(levHit.length).toBe(1);
    expect(drift).toBeLessThan(1e-6);
    expect(seenB).toContain('fire');
    expect(minY).toBeGreaterThan(4.4);
    expect(maxShift).toBeLessThan(0.7);
  });
});
