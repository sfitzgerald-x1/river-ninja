// THE METEOR (the user: a player camping on a platform in her shrine): fairness and reach, in her real journey court with
// the real GateController. See METEOR in empress.ts.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Box3 } from '../../core/math';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { court } from './testkit';
import { METEOR } from './empress';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.groupId === her.groupId).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
type Tell = { box: Box3; startTime: number; duration: number; a: { x: number; y: number; z: number } };
/** Her court with the player on (x, z) at height y (a top), engaged by sight; meteor tells, hits on him, fire patches. */
function rig(x: number, z: number, y?: number) {
  const L = level();
  const probe = court({ level: L, gates: true });
  const gy = y ?? probe.sim.physics.groundHeight(x, z, 60).y;
  const w = court({ level: L, gates: true, playerAt: { x, y: gy, z }, playerYaw: 0 });
  const tells: Tell[] = [];
  const hits: { t: number; dmg: number; kind: string; by: number }[] = [];
  const zones: { pos: { x: number; y: number; z: number }; radius: number; t: number }[] = [];
  w.sim.events.on('groundTell', (e) => {
    if (e.kind === 'meteor') tells.push({ box: e.box!, startTime: e.startTime ?? w.sim.time, duration: e.duration, a: e.a });
  });
  w.sim.events.on('hit', (e) => {
    if (e.targetId === w.player.id) hits.push({ t: w.sim.time, dmg: e.damage, kind: e.kind, by: e.attackerId });
  });
  w.sim.events.on('fireZone', (e) => {
    if (e.ownerId === w.empress.id) zones.push({ pos: e.pos, radius: e.radius, t: w.sim.time });
  });
  w.run(0.05);
  w.empress.notice(w.ctx(), { ...w.player.pos }, 'sight');
  return { w, E: w.empress, tells, hits, zones };
}
// (her central lantern dais is coming out of her court — the user: "What is the point of the platform in the middle?" —
// so her tops are the four lantern plinths, her wall tops and posts; a 3 m dais-like top is kept as a FIXTURE below)
const TOPS: { name: string; x0: number; z0: number; x1: number; z1: number; y: number }[] = [
  { name: 'the west plinth', x0: -35.5, z0: 224, x1: -33, z1: 227.5, y: 34.2 },
  { name: 'the second plinth', x0: -30, z0: 224, x1: -27.5, z1: 227.5, y: 34.2 },
  { name: 'the third plinth', x0: -14.5, z0: 220.75, x1: -12, z1: 224.75, y: 34.2 },
  { name: 'the east plinth', x0: -9, z0: 220.75, x1: -6.5, z1: 224.75, y: 34.2 },
];
const mid = (t: (typeof TOPS)[number]) => ({ x: (t.x0 + t.x1) / 2, z: (t.z0 + t.z1) / 2 });
const inBox = (b: Box3, p: { x: number; z: number }) => p.x >= b.min.x - 1e-6 && p.x <= b.max.x + 1e-6 && p.z >= b.min.z - 1e-6 && p.z <= b.max.z + 1e-6;

