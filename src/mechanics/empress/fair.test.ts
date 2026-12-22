// EMPRESS-FAIR (the user's friend: "the big flame circle attack is not reactable — it's just instant"; "if there isn't an
// obvious fire wall you can jump over any orange colour on the ground"): REACTION, JUMP and MOVING-PLAYER tests in her real
// journey court (her alone, the game's swinging gate), with the real player and real input.
//   R1  the ring's windup: its band is a WARNING for ringWindup s (cannot hurt), then it lights and closes
//   R1b every shape on the ground under him (never at his feet mid-jump)
//   R1c her burning ground: 0.5 s grace
//   R2  low fire: her ring band, line and patches hurt only feet within hurtHeight (0.6 m) of the terrain
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { PhysicsWorld } from '../../core/physics';
import { EMPRESS } from '../shared/tuning';
import { EMPRESS_AI, type Pattern } from './empress';
import { court } from './testkit';

let base: Level;
let ground: PhysicsWorld; // (built once: the rigs' ground heights, instead of a probe court per rig)
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
  ground = new PhysicsWorld(base);
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const START = { x: -20, z: 226 }; // World Art's repro spot (she at her post (−20, 238), 12 m off)
const W = EMPRESS_AI.ringWindup;
const BAND = EMPRESS.ring.thickness / 2 + 0.3; // his body touches the drawn band: feet within ± 0.8 + 0.3 of its radius

type Hit = { t: number; above: number; pos: Vec3 };
type Tell = { kind: string; t: number; a: Vec3; b?: Vec3; dangerStart?: number; hurtHeight?: number; duration: number };
function rig(pat: Pattern, at = START) {
  const L = level();
  const gy = ground.groundHeight(at.x, at.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: at.x, y: gy, z: at.z }, playerYaw: 0 });
  w.empress.force = pat;
  const hits: Hit[] = [];
  const tells: Tell[] = [];
  w.sim.events.on('hit', (e) => {
    if (e.targetId !== w.player.id || e.kind !== 'enemyFire' || e.attackerId !== w.empress.id) return;
    const b = w.player.bounds();
    const feet = { x: (b.min.x + b.max.x) / 2, y: b.min.y, z: (b.min.z + b.max.z) / 2 };
    hits.push({ t: w.sim.time, above: feet.y - w.sim.physics.groundHeight(feet.x, feet.z, feet.y + 0.05).y, pos: feet });
  });
  w.sim.events.on('groundTell', (e) => {
    if (e.ownerId === w.empress.id) tells.push({ kind: e.kind, t: e.startTime ?? w.sim.time, a: e.a, b: e.b, dangerStart: e.dangerStart, hurtHeight: e.hurtHeight, duration: e.duration });
  });
  w.run(0.05);
  w.engage();
  return { w, hits, tells, gy };
}
const yawTo = (d: { x: number; z: number }) => Math.atan2(d.x, d.z);
/** One input: move along `yaw` at walk (stick 0.45) / run / sprint, or stand; jump pressed / held. */
function inp(o: { yaw?: number; pace?: 'walk' | 'run' | 'sprint' | null; jumpPress?: boolean; jumpHold?: boolean; jumpRelease?: boolean }): InputState {
  const down: Action[] = [];
  if (o.pace) down.push('forward');
  if (o.pace === 'sprint') down.push('sprint');
  if (o.jumpHold) down.push('jump');
  const s = scriptedInput(down, o.jumpPress ? ['jump'] : [], o.jumpRelease ? ['jump'] : [], o.yaw ?? 0);
  if (o.pace === 'walk') s.move = { x: 0, y: 0.45 };
  return s;
}
const untilTell = (r: ReturnType<typeof rig>, kind: string, limit = 12) => {
  for (let i = 0; i < limit * 60 && !r.tells.some((t) => t.kind === kind); i++) r.w.step(inp({}));
  const t = r.tells.find((x) => x.kind === kind);
  if (!t) throw new Error(`no ${kind} tell`);
  return t;
};
const teleport = (r: ReturnType<typeof rig>, p: { x: number; z: number }) => {
  Object.assign(r.w.player.pos, { x: p.x, y: r.w.sim.physics.groundHeight(p.x, p.z, 60).y, z: p.z });
  r.w.player.vel.x = r.w.player.vel.y = r.w.player.vel.z = 0;
  (r.w.empress as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...r.w.player.pos };
};
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const grounded = (r: ReturnType<typeof rig>) => (r.w.player as unknown as { motor: { grounded: boolean } }).motor.grounded;
const ringR = (tell: Tell, t: number) => Math.max(0, Math.min(EMPRESS.ring.outer, EMPRESS.ring.outer * (1 - (t - (tell.t + W)) / EMPRESS.ring.closeTime)));