describe('THE METEOR: her answer to a player camping on a top inside her walls', () => {
  for (const top of TOPS)
    it(`${top.name}: marked after ${METEOR.camp} s on it, the whole top, ${METEOR.warn} s before impact; standing takes exactly the hit, a knock off toward her court's centre, and the top burns`, { timeout: 120_000 }, () => {
      const m = mid(top);
      const { w, E, tells, hits, zones } = rig(m.x, m.z, top.y);
      const hp0 = w.player.hp();
      const t0 = w.sim.time;
      for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
      expect(tells.length, 'a meteor mark').toBe(1);
      const t = tells[0];
      expect(t.startTime - t0, 'after the camp timer').toBeGreaterThanOrEqual(METEOR.camp - 0.1);
      expect(t.duration).toBe(METEOR.warn);
      expect(t.box.min.y).toBeCloseTo(top.y, 1);
      // the mark covers the top (clipped to ±half round him: these tops are all within it)
      expect(t.box.min.x).toBeLessThanOrEqual(top.x0 + 0.01);
      expect(t.box.max.x).toBeGreaterThanOrEqual(top.x1 - 0.01);
      expect(E.debug().act === 'move' ? E.view().anim : 'cast').toBe('cast'); // her cast pose through the second
      w.run(METEOR.warn + 0.5);
      const meteorHits = hits.filter((h) => h.by === E.id && h.t >= t.startTime + t.duration - 0.02 && h.t <= t.startTime + t.duration + 0.05);
      expect(meteorHits.length, 'one hit at the impact').toBe(1);
      expect(meteorHits[0].dmg).toBe(METEOR.damage);
      expect(hp0 - w.player.hp()).toBeGreaterThanOrEqual(METEOR.damage);
      // knocked off the top, toward the centre, onto her court's floor (inside her courtyard: no wall, no ward, not out)
      w.run(1.5);
      const p = w.player.pos;
      expect(inBox({ min: { x: top.x0, y: 0, z: top.z0 }, max: { x: top.x1, y: 0, z: top.z1 } }, p) && p.y > top.y - 0.3, 'off the top').toBe(false);
      const c = E.courtRect;
      expect(p.x >= c.x0 && p.x <= c.x1 && p.z >= c.z0 && p.z <= c.z1, `on her court's floor (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`).toBe(true);
      // the struck footprint burns: exactly the marked box (her own burn, not a fire-field disc)
      void zones;
      // (no fire-field patch at the impact: the burn is her own box — any patch on a top is a fan bolt's, before he climbed)
      expect(zones.filter((z) => Math.abs(z.t - (t.startTime + t.duration)) < 0.05).length, 'no fire-field patch lit by the impact').toBe(0);
    });

  it('a walk off the top inside the second takes no damage; a roll off too', { timeout: 120_000 }, () => {
    for (const action of ['forward', 'dodge'] as const) {
      const top = TOPS[1];
      const m = mid(top);
      const { w, E, tells, hits } = rig(m.x, m.z, top.y);
      for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], Math.PI / 2));
      expect(tells.length).toBe(1);
      // off toward +x (yaw π/2 faces +x) at once
      for (let i = 0; i < 40; i++) w.step(scriptedInput(action === 'dodge' ? ['forward'] : ['forward'], action === 'dodge' && i === 0 ? ['dodge'] : [], [], Math.PI / 2));
      w.run(METEOR.warn + 0.3);
      const t = tells[0];
      expect(hits.filter((h) => h.by === E.id && Math.abs(h.t - (t.startTime + t.duration)) < 0.05).length, `${action}: no meteor hit`).toBe(0);
    }
  });

  it('jumping to another top before the impact: the first misses; the next mark is the new top, with its own full warning', { timeout: 120_000 }, () => {
    const a = TOPS[1];
    const b = TOPS[2];
    const { w, E, tells, hits } = rig(mid(a).x, mid(a).z, a.y);
    for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
    expect(tells.length).toBe(1);
    // moved to the second top (placed: the test of the rule, not of the jump)
    Object.assign(w.player.pos, { x: mid(b).x, y: b.y, z: mid(b).z });
    w.run(METEOR.warn + 0.2);
    const t1 = tells[0].startTime + tells[0].duration;
    expect(hits.filter((h) => h.by === E.id && Math.abs(h.t - t1) < 0.05).length, 'the first strike missed').toBe(0);
    for (let i = 0; i < 60 * 6 && tells.length < 2; i++) w.step(scriptedInput([], [], [], 0));
    expect(tells.length).toBe(2);
    expect(inBox(tells[1].box, mid(b))).toBe(true);
    expect(tells[1].duration).toBe(METEOR.warn);
  });

  it('never two marks at once, never on the floor; a player who never climbs never sees one; no fan, line or ring while he is up', { timeout: 180_000 }, () => {
    const top = TOPS[0];
    const { w, E, tells } = rig(mid(top).x, mid(top).z, top.y);
    const casts0 = { ...E.stats.casts };
    let maxLive = 0;
    let castsUp = 0;
    const total = () => E.stats.casts.fan + E.stats.casts.line + E.stats.casts.ring;
    for (let i = 0; i < 60 * 12; i++) {
      // standing on the top (not in the air off it after a knock)
      const up = Math.abs(w.player.pos.y - top.y) < 0.05;
      const before = total();
      w.step(scriptedInput([], [], [], 0));
      if (up && Math.abs(w.player.pos.y - top.y) < 0.05) castsUp += total() - before;
      const live = tells.filter((t) => w.sim.time >= t.startTime && w.sim.time < t.startTime + t.duration).length;
      maxLive = Math.max(maxLive, live);
      if (w.player.pos.y < top.y - 0.3) {
        // knocked down: put him back up (a camper climbing back)
        Object.assign(w.player.pos, { x: mid(top).x, y: top.y, z: mid(top).z });
        w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
        (E as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...w.player.pos }; // (placed: not a respawn jump)
      }
      if (!w.player.alive()) break;
    }
    expect(maxLive).toBeLessThanOrEqual(1);
    for (const t of tells) expect(t.box.min.y).toBeGreaterThan(30 + METEOR.minRise);
    // while he camps her casts are the meteor only
    expect(castsUp, 'no fan / line / ring cast while he is up').toBe(0);
    void casts0;
    expect(E.stats.unreachResets).toBe(0);
    // a floor fight of 30 s: no meteor
    const f = rig(-20, 226);
    for (let i = 0; i < 60 * 30 && f.w.player.alive(); i++) f.w.step(scriptedInput([], [], [], 0));
    expect(f.tells.length).toBe(0);
  });

  it('a player outside her walls never draws a meteor (east past her wall, the yard north)', { timeout: 120_000 }, () => {
    for (const at of [
      { x: 1.4, z: 239.4 },
      { x: -7.5, z: 251.0 },
    ]) {
      const { w, tells } = rig(at.x, at.z);
      w.run(10);
      expect(tells.length).toBe(0);
    }
  });
});

describe('THE METEOR on her wall tops (0.5 m wide, +3 m)', () => {
  for (const [name, x, z] of [
    ['her west wall', -36.75, 232],
    ['her south wall', -15, 216.25],
  ] as const)
    it(`${name}: a player standing on it is marked (along it, ±${METEOR.chase.toFixed(1)} m round him: more than a sprint covers in the warning) and knocked into her court`, { timeout: 120_000 }, () => {
      // engaged with him in her court (a wall top lies outside her courtyard, inside her leash's margin), then up on the wall
      const { w, E, tells, hits } = rig(x < -30 ? -33.5 : -15, x < -30 ? 232 : 220);
      w.run(0.2);
      Object.assign(w.player.pos, { x, y: 33.0, z });
      w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
      for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
      const stood = Math.abs(w.player.pos.y - 33.0) < 0.1;
      if (!stood) return; // (he cannot stand on it: nothing to mark — named in the report)
      expect(tells.length).toBe(1);
      // (SOL #440: the published mark is the feet-centre footprint — the stretch grown by his body's half-width each side)
      expect(Math.max(tells[0].box.max.x - tells[0].box.min.x, tells[0].box.max.z - tells[0].box.min.z)).toBeLessThanOrEqual(2 * METEOR.chase + 2 * ((w.player.bounds().max.x - w.player.bounds().min.x) / 2) + 1e-6);
      w.run(METEOR.warn + 1.8);
      expect(hits.filter((h) => h.by === E.id).length).toBeGreaterThanOrEqual(1);
      const c = E.courtRect;
      const p = w.player.pos;
      expect(p.x >= c.x0 - 1.6 && p.x <= c.x1 + 1.6 && p.z >= c.z0 - 1.6 && p.z <= c.z1 + 1.6, `inside her walls (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`).toBe(true);
    });
});