describe('EMPRESS-FAIR REACTION: no shape of hers hurts before its dangerStart after it is first drawn', () => {
  it('the ring: published as a warning W before it lights (dangerStart = W, duration = W + its closing, hurtHeight 0.6); a player standing in its band at the warning is hit no sooner than W later', () => {
    const r = rig('ring');
    const tell = untilTell(r, 'fireRing');
    expect(tell.dangerStart).toBeCloseTo(W, 9);
    expect(tell.duration).toBeCloseTo(W + EMPRESS.ring.closeTime, 9);
    expect(tell.hurtHeight).toBe(EMPRESS_AI.hurtHeight);
    // the worst place: ON the band at the warning (8 m from the fixed centre), standing still
    teleport(r, { x: tell.a.x + 8, z: tell.a.z });
    for (let i = 0; i < 60 * 1.2; i++) r.w.step(inp({}));
    console.log(`[fair] ring: warning at ${tell.t.toFixed(3)}, hits on the band at ${r.hits.map((h) => (h.t - tell.t).toFixed(3)).join(', ')} s after it`);
    expect(r.hits.length).toBe(1);
    expect(r.hits[0].t - tell.t).toBeGreaterThanOrEqual(W - 1e-6);
  });

  for (const [pace, dir] of [['run', 1], ['run', -1], ['walk', 1], ['walk', -1]] as const)
    it(`the ring: standing in its band at the warning's first tick, he starts to ${pace} ${dir > 0 ? 'outward' : 'inward'} 0.4 s later: ${pace === 'run' ? 'not hit as it lights' : '(recorded)'}`, () => {
      const r = rig('ring');
      const tell = untilTell(r, 'fireRing');
      teleport(r, { x: tell.a.x + 8, z: tell.a.z });
      const yaw = yawTo({ x: dir, z: 0 });
      const t0 = r.w.sim.time;
      let hitAtLight = false;
      for (let i = 0; i < 60 * (W + 0.3); i++) {
        r.w.step(inp(r.w.sim.time - t0 >= 0.4 - 1e-9 ? { yaw, pace } : {}));
        if (r.hits.length && r.hits[0].t <= tell.t + W + 0.3) hitAtLight = true;
      }
      console.log(`[fair] ring band, ${pace} ${dir > 0 ? 'out' : 'in'} after 0.4 s: at the light he is ${Math.abs(dist(r.w.player.pos, tell.a) - 8).toFixed(2)} m off the band's radius; hit as it lights: ${hitAtLight}`);
      if (pace === 'run') expect(hitAtLight).toBe(false);
    });

  it('the line: published 0.5 s before it lights (dangerStart 0.5, hurtHeight 0.6); a player standing on its lane is hit no sooner than 0.5 s later', () => {
    const r = rig('line');
    const tell = untilTell(r, 'fireLine');
    expect(tell.dangerStart).toBeCloseTo(EMPRESS.line.telegraph, 9);
    expect(tell.hurtHeight).toBe(EMPRESS_AI.hurtHeight);
    const mid = { x: (tell.a.x + tell.b!.x) / 2, z: (tell.a.z + tell.b!.z) / 2 };
    teleport(r, mid);
    for (let i = 0; i < 60; i++) r.w.step(inp({}));
    console.log(`[fair] line: hits ${r.hits.map((h) => (h.t - tell.t).toFixed(3)).join(', ')} s after its tell`);
    expect(r.hits.length).toBeGreaterThanOrEqual(1);
    expect(r.hits[0].t - tell.t).toBeGreaterThanOrEqual(EMPRESS.line.telegraph - 1e-6);
  });

  it('her burning ground that appears under a body does nothing for 0.5 s (its fireZone carries dangerStart 0.5 and hurtHeight 0.6)', () => {
    const r = rig('fan');
    const zones: { t: number; dangerStart?: number; hurtHeight?: number }[] = [];
    r.w.sim.events.on('fireZone', (e) => {
      if (e.ownerId === r.w.empress.id) zones.push({ t: r.w.sim.time, dangerStart: e.dangerStart, hurtHeight: e.hurtHeight });
    });
    r.w.run(0.5);
    (r.w.empress as unknown as { ignite(ctx: unknown, p: Vec3, rad: number): number | null }).ignite(r.w.ctx(), { ...r.w.player.pos }, 1.2);
    const t0 = r.w.sim.time;
    const n0 = r.hits.length;
    for (let i = 0; i < 60; i++) r.w.step(inp({}));
    const mine = r.hits.slice(n0);
    console.log(`[fair] patch under him: first tick ${mine.length ? (mine[0].t - t0).toFixed(3) : '-'} s after it appeared`);
    expect(zones[0].dangerStart).toBe(EMPRESS_AI.patchGrace);
    expect(zones[0].hurtHeight).toBe(EMPRESS_AI.hurtHeight);
    expect(mine.length).toBeGreaterThanOrEqual(1);
    expect(mine[0].t - t0).toBeGreaterThanOrEqual(EMPRESS_AI.patchGrace - 1e-6);
  });
});

describe('EMPRESS-FAIR two of her patches under a standing player at different times', () => {
  it("a line's disc, then a fan patch 0.3 s later, both under him: each ticks no earlier than 0.5 s after ITS OWN appearance; no more ticks than the shared 1 s cooldown allows", () => {
    const r = rig('fan');
    r.w.run(0.5);
    const E = r.w.empress as unknown as { ignite(ctx: unknown, p: Vec3, rad: number): number | null; castCd: number };
    const hold = () => (E.castCd = 99);
    hold();
    const n0 = r.hits.length;
    const t0 = r.w.sim.time;
    E.ignite(r.w.ctx(), { ...r.w.player.pos }, EMPRESS.line.halfWidth); // a line's disc
    for (let i = 0; i < 18; i++) {
      hold();
      r.w.step(inp({}));
    }
    const t1 = r.w.sim.time;
    E.ignite(r.w.ctx(), { ...r.w.player.pos }, 1.2); // a fan patch, 0.3 s later
    for (let i = 0; i < 60 * 2.2; i++) {
      hold();
      r.w.step(inp({}));
    }
    const ticks = r.hits.slice(n0).map((h) => h.t);
    console.log(`[fair] two patches: first at +0.00 s, second at +${(t1 - t0).toFixed(2)} s; ticks at ${ticks.map((t) => '+' + (t - t0).toFixed(2)).join(', ')} s`);
    expect(ticks.length).toBeGreaterThanOrEqual(1);
    expect(ticks[0] - t0, 'no tick before the first patch has been there 0.5 s').toBeGreaterThanOrEqual(EMPRESS_AI.patchGrace - 1e-6);
    for (let k = 1; k < ticks.length; k++) expect(ticks[k] - ticks[k - 1], 'the shared cooldown').toBeGreaterThanOrEqual(1.0 - 1e-6);
    expect(ticks.length, 'at most one a second').toBeLessThanOrEqual(Math.floor((r.w.sim.time - t0 - EMPRESS_AI.patchGrace) / 1.0) + 1);
  });
  it('the fan patch alone appearing 0.3 s into an older patch\'s warning is not delayed by it, and never ticks before its own 0.5 s', () => {
    const r = rig('fan');
    r.w.run(0.5);
    const E = r.w.empress as unknown as { ignite(ctx: unknown, p: Vec3, rad: number): number | null; castCd: number };
    E.castCd = 99;
    const n0 = r.hits.length;
    // the older patch beside him (not under him), then the fan patch under him
    E.ignite(r.w.ctx(), { x: r.w.player.pos.x + 2.5, y: r.w.player.pos.y, z: r.w.player.pos.z }, 1.2);
    for (let i = 0; i < 18; i++) {
      E.castCd = 99;
      r.w.step(inp({}));
    }
    const t1 = r.w.sim.time;
    E.ignite(r.w.ctx(), { ...r.w.player.pos }, 1.2);
    for (let i = 0; i < 60; i++) {
      E.castCd = 99;
      r.w.step(inp({}));
    }
    const ticks = r.hits.slice(n0).map((h) => h.t);
    expect(ticks.length).toBeGreaterThanOrEqual(1);
    expect(ticks[0] - t1).toBeGreaterThanOrEqual(EMPRESS_AI.patchGrace - 1e-6);
    expect(ticks[0] - t1).toBeLessThan(EMPRESS_AI.patchGrace + 0.05);
  });
});