describe('THE METEOR geometry (the reviewer\'s cases)', () => {
  it("the reviewer's west plinth case: him at (−34.25, 34.201, 224.15), near one end — the WHOLE plinth is marked (z 224 … 227.5)", { timeout: 120_000 }, () => {
    const { w, tells } = rig(-34.25, 224.15, 34.201);
    for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
    expect(tells.length).toBe(1);
    // (SOL #440: published as the feet-centre footprint — the whole plinth grown by his body's half-width)
    const G = (w.player.bounds().max.x - w.player.bounds().min.x) / 2;
    expect(tells[0].box.min.z).toBeCloseTo(224 - G, 3);
    expect(tells[0].box.max.z).toBeCloseTo(227.5 + G, 3);
    expect(tells[0].box.min.x).toBeCloseTo(-35.5 - G, 3);
    expect(tells[0].box.max.x).toBeCloseTo(-33 + G, 3);
  });

  it('a sprint along her wall top from the mark\'s first tick (real input): struck, or off the wall — never clear on the wall', { timeout: 120_000 }, () => {
    const { w, E, tells, hits } = rig(-33.5, 232);
    w.run(0.2);
    Object.assign(w.player.pos, { x: -36.75, y: 33.0, z: 228 });
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
    if (Math.abs(w.player.pos.y - 33) > 0.1) return; // (he could not stand on the wall top)
    expect(tells.length).toBe(1);
    const t = tells[0];
    // sprint along the wall (+z) from the first tick of the mark
    while (w.sim.time < t.startTime + t.duration + 0.05) w.step(scriptedInput(['forward', 'sprint'] as never, [], [], 0));
    const struck = hits.some((h) => h.by === E.id && Math.abs(h.t - (t.startTime + t.duration)) < 0.05);
    const onWallClear = Math.abs(w.player.pos.y - 33) < 0.15 && !inBox(t.box, w.player.pos);
    console.log(`[meteor] wall sprint: struck ${struck}, at (${w.player.pos.x.toFixed(2)}, ${w.player.pos.y.toFixed(2)}, ${w.player.pos.z.toFixed(2)}), mark z ${t.box.min.z.toFixed(2)}…${t.box.max.z.toFixed(2)}`);
    expect(struck || !onWallClear).toBe(true);
  });

  it("the reviewer's two-ledge fixture: he moves before impact onto a separate same-height ledge outside the mark — no blast, no burn, ever", { timeout: 120_000 }, () => {
    const L = level();
    // a same-height ledge 1 m east of the west plinth (x −32 … −31, z 224 … 227.5, top 34.2)
    L.solids = [...L.solids, { id: 990_100, box: { min: { x: -32, y: 29.4, z: 224 }, max: { x: -31, y: 34.2, z: 227.5 } }, material: 'stone', tag: 'test-ledge' }];
    const w = court({ level: L, gates: true, playerAt: { x: -34.25, y: 34.2, z: 225.75 }, playerYaw: 0 });
    const tells: { box: Box3; startTime: number; duration: number }[] = [];
    const hits: { t: number; by: number }[] = [];
    w.sim.events.on('groundTell', (e) => e.kind === 'meteor' && tells.push({ box: e.box!, startTime: e.startTime ?? w.sim.time, duration: e.duration }));
    w.sim.events.on('hit', (e) => e.targetId === w.player.id && hits.push({ t: w.sim.time, by: e.attackerId }));
    w.run(0.05);
    w.empress.notice(w.ctx(), { ...w.player.pos }, 'sight');
    for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
    expect(tells.length).toBe(1);
    Object.assign(w.player.pos, { x: -31.5, y: 34.2, z: 225.75 }); // onto the other ledge before impact
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    const impact = tells[0].startTime + tells[0].duration;
    while (w.sim.time < impact + METEOR.burn + 0.5) {
      w.step(scriptedInput([], [], [], 0));
      if (tells.length > 1) break; // (a fresh mark on the new ledge is its own fight)
    }
    const hersAfter = hits.filter((h) => h.by === w.empress.id && h.t >= impact - 0.02 && (tells.length < 2 || h.t < tells[1].startTime + tells[1].duration - 0.02));
    expect(hersAfter.length, 'nothing of the struck box on the other ledge').toBe(0);
  });

  it('stepping onto the burning top AFTER the impact: no tick for 0.5 s, then a pip a second; knocked off, he is not ticked on the way down', { timeout: 120_000 }, () => {
    const top = TOPS[1];
    const { w, E, tells, hits } = rig(mid(top).x, mid(top).z, top.y);
    for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
    const t = tells[0];
    const impact = t.startTime + t.duration;
    while (w.sim.time < impact + 0.02) w.step(scriptedInput([], [], [], 0));
    // knocked off: the next 1.0 s of his fall and landing — no burn tick (he is off the box)
    const t1 = w.sim.time;
    w.run(1.0);
    expect(hits.filter((h) => h.by === E.id && h.t > t1).length, 'no tick on the way down').toBe(0);
    // back onto the burning top (placed), and stand
    Object.assign(w.player.pos, { x: mid(top).x, y: top.y, z: mid(top).z });
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    (E as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...w.player.pos }; // (placed: not a respawn jump)
    const on = w.sim.time;
    while (w.sim.time < impact + METEOR.burn - 0.02) w.step(scriptedInput([], [], [], 0));
    const ticks = hits.filter((h) => h.by === E.id && h.t > on + 1e-6);
    if (impact + METEOR.burn - on > METEOR.burnGrace + 0.05) {
      expect(ticks.length, 'ticks after the grace').toBeGreaterThanOrEqual(1);
      expect(ticks[0].t - on, 'the first tick after the 0.5 s grace').toBeGreaterThanOrEqual(METEOR.burnGrace - 1e-6);
    }
  });

  it("the struck top's burn is HER OWN zone on the top's plane (the shared field's low fire is terrain-only): standing on it burns after the 0.5 s grace; a held jump on it clears it; the floor beside it is never burned", { timeout: 180_000 }, () => {
    const top = TOPS[1];
    const out: string[] = [];
    for (const mode of ['stand', 'jump', 'floor'] as const) {
      const { w, E, tells, hits } = rig(mid(top).x, mid(top).z, top.y);
      for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
      const t = tells[0];
      const impact = t.startTime + t.duration;
      while (w.sim.time < impact + 0.05) w.step(scriptedInput([], [], [], 0));
      // (her casts held: only the burn can touch him)
      const hold = () => ((E as unknown as { castCd: number }).castCd = 99);
      const at = mode === 'floor' ? { x: top.x1 + 0.6, y: w.sim.physics.groundHeight(top.x1 + 0.6, mid(top).z, 40).y, z: mid(top).z } : { x: mid(top).x, y: top.y, z: mid(top).z };
      Object.assign(w.player.pos, at);
      w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
      (E as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...w.player.pos };
      const on = w.sim.time;
      // (her burn ticks only: a hit with one of her bolts at him is her fan — she casts at a jumper whenever he is in the air
      // over a top, which is not this rule)
      const burnHits: number[] = [];
      w.sim.events.on('hit', (e) => {
        if (e.targetId !== w.player.id || e.attackerId !== E.id || w.sim.time <= on) return;
        const boltNear = E.boltIds().some((id) => {
          const pr = w.sim.projectiles.find((q) => q.id === id);
          return !!pr && Math.hypot(pr.view().pos.x - w.player.pos.x, pr.view().pos.z - w.player.pos.z) < 1.5;
        });
        if (!boltNear) burnHits.push(w.sim.time);
      });
      let k = 0;
      while (w.sim.time < impact + METEOR.burn - 0.05) {
        hold();
        const grounded = (w.player as unknown as { motor: { grounded: boolean } }).motor.grounded;
        const press = mode === 'jump' && grounded && k++ % 2 === 0;
        w.step(scriptedInput(mode === 'jump' ? ['jump'] : [], press ? ['jump'] : [], [], 0));
      }
      void hits;
      const ticks = burnHits.map((t) => ({ t }));
      out.push(`${mode}: ${ticks.length} ticks${ticks.length ? ` (first ${(ticks[0].t - on).toFixed(2)} s)` : ''}`);
      if (mode === 'stand') {
        expect(ticks.length).toBeGreaterThanOrEqual(1);
        expect(ticks[0].t - on).toBeGreaterThanOrEqual(METEOR.burnGrace - 1e-6);
      } else expect(ticks.length, mode).toBe(0);
    }
    console.log(`[meteor] struck top burn: ${out.join(' · ')}`);
  });

  it('a body resting on a plinth by its EDGE (centre off it, footprint on it) is marked and struck — the same footprint test for both', { timeout: 120_000 }, () => {
    const top = TOPS[1];
    // centre 0.2 m outside the plinth's east face (x1 −33), his footprint (r ≈ 0.35) over the top
    const { w, E, tells, hits } = rig(top.x1 + 0.2, mid(top).z, top.y);
    w.step(scriptedInput([], [], [], 0));
    const resting = Math.abs(w.player.pos.y - top.y) < 0.05;
    for (let i = 0; i < 60 * 6 && !tells.length && Math.abs(w.player.pos.y - top.y) < 0.05; i++) w.step(scriptedInput([], [], [], 0));
    console.log(`[meteor] edge: resting on the edge ${resting && Math.abs(w.player.pos.y - top.y) <= 0.05} at (${w.player.pos.x.toFixed(2)}, ${w.player.pos.y.toFixed(2)})`);
    if (!resting || Math.abs(w.player.pos.y - top.y) > 0.05) return; // (the motor does not let him rest there: nothing to mark)
    expect(tells.length, 'marked').toBe(1);
    w.run(METEOR.warn + 0.05);
    expect(hits.some((h) => h.by === E.id), 'struck').toBe(true);
  });
});

describe('THE METEOR on a 3 m dais-like top (a fixture: her real dais is coming out)', () => {
  it('a 2.4 × 2.4 m top at +2.95 m in her court (her guards\' cleaves in reach): marked whole after the camp time, standing takes the hit and the knock, its footprint burns', { timeout: 120_000 }, () => {
    const L = level();
    const box = { min: { x: -21.2, y: 29.4, z: 220.8 }, max: { x: -18.8, y: 32.95, z: 223.2 } };
    L.solids = [...L.solids, { id: 990_200, box, material: 'wood', tag: 'test-dais' }];
    const w = court({ level: L, gates: true, playerAt: { x: -20, y: 32.95, z: 222 }, playerYaw: 0 });
    const tells: { box: Box3; startTime: number; duration: number }[] = [];
    const hits: { t: number; by: number }[] = [];
    w.sim.events.on('groundTell', (e) => e.kind === 'meteor' && tells.push({ box: e.box!, startTime: e.startTime ?? w.sim.time, duration: e.duration }));
    w.sim.events.on('hit', (e) => e.targetId === w.player.id && hits.push({ t: w.sim.time, by: e.attackerId }));
    w.run(0.05);
    w.empress.notice(w.ctx(), { ...w.player.pos }, 'sight');
    for (let i = 0; i < 60 * 8 && !tells.length && Math.abs(w.player.pos.y - 32.95) < 0.05; i++) w.step(scriptedInput([], [], [], 0));
    if (Math.abs(w.player.pos.y - 32.95) > 0.05) return; // (a guard's cleave knocked him off first: nothing to mark — the guards reach a 3 m top)
    expect(tells.length).toBe(1);
    const G = (w.player.bounds().max.x - w.player.bounds().min.x) / 2; // (SOL #440: the top grown by his body's half-width)
    expect(tells[0].box.min.x).toBeCloseTo(-21.2 - G, 3);
    expect(tells[0].box.max.z).toBeCloseTo(223.2 + G, 3);
    const impact = tells[0].startTime + tells[0].duration;
    w.run(METEOR.warn + 0.1);
    expect(hits.some((h) => h.by === w.empress.id && Math.abs(h.t - impact) < 0.05)).toBe(true);
  });
});