/** Seconds of feet above hurtHeight a held jump gives: the window a jump can carry him over low fire. */
const TRIES = Array.from({ length: 20 }, (_, k) => 0.06 + (0.14 * k) / 19); // jump pressed this long before contact (s)

describe('EMPRESS-FAIR JUMP: low fire (feet within 0.6 m of the terrain) — a held jump clears it, a tap does not', () => {
  it('the ring\'s band closing on a player standing at its centre: a held jump begun as it arrives (20 timings, 0.06–0.20 s before contact) clears it 20 / 20; a tap jump is hit', { timeout: 120_000 }, () => {
    const rows: string[] = [];
    let held = 0;
    for (const T of [...TRIES, -1]) {
      const r = rig('ring');
      const tell = untilTell(r, 'fireRing');
      teleport(r, tell.a);
      const contact = tell.t + W + (EMPRESS.ring.outer - BAND) / (EMPRESS.ring.outer / EMPRESS.ring.closeTime);
      const tap = T < 0;
      const press = contact - (tap ? 0.13 : T);
      let pressed = false;
      for (let i = 0; i < 60 * (W + 2); i++) {
        const now = r.w.sim.time;
        const go = !pressed && now >= press - 1e-9;
        if (go) pressed = true;
        r.w.step(inp({ jumpPress: go, jumpHold: pressed && !tap, jumpRelease: tap && pressed && now >= press + 1 / 60 - 1e-9 && now < press + 2 / 60 }));
      }
      if (tap) {
        rows.push(`tap: ${r.hits.length} hit(s)`);
        expect(r.hits.length, 'a tap jump is hit').toBeGreaterThanOrEqual(1);
      } else {
        if (r.hits.length) held++;
        for (const h of r.hits) expect(h.above).toBeLessThanOrEqual(EMPRESS_AI.hurtHeight + 1e-6);
      }
    }
    console.log(`[fair] ring jump at the centre: held hit in ${held} of 20; ${rows.join('')}`);
    expect(held).toBe(0);
  });

  // (outward only: crossing INWARD puts him inside a closing ring — it reaches him again; and a band overtaking a walker
  // from behind (he 3.5 m/s inward, it 5 m/s) touches him for ≈ 1.5 s, longer than any jump: his answer is to turn and meet it)
  for (const [pace, dir] of [['walk', 1], ['run', 1], ['sprint', 1]] as const)
    it(`the ring's band, crossing it at a ${pace} outward (from its centre): a held jump begun as he reaches it (20 timings) clears it 20 / 20`, { timeout: 120_000 }, () => {
      let hitN = 0;
      const speed = pace === 'walk' ? 3.5 : pace === 'run' ? 8.5 : 12.5;
      for (const T of TRIES) {
        const r = rig('ring');
        const tell = untilTell(r, 'fireRing');
        const yaw = yawTo({ x: dir, z: 0 });
        // he starts so that he meets the band after it lights (outward from the centre; inward from 11 m out)
        const startD = dir > 0 ? 0 : 11.5;
        teleport(r, { x: tell.a.x + startD, z: tell.a.z });
        // wait for the light, then go
        while (r.w.sim.time < tell.t + W - 1e-9) r.w.step(inp({}));
        let pressed = false;
        const t0 = r.w.sim.time;
        for (let i = 0; i < 60 * 2; i++) {
          const now = r.w.sim.time;
          const d = dist(r.w.player.pos, tell.a);
          const rr = ringR(tell, now);
          // predicted time to contact at the relative speed (he at ±speed, the band closing at 5 m/s)
          const rel = dir > 0 ? speed + 5 : speed - 5;
          const gap = dir > 0 ? rr - BAND - d : d - (rr + BAND);
          const go = !pressed && now > t0 && gap <= rel * T + 1e-9;
          if (go) pressed = true;
          // across the band and landed: he stops (running on would cross the closing band a second time)
          const past = pressed && grounded(r) && (dir > 0 ? d > rr + BAND : d < rr - BAND);
          r.w.step(past ? inp({}) : inp({ yaw, pace, jumpPress: go, jumpHold: pressed }));
          if (rr <= 0.05) break;
        }
        if (r.hits.length) {
          hitN++;
          if (hitN <= 3) console.log(`[fair]   crossed ${pace} ${dir > 0 ? 'out' : 'in'} T ${T.toFixed(2)}: hit at +${(r.hits[0].t - tell.t - W).toFixed(3)} s after the light, ${dist(r.hits[0].pos, tell.a).toFixed(2)} m from the centre, feet +${r.hits[0].above.toFixed(2)}; pressed ${pressed}`);
        }
        for (const h of r.hits) expect(h.above).toBeLessThanOrEqual(EMPRESS_AI.hurtHeight + 1e-6);
      }
      console.log(`[fair] ring band crossed at a ${pace} ${dir > 0 ? 'out' : 'in'}, held jump as he reaches it: hit in ${hitN} of 20`);
      expect(hitN).toBe(0);
    });

  it('the line: a held jump begun as it lights (20 timings, 0.06–0.20 s before) clears it 20 / 20; a tap is hit', { timeout: 120_000 }, () => {
    let held = 0;
    let tapHits = 0;
    for (const T of [...TRIES, -1]) {
      const r = rig('line');
      const tell = untilTell(r, 'fireLine');
      teleport(r, { x: (tell.a.x + tell.b!.x) / 2, z: (tell.a.z + tell.b!.z) / 2 });
      const lightAt = tell.t + EMPRESS.line.telegraph;
      const tap = T < 0;
      const press = lightAt - (tap ? 0.1 : T);
      let pressed = false;
      const n0 = r.hits.length;
      for (let i = 0; i < 60 * 1.0; i++) {
        const now = r.w.sim.time;
        const go = !pressed && now >= press - 1e-9;
        if (go) pressed = true;
        r.w.step(inp({ jumpPress: go, jumpHold: pressed && !tap, jumpRelease: tap && pressed && now >= press + 1 / 60 - 1e-9 && now < press + 2 / 60 }));
      }
      // the line's own hit is at its light; its discs' burn (grace 0.5) is not counted here
      const lineHits = r.hits.slice(n0).filter((h) => Math.abs(h.t - lightAt) < 0.05);
      if (tap) tapHits = lineHits.length;
      else if (lineHits.length) held++;
    }
    console.log(`[fair] line jump: held hit in ${held} of 20; tap hit ${tapHits}`);
    expect(held).toBe(0);
    expect(tapHits).toBeGreaterThanOrEqual(1);
  });

  it('a patch: a player jumping (held, again on each landing) in it for 3 s is never ticked; one tap-jumping in it is', () => {
    const out: string[] = [];
    const res: Record<string, number> = {};
    for (const mode of ['held', 'tap'] as const) {
      const r = rig('fan');
      r.w.run(0.5);
      (r.w.empress as unknown as { ignite(ctx: unknown, p: Vec3, rad: number): number | null }).ignite(r.w.ctx(), { ...r.w.player.pos }, 1.8);
      const n0 = r.hits.length;
      const t0 = r.w.sim.time;
      let k = 0;
      for (let i = 0; i < 60 * 3; i++) {
        (r.w.empress as unknown as { castCd: number }).castCd = 99; // (her casts held: only the patch can touch him)
        const press = grounded(r) && k++ % 2 === 0;
        r.w.step(inp({ jumpPress: press, jumpHold: mode === 'held', jumpRelease: mode === 'tap' && !press }));
      }
      const ticks = r.hits.length - n0;
      out.push(`${mode}: ${ticks} ticks${ticks ? ` (first at ${(r.hits[n0].t - t0).toFixed(2)} s, feet +${r.hits[n0].above.toFixed(2)})` : ''}`);
      res[mode] = ticks;
    }
    console.log(`[fair] patch jumping: ${out.join(', ')}`);
    expect(res.held).toBe(0);
    expect(res.tap).toBeGreaterThanOrEqual(1);
  });

  it("World Art's airborne releases (ring and line cast while he is mid-jump): every shape on the floor under him; nothing hits his feet more than 0.6 m over the terrain", () => {
    const out: string[] = [];
    for (const pat of ['ring', 'line'] as const) {
      const r = rig(pat);
      // he jumps (held) again on every landing, through her whole cast and its fire
      let k = 0;
      for (let i = 0; i < 60 * 8; i++) {
        const press = grounded(r) && k++ % 2 === 0;
        r.w.step(inp({ jumpPress: press, jumpHold: true }));
      }
      const tell = r.tells.find((t) => t.kind === (pat === 'ring' ? 'fireRing' : 'fireLine'))!;
      const floor = r.w.sim.physics.groundHeight(tell.a.x, tell.a.z, tell.a.y + 0.05).y;
      out.push(`${pat}: its plane ${(tell.a.y - floor).toFixed(3)} m over the floor; ${r.hits.length} hits, highest feet ${r.hits.length ? Math.max(...r.hits.map((h) => h.above)).toFixed(2) : '-'} m`);
      expect(Math.abs(tell.a.y - floor)).toBeLessThan(0.02);
      for (const h of r.hits) expect(h.above).toBeLessThanOrEqual(EMPRESS_AI.hurtHeight + 1e-6);
    }
    console.log(`[fair] airborne: ${out.join(' · ')}`);
  });
});

describe('EMPRESS-FAIR one ring, one hit', () => {
  it('a ring gives ONE hit per cast to a body it touches: a body held IN its closing band for 1.2 s (as a walker it overtakes from behind is touched for ≈ 1.5 s) loses 1 pip, not one per tick', () => {
    const r = rig('ring');
    const tell = untilTell(r, 'fireRing');
    while (r.w.sim.time < tell.t + W - 1e-9) r.w.step(inp({}));
    let touchedFor = 0;
    for (let i = 0; i < 60 * 1.2; i++) {
      // held on the band's centreline as it closes (the knock of its hit would carry a real walker out sooner)
      teleport(r, { x: tell.a.x + Math.max(0.5, ringR(tell, r.w.sim.time)), z: tell.a.z });
      if (Math.abs(dist(r.w.player.pos, tell.a) - ringR(tell, r.w.sim.time)) <= BAND) touchedFor += 1 / 60;
      r.w.step(inp({}));
    }
    const ringHits = r.hits.filter((h) => h.t >= tell.t + W - 1e-6 && h.t <= tell.t + W + EMPRESS.ring.closeTime + 1e-6);
    console.log(`[fair] held in the closing band: touched for ${touchedFor.toFixed(2)} s, ring hits ${ringHits.length}`);
    expect(touchedFor).toBeGreaterThan(1.0);
    expect(ringHits.length).toBe(1);
  });
});