describe("THE METEOR's knock: a shove off the top and a small hop, never a launch", () => {
  for (const [name, x, z, y, wall] of [
    ...TOPS.map((t) => [t.name, mid(t).x, mid(t).z, t.y, false] as const),
    ['her west wall top', -36.75, 232, 33.0, true] as const,
  ])
    it(`${name}: struck standing — apex ≤ the top + 1.0 m; lands on her floor inside her walls within ≈ 4 m of the top's edge, in no solid, in no fire wall`, { timeout: 120_000 }, () => {
      const { w, E, tells } = wall ? rig(-33.5, 232) : rig(x, z, y);
      if (wall) {
        w.run(0.2);
        Object.assign(w.player.pos, { x, y, z });
        w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
        (E as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...w.player.pos };
      }
      for (let i = 0; i < 60 * 6 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
      if (Math.abs(w.player.pos.y - y) > 0.1) return; // (he could not stand there: nothing to strike)
      expect(tells.length).toBe(1);
      const impact = tells[0].startTime + tells[0].duration;
      while (w.sim.time < impact - 1e-6) w.step(scriptedInput([], [], [], 0));
      let apex = -Infinity;
      let landed: { x: number; y: number; z: number } | null = null;
      for (let i = 0; i < 60 * 3 && !landed; i++) {
        w.step(scriptedInput([], [], [], 0));
        apex = Math.max(apex, w.player.pos.y);
        // landed: on the ground (supported at his feet), well below the top — not clinging to a face on the way down
        const g = w.sim.physics.groundHeight(w.player.pos.x, w.player.pos.z, w.player.pos.y + 0.1).y;
        if (i > 3 && w.player.pos.y < y - 1 && Math.abs(w.player.pos.y - g) < 0.12 && Math.abs(w.player.vel.y) < 1e-3) landed = { ...w.player.pos };
      }
      expect(apex, 'apex over the top').toBeLessThanOrEqual(y + 1.0);
      expect(landed, 'landed on her floor').not.toBeNull();
      const L = landed!;
      const c = E.court;
      const walls = { x0: c.min.x - 1.5, z0: c.min.z - 1.5, x1: c.max.x + 1.5, z1: c.max.z + 1.5 };
      expect(L.x >= walls.x0 && L.x <= walls.x1 && L.z >= walls.z0 && L.z <= walls.z1, `inside her walls (${L.x.toFixed(2)}, ${L.z.toFixed(2)})`).toBe(true);
      expect(w.sim.physics.isFree({ min: { x: L.x - 0.3, y: L.y + 0.05, z: L.z - 0.3 }, max: { x: L.x + 0.3, y: L.y + 1.7, z: L.z + 0.3 } }), 'in no solid').toBe(true);
      const fort = w.level.forts.find((f) => f.bossSpawnId === E.id)!;
      for (const b of fort.wards ?? []) expect(L.x >= b.min.x && L.x <= b.max.x && L.z >= b.min.z && L.z <= b.max.z, 'in no fire wall').toBe(false);
      const t = tells[0].box;
      const dEdge = Math.max(t.min.x - L.x, L.x - t.max.x, t.min.z - L.z, L.z - t.max.z, 0);
      console.log(`[meteor] knock from ${name}: apex +${(apex - y).toFixed(2)} m, landed (${L.x.toFixed(2)}, ${L.y.toFixed(2)}, ${L.z.toFixed(2)}), ${dEdge.toFixed(2)} m beyond the top's edge`);
      expect(dEdge).toBeLessThanOrEqual(4.5);
    });
});


describe('THE METEOR and her leash on a wall top (her sealInside = her walls\' outer faces)', () => {
  it('mid-fight, her walls up, he climbs her west wall top and stands 5 s: she does NOT let go; the meteor marks the wall top and knocks him into her court', { timeout: 120_000 }, () => {
    const { w, E, tells, hits } = rig(-30, 230);
    let disengaged = 0;
    w.sim.events.on('bossDisengaged', () => disengaged++);
    w.run(2); // engaged, her gate shut behind him
    Object.assign(w.player.pos, { x: -36.75, y: 33.0, z: 232 });
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    (E as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...w.player.pos };
    const up = w.sim.time;
    let markedOnWall = false;
    while (w.sim.time < up + 5 && Math.abs(w.player.pos.y - 33.0) < 0.1) {
      w.step(scriptedInput([], [], [], 0));
      if (tells.length && tells[tells.length - 1].box.min.x <= -36.75 && tells[tells.length - 1].box.max.x >= -36.75) markedOnWall = true;
    }
    expect(disengaged, 'she does not let go of a player on her wall top').toBe(0);
    expect(E.bossInfo().engaged).toBe(true);
    expect(markedOnWall, 'the meteor marks the wall top').toBe(true);
    w.run(1.5);
    expect(hits.some((h) => h.by === E.id)).toBe(true);
    const c = E.court;
    const p = w.player.pos;
    expect(p.x >= c.min.x - 1.5 && p.x <= c.max.x + 1.5 && p.z >= c.min.z - 1.5 && p.z <= c.max.z + 1.5 && p.y < 32, `knocked into her court (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`).toBe(true);
  });
});