describe('EMPRESS-FAIR THE MOVING PLAYER (World Art): a straight-line runner reaches the band about as it lights', () => {
  // four directions, each from a start with a clear straight run of ≥ 13 m across her court (no plinth, wall or her body
  // in the way: a runner who stops against a plinth is not the case this pins)
  const DIRS = [
    { d: { x: 1, z: 0 }, from: { x: -32, z: 232 } },
    { d: { x: -1, z: 0 }, from: { x: -8, z: 232 } },
    { d: { x: 0, z: 1 }, from: { x: -24, z: 219 } },
    { d: { x: 0, z: -1 }, from: { x: -24, z: 245 } },
  ];
  // (one test per speed AND direction — each was a quarter of one 30 s+ test on a loaded CI shard — with a backstop timeout)
  for (const speed of [8.5, 12.5] as const)
   for (const D of DIRS)
    it(`at ${speed} m/s heading (${D.d.x}, ${D.d.z}): (a) stopping or turning back 0.3 s after the warning: not hit as it lights; (b) a held jump as he reaches the band: clears it 20 / 20; (c) no reaction: recorded`, { timeout: 120_000 }, () => {
      const pace = speed > 10 ? 'sprint' : 'run';
      const rows: string[] = [];
      let bHits = 0;
      let aHits = 0;
      const fails: string[] = [];
      for (const { d: dvec, from } of [D]) {
        const yaw = yawTo(dvec);
        // (a) stop, and turn back
        for (const react of ['stop', 'back'] as const) {
          const r = rig('ring', from);
          const pre = untilRunning(r, yaw, pace);
          const tell = pre.tell;
          const t0 = r.w.sim.time;
          let hitAtLight = false;
          for (let i = 0; i < 60 * (W + 0.35); i++) {
            const late = r.w.sim.time - t0 >= 0.3 - 1e-9;
            r.w.step(late ? (react === 'stop' ? inp({}) : inp({ yaw: yaw + Math.PI, pace })) : inp({ yaw, pace }));
            if (r.hits.some((h) => h.t <= tell.t + W + 0.3)) hitAtLight = true;
          }
          if (hitAtLight) aHits++;
          rows.push(`${dvec.x},${dvec.z} ${react}: ${hitAtLight ? 'HIT' : 'clear'}`);
        }
        // (b) running on, a held jump as he reaches the band (20 timings)
        for (const T of TRIES) {
          const r = rig('ring', from);
          const { tell } = untilRunning(r, yaw, pace);
          let pressed = false;
          for (let i = 0; i < 60 * (W + 1.2); i++) {
            const now = r.w.sim.time;
            const d = dist(r.w.player.pos, tell.a);
            // contact: feet within BAND of the radius once it is lit (before the light the band waits at 8 m)
            // first contact ahead (he running on at `speed`, the band waiting at 8 m until it lights, then closing)
            let contactIn = Infinity;
            for (let tau = 0; tau <= 1.5; tau += 1 / 120) {
              const at = now + tau;
              if (at >= tell.t + W - 1e-9 && d + speed * tau >= ringR(tell, at) - BAND) {
                contactIn = tau;
                break;
              }
            }
            const go = !pressed && contactIn <= T + 1e-9;
            if (go) pressed = true;
            const rr = ringR(tell, now);
            const past = pressed && grounded(r) && d > rr + BAND;
            r.w.step(past ? inp({}) : inp({ yaw, pace, jumpPress: go, jumpHold: pressed }));
            if (now > tell.t + W + 0.6) break;
          }
          const h = r.hits.find((x) => x.t <= tell.t + W + 0.6);
          if (h) {
            bHits++;
            fails.push(`${dvec.x},${dvec.z} T ${T.toFixed(2)}: hit ${(h.t - tell.t - W).toFixed(3)} s after the light, ${dist(h.pos, tell.a).toFixed(2)} m from the centre, feet +${h.above.toFixed(2)}`);
          }
        }
        // (c) no reaction
        {
          const r = rig('ring', from);
          const { tell } = untilRunning(r, yaw, pace);
          for (let i = 0; i < 60 * (W + 0.6); i++) r.w.step(inp({ yaw, pace }));
          const h = r.hits.find((x) => x.t <= tell.t + W + 0.6);
          rows.push(`${dvec.x},${dvec.z} no reaction: ${h ? `hit ${(h.t - tell.t - W).toFixed(3)} s after the light` : 'clear'}`);
        }
      }
      console.log(`[fair] moving ${speed} m/s (${D.d.x}, ${D.d.z}): (a) hit ${aHits} of 2; (b) held jump hit ${bHits} of 20; ${rows.join(' · ')}`);
      for (const f of fails) console.log(`[fair]   (b) ${f}`);
      expect(aHits).toBe(0);
      expect(bHits).toBe(0);
    });
});

/** He runs along `yaw` until her ring's warning appears (the centre fixed where he was); returns that tell. */
function untilRunning(r: ReturnType<typeof rig>, yaw: number, pace: 'run' | 'sprint') {
  // stand until her charge is under way, then run so that he is at full speed when the warning appears
  for (let i = 0; i < 12 * 60; i++) {
    const e = r.w.empress as unknown as { act: string; actT: number; charge: number };
    if (e.act === 'charge' && e.actT >= e.charge - W - 0.3) break;
    r.w.step(inp({}));
  }
  for (let i = 0; i < 6 * 60 && !r.tells.some((t) => t.kind === 'fireRing'); i++) r.w.step(inp({ yaw, pace }));
  const tell = r.tells.find((t) => t.kind === 'fireRing');
  if (!tell) throw new Error('no ring');
  return { tell };
}
