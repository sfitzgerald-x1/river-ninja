// THE WHITE ASSASSINS' PURSUIT (`EnemySpawn.ambush.pursue` / `pursuePath`, the contract text of #406 as the Mechanics
// Lead ruled it). Once its ROAD trigger springs it a pursuing group has no distance leash; it ENDS on (a) shelter (a fort's
// seal / gate box, a resume shrine's reach), (b) a 'hazard' / 'water' return ('unstuck' does not end it), (c) 3 s outside
// the 25 m corridor within the trailing 10 s (cumulative), (d) 10 s since the first completed appear search that found
// nothing, (e) his death — and then its living members go home hidden, re-armed, at their current health. ONE PURSUIT:
// while it lives every other pursuing group's road trigger is SUPPRESSED (not queued) — so a sprinter who never fights is
// chased by the FIRST group only and passes the others; the step the slot frees he is checked against those triggers
// again, and a group that still has him in its sight's range (it stood by) rises then: only out of
// its sight is he past it. A hit on a hidden member wakes a second group as today, on today's leash, never a second pursuit.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { PHANTOM_AI, pursuitAuthoringErrors } from './phantom';
import { attackVanish } from './idlemeter';
import { box3 } from '../../core/math';
import { at, flatLevel, setup, setupReal, solid, spawn } from './testkit';
import { scriptedInput } from '../../core/input';
import type { Action } from '../../core/contract';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ROAD = { id: 'road', points: [at(0, 0, -58), at(0, 0, 58)], width: 4, surface: 'earth' as const, main: true };
const level = (extra: Partial<Level> = {}): Level => ({ ...flatLevel(), paths: [ROAD], ...extra });
const pursuer = (id: number, x: number, z: number, g: number, road: { x: number; y: number; z: number }, path: string | null = 'road', pursue = true) =>
  spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: g, ambush: { at: road, radius: 5, ...(pursue ? { pursue: true, ...(path !== null ? { pursuePath: path } : {}) } : {}) } as B });
const trio = (g: number, z: number, path: string | null = 'road', pursue = true) => {
  const road = at(0, 0, z);
  return [pursuer(g * 100 + 1, -6, z + 4, g, road, path, pursue), pursuer(g * 100 + 2, 6, z + 4, g, road, path, pursue), pursuer(g * 100 + 3, 0, z + 9, g, road, path, pursue)];
};
const put = (w: ReturnType<typeof setup>, x: number, z: number, y = 0) => Object.assign((w.player as B).pos, { x, y, z });
const awakeOf = (w: ReturnType<typeof setup>, g: number) => (w.phantoms as B[]).filter((ph) => ph.groupId === g && !ph.dead && ph.awareness() !== 'unaware').length;
const springs = (w: ReturnType<typeof setup>, g: number) => w.events('ambush', (e) => e.groupId === g).length;
const pursuing = (w: ReturnType<typeof setup>, g: number) => (w.phantoms as B[]).some((ph) => ph.groupId === g && !ph.dead && ph.pursuingNow);
/** Steps `s` seconds with the player kept alive (stub hp topped up) and held at (x, z) (feet at `y`). */
function hold(w: ReturnType<typeof setup>, s: number, x?: number, z?: number, each?: (i: number) => void, y = 0) {
  for (let i = 0; i < Math.round(s * 60); i++) {
    (w.player as B).health.hp = (w.player as B).health.max;
    if (x !== undefined) put(w, x, z!, y);
    each?.(i);
    w.step();
  }
}
// (its death, as a kill delivers it: a member inside its portal cannot be hit, so the test kills each directly)
const killGroup = (w: ReturnType<typeof setup>, g: number) => {
  for (const ph of w.phantoms as B[]) if (ph.groupId === g && !ph.dead) ph.die(w.ctx(), false);
};
/** The level with its AUTHORED spawns (the runtime judges a pursuit from them, as the game's level carries them). */
const authored = (spawns: EnemySpawn[], lvl: Level): Level => (lvl.spawns.enemies.length ? lvl : { ...lvl, spawns: { ...lvl.spawns, enemies: spawns } });
const rig = (spawns: EnemySpawn[], lvl = level()) => {
  const w = setup(spawns, at(0, 0, -56), authored(spawns, lvl), 0);
  w.run(0.3);
  return w;
};

/** THE LED ARRIVALS (the Lead's ruling): a REAL player sprinting up the road (+z) from the trigger of group 1 at z −40;
 *  `react` is how he answers each arrival led ahead of him: keep straight, veer 2 m at its mark, roll on its tell, stop at
 *  its mark. Returns the pips he lost, the strikes and the led marks. */
function sprint(react: 'straight' | 'veer' | 'roll' | 'stop', cap: number = PHANTOM_AI.leadCap) {
  const cap0 = PHANTOM_AI.leadCap;
  (PHANTOM_AI as B).leadCap = cap;
  const w = setupReal(trio(1, -40), at(0, 0, -44), authored(trio(1, -40), level()), 0) as B;
  const p = w.player;
  w.run(0.2);
  const hp0 = p.hp();
  let veerUntil = -1, rollAt = -1, stopUntil = -1;
  const swipes: number[] = [];
  let led = 0;
  w.sim.events.on('swipe', () => swipes.push(w.sim.time));
  w.sim.events.on('teleport', (e: B) => {
    if (e.phase !== 'appear') return;
    const ahead = e.to.z - p.pos.z;
    if (ahead < 2) return; // (an arrival behind him: not a led one)
    led++;
    if (react === 'veer') veerUntil = w.sim.time + 0.4;
    if (react === 'roll') rollAt = w.sim.time + PHANTOM_AI.ambushTell * 0 + 0.5 + 0.2; // on its tell: as the portal's mark ends and the leap begins
    if (react === 'stop') stopUntil = w.sim.time + 1.4;
  });
  for (let i = 0; i < 60 * 7 && p.pos.z < 55; i++) {
    const t = w.sim.time;
    const down: Action[] = [];
    const pressed: Action[] = [];
    if (t < stopUntil) { /* stands */ }
    else {
      down.push('forward', 'sprint');
      if (t < veerUntil) down.push('right');
    }
    if (rollAt > 0 && t >= rollAt) { pressed.push('dodge'); down.push('left'); rollAt = -1; }
    w.step(scriptedInput(down, pressed, [], 0));
  }
  (PHANTOM_AI as B).leadCap = cap0;
  return { pips: hp0 - p.hp(), swipes, led };
}

describe('the white assassins: pursuit (ambush.pursue)', () => {
  it('LED ARRIVALS: a sprinter who keeps straight runs into them and is hit; one who rolls on the tell is not; strikes never within 0.25 s', () => {
    // THE MECHANISM, at a lead that reaches a full-speed sprinter on a straight road (22 m); the shipped cap (14 m, the
    // Lead's tuning) is stated below: on a flat STRAIGHT road a full-speed sprinter outruns it — the loop's cost (a
    // never-dodging sprinter: 2 pips) comes where the road slows him
    const rows = (['straight', 'veer', 'roll', 'stop'] as const).map((r) => ({ r, ...sprint(r, 22) }));
    const shipped = sprint('straight');
    console.log(`[pursuit] at the shipped ${PHANTOM_AI.leadCap} m cap, a full-speed sprinter on a flat straight road: ${shipped.pips} pips (${shipped.led} led marks, ${shipped.swipes.length} strikes)`);
    expect(PHANTOM_AI.leadCap).toBe(14);
    for (let i = 1; i < shipped.swipes.length; i++) expect(shipped.swipes[i] - shipped.swipes[i - 1]).toBeGreaterThanOrEqual(0.25 - 1e-6);
    console.log(`[pursuit] led arrivals at a sprinter: ${rows.map((x) => `${x.r} ${x.pips} pips (${x.led} led marks, ${x.swipes.length} strikes)`).join(' · ')}`);
    for (const x of rows) for (let i = 1; i < x.swipes.length; i++) expect(x.swipes[i] - x.swipes[i - 1]).toBeGreaterThanOrEqual(0.25 - 1e-6);
    const [straight, veer, roll, stop] = rows;
    // running on into a led arrival is struck; a roll on its tell clears it. STATED (the Lead: the strike tracks as every
    // phantom strike does — the answer to a pursuer is the roll, or to fight): a 2 m veer at the mark is still cut, and a
    // stop at the mark is struck (he stands inside its leap's reach)
    expect(straight.led).toBeGreaterThan(0);
    expect(straight.pips).toBeGreaterThan(0);
    expect(roll.pips).toBe(0);
    expect(veer.pips).toBeGreaterThan(0);
    expect(stop.pips).toBeGreaterThan(0);
  });

  it('the contract numbers (#406): corridor 25 m, 3 s outside within the trailing 10 s, 10 s with no appear point', () => {
    expect(PHANTOM_AI.pursueCorridor).toBe(25);
    expect(PHANTOM_AI.pursueOutside).toBe(3);
    expect(PHANTOM_AI.pursueWindow).toBe(10);
    expect(PHANTOM_AI.pursueNoGround).toBe(10);
  });

  it('a road-sprung pursuing group has NO distance leash: 40 m from its point and its posts it is still awake and pursuing', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    expect(springs(w, 1)).toBe(1);
    expect(pursuing(w, 1)).toBe(true);
    hold(w, 8, 0, 12); // 42 m up the road: beyond the 18 m ambush leash and the 30 m post leash
    expect(awakeOf(w, 1)).toBe(3);
    expect(pursuing(w, 1)).toBe(true);
    // it came to him (its portals arrive near him)
    const near = w.events('teleport', (e: B) => e.phase === 'appear' && Math.hypot(e.to.x, e.to.z - 12) < 8).length;
    console.log(`[pursuit] 42 m from its point: ${awakeOf(w, 1)} awake, ${near} arrivals near him`);
    expect(near).toBeGreaterThan(0);
  });

  it('ONE PURSUIT: a sprinter who never fights is chased by the FIRST group only — the second group’s trigger is suppressed (not queued) and, once he is out of its sight, does not spring behind him later', () => {
    const w = rig([...trio(1, -30), ...trio(2, 10)]);
    hold(w, 1.0, 0, -32);
    expect(pursuing(w, 1)).toBe(true);
    hold(w, 2, 0, 10); // through group 2's trigger
    expect(springs(w, 2)).toBe(0);
    expect(awakeOf(w, 2)).toBe(0);
    hold(w, 1, 0, 42); // past it, out of its sight (nearer and in view it stands by, and rises when the slot frees: notice.test, row r)
    killGroup(w, 1); // the slot frees with him OUTSIDE group 2's trigger
    hold(w, 2, 0, 42);
    expect(springs(w, 2)).toBe(0); // not queued: it does not spring behind him
    hold(w, 1, 0, 10); // he re-enters
    expect(springs(w, 2)).toBe(1);
    expect(pursuing(w, 2)).toBe(true);
  });

  it('the slot freeing RECHECKS the suppressed triggers at once: standing in group 2’s trigger, the last of group 1 dies → group 2 springs within a step', () => {
    const w = rig([...trio(1, -30), ...trio(2, 10)]);
    hold(w, 1.0, 0, -32);
    hold(w, 1.5, 0, 10);
    expect(springs(w, 2)).toBe(0);
    killGroup(w, 1);
    let steps = 0;
    for (; steps < 5 && springs(w, 2) === 0; steps++) hold(w, 1 / 60, 0, 10);
    console.log(`[pursuit] group 2 sprang ${steps} step(s) after the slot freed`);
    expect(springs(w, 2)).toBe(1);
    expect(steps).toBe(0); // on that same step
  });

  it('ONE STEP, TWO TRIGGERS: the LOWEST groupId takes the slot (not spawn / update order) — also on the step the slot frees', () => {
    // groups 3 and 2 share a trigger (3 listed first); group 1 holds the slot when he stands there
    const share = (g: number) => trio(g, 10).map((sp) => ({ ...sp, ambush: { ...(sp.ambush as B), at: at(0, 0, 10) } }));
    const a = rig([...share(3), ...share(2)]);
    hold(a, 1.0, 0, 10);
    expect(springs(a, 2)).toBe(1);
    expect(springs(a, 3)).toBe(0);
    expect(pursuing(a, 2)).toBe(true);
    const b = rig([...trio(1, -30), ...share(3), ...share(2)]);
    hold(b, 1.0, 0, -32);
    hold(b, 1.0, 0, 10);
    expect(springs(b, 2) + springs(b, 3)).toBe(0);
    killGroup(b, 1);
    expect(springs(b, 2)).toBe(1); // on the freeing step itself
    expect(springs(b, 3)).toBe(0);
    hold(b, 1 / 60, 0, 10); // (pursuingNow is refreshed in each member's update)
    expect(pursuing(b, 2)).toBe(true);
    expect(springs(b, 3)).toBe(0);
  });

  it('SHELTER is the gate controller’s inside test (his bounds’ centre in the seal box’s XZ footprint) and a shrine needs him alive, grounded, outside any boss fight — for its 4 m (horizontal) and its activateZones alike', () => {
    // a shrine 4 m away HORIZONTALLY but 3 m up still shelters (the test is horizontal); its activateZone shelters only a grounded player
    const zone = box3(-2, -1, 18, 2, 3, 22);
    const w = rig(trio(1, -30), level({ checkpoints: [{ id: 9, pos: at(3.9, 3, 0), shrine: true, name: 'high shrine' }, { id: 10, pos: at(30, 0, 40), shrine: true, name: 'zoned', activateZones: [zone] }] }));
    hold(w, 1.0, 0, -32);
    hold(w, 0.3, 0, -12);
    expect(pursuing(w, 1)).toBe(true);
    hold(w, 0.3, 0, 0); // 3.9 m horizontally from the high shrine
    expect(pursuing(w, 1)).toBe(false);
    const v = rig(trio(1, -30), level({ checkpoints: [{ id: 10, pos: at(30, 0, 40), shrine: true, name: 'zoned', activateZones: [zone] }] }));
    hold(v, 1.0, 0, -32);
    hold(v, 0.2, 0, 20, undefined, 2); // airborne (feet 2 m up) inside the zone: no shelter
    expect((v.player as B).grounded).toBe(false);
    expect(pursuing(v, 1)).toBe(true);
    hold(v, 0.2, 0, 20); // on the ground inside it
    expect((v.player as B).grounded).not.toBe(false);
    expect(pursuing(v, 1)).toBe(false);
  });

  it('NO GROUND: a success wins on its step — a failure on a step that already had a success does not start the clock', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    const [m1, m2] = (w.phantoms as B[]).filter((q) => q.groupId === 1);
    m1.noteSearch(w.ctx(), true);
    m2.noteSearch(w.ctx(), false); // same step, after the success
    expect(m1.pursueHold).toBe(false);
    hold(w, 1 / 60, 0, -32);
    m2.noteSearch(w.ctx(), false); // next step: it starts
    expect(m1.pursueHold).toBe(true);
  });

  it('(Sol) an AIRBORNE player over a shrine is not sheltered (the 4 m test needs him on the ground)', () => {
    const w = rig(trio(1, -30), level({ checkpoints: [{ id: 9, pos: at(0, 0, 0), shrine: true, name: 'shrine' }] }));
    hold(w, 1.0, 0, -32);
    hold(w, 0.5, 0, 0, undefined, 8); // 8 m above the shrine
    expect((w.player as B).grounded).toBe(false);
    expect(pursuing(w, 1)).toBe(true);
  });

  it('(Sol) a stand-down while he is inside the PADDED trigger (radius + 0.5 m): no spring until he has left the padded region of every member', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    hold(w, 0.5, 0, -30 + 5.5); // radius + 0.5 m: outside the trigger, inside its 1 m pad
    w.sim.events.emit('playerReturned', { pos: at(0, 0, -24.5), reason: 'hazard' });
    hold(w, 0.5, 0, -24.5);
    expect(pursuing(w, 1)).toBe(false);
    hold(w, 1.0, 0, -32); // back into the trigger without leaving the pad: no spring
    expect(springs(w, 1)).toBe(1);
    hold(w, 0.5, 0, -22); // out of the pad …
    hold(w, 0.5, 0, -32); // … and back in
    expect(springs(w, 1)).toBe(2);
  });

  it('(Sol) a COLD first step: the player starts inside two shared triggers (groups 3 then 2 listed) — the lowest groupId takes the slot', () => {
    const share = (g: number) => trio(g, 10).map((sp) => ({ ...sp, ambush: { ...(sp.ambush as B), at: at(0, 0, 10) } }));
    const w = setup([...share(3), ...share(2)], at(0, 0, 10), authored([...share(3), ...share(2)], level()), 0);
    w.step();
    hold(w, 0.5, 0, 10);
    expect(springs(w, 2)).toBe(1);
    expect(springs(w, 3)).toBe(0);
    expect(pursuing(w, 2)).toBe(true);
  });

  it('(Sol) a MIXED blade / phantom group, and a group sharing a boss’s groupId, never pursue — and the validator reports both', () => {
    const mixed = [...trio(1, -30), spawn(199, at(0, 0, -20), Math.PI, 'blade', { groupId: 1, ambush: { at: at(0, 0, -30), radius: 5, pursue: true, pursuePath: 'road' } as B })];
    const lv = (sp: EnemySpawn[]) => level({ spawns: { ...flatLevel().spawns, enemies: sp } });
    expect(pursuitAuthoringErrors(lv(mixed)).join(' ')).toMatch(/phantoms only/);
    const w = rig(mixed, lv(mixed));
    hold(w, 1.0, 0, -32);
    expect(springs(w, 1)).toBe(1);
    expect(pursuing(w, 1)).toBe(false);
    const withBoss = [...trio(1, -30), { ...spawn(198, at(0, 0, 0), Math.PI, 'phantom', { groupId: 1 }), boss: 'hollowRonin' } as EnemySpawn];
    expect(pursuitAuthoringErrors(lv(withBoss)).join(' ')).toMatch(/must not share a boss/);
  });

  it('(Sol r4) a ONE-POINT path is invalid (reported; the group stays leashed); a list of paths joins end to end — the corridor runs across the join', () => {
    const one = { ...ROAD, id: 'stub', points: [at(0, 0, 0)] };
    const lv1 = level({ paths: [ROAD, one] });
    const g1 = trio(1, -30, 'stub');
    expect(pursuitAuthoringErrors({ ...lv1, spawns: { ...lv1.spawns, enemies: g1 } }).join(' ')).toMatch(/fewer than two points/);
    const a = rig(g1, lv1);
    hold(a, 1.0, 0, -32);
    expect(pursuing(a, 1)).toBe(false);
    // the road split in two pieces, named as a list: a pursuit 50 m up the second piece is still inside its corridor
    const lv2 = level({ paths: [{ ...ROAD, id: 'south', points: [at(0, 0, -58), at(0, 0, 0)] }, { ...ROAD, id: 'north', points: [at(0, 0, 2), at(0, 0, 58)] }] });
    const g2 = trio(1, -30).map((sp) => ({ ...sp, ambush: { ...(sp.ambush as B), pursuePath: ['south', 'north'] } }));
    expect(pursuitAuthoringErrors({ ...lv2, spawns: { ...lv2.spawns, enemies: g2 } })).toEqual([]);
    const b = rig(g2, lv2);
    hold(b, 1.0, 0, -32);
    hold(b, 6, 3, 25);
    expect(pursuing(b, 1)).toBe(true);
  });

  it('(Sol r4) the cold-arbitration winner hears a hazard return before any update of its own', () => {
    const share = (g: number) => trio(g, 10).map((sp) => ({ ...sp, ambush: { ...(sp.ambush as B), at: at(0, 0, 10) } }));
    const w = setup([...share(3), ...share(2)], at(0, 0, 10), authored([...share(3), ...share(2)], level()), 0);
    w.step();
    w.sim.events.emit('playerReturned', { pos: at(0, 0, 10), reason: 'hazard' });
    hold(w, 0.3, 0, -20);
    expect(springs(w, 2)).toBe(1);
    expect(pursuing(w, 2)).toBe(false);
  });

  it('(Sol r4) judged from the AUTHORED spawns: an authored member (never instantiated) naming another path, or a legacy kind "shogun" in the group, and the group stays leashed', () => {
    const g = trio(1, -30);
    const ghost = { ...g[0], id: 199, ambush: { ...(g[0].ambush as B), pursuePath: 'other' } };
    const w = rig(g, level({ paths: [ROAD, { ...ROAD, id: 'other' }], spawns: { ...flatLevel().spawns, enemies: [...g, ghost] } }));
    hold(w, 1.0, 0, -32);
    expect(springs(w, 1)).toBe(1);
    expect(pursuing(w, 1)).toBe(false);
    const legacy = { ...spawn(198, at(0, 0, 0), Math.PI, 'phantom', { groupId: 1 }), kind: 'shogun' } as EnemySpawn;
    const lv = level({ spawns: { ...flatLevel().spawns, enemies: [...g, legacy] } });
    expect(pursuitAuthoringErrors(lv).join(' ')).toMatch(/must not share a boss/);
    const v = rig(g, lv);
    hold(v, 1.0, 0, -32);
    expect(pursuing(v, 1)).toBe(false);
  });

  it('(Sol r4) a non-assassination hit by the player on a hidden member BEFORE its first update springs its group', () => {
    const w = setup(trio(1, -30), at(0, 0, -56), authored(trio(1, -30), level()), 0);
    const hidden = (w.phantoms as B[])[0];
    deliverHit(w.ctx(), hidden, makeHit(w.player, hidden, { kind: 'shuriken', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
    hold(w, 0.3, 0, -56);
    expect(springs(w, 1)).toBe(1);
  });

  it('(Sol, the landing review) an UNMARKED ambush hit before its first update behaves exactly as main: no ambush cue, its sibling stays unaware', () => {
    const plain = trio(1, -30, null, false);
    const w = setup(plain, at(0, 0, -56), authored(plain, level()), 0);
    const [hidden, sib] = w.phantoms as B[];
    deliverHit(w.ctx(), hidden, makeHit(w.player, hidden, { kind: 'shuriken', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
    hold(w, 0.3, 0, -56);
    expect(springs(w, 1)).toBe(0);
    expect(sib.awareness()).toBe('unaware');
  });

  it('(the Lead’s (d)) with the no-ground clock held set, a member within reach still strikes from where it stands — and its strike clears the clock: no end at 10 s while they fight him', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    const ms = (w.phantoms as B[]).filter((q) => q.groupId === 1);
    const sw0 = w.events('swipe').length;
    hold(w, 14, 0, -26, () => {
      // every search "fails" (the clock is re-set whenever it is clear) — only a started strike clears it
      for (const m of ms) if (!m.dead) m.noteSearch(w.ctx(), false);
    });
    const swipes = w.events('swipe').length - sw0;
    console.log(`[pursuit] clock held set 14 s beside him: ${swipes} swipes; pursuing ${pursuing(w, 1)}`);
    expect(swipes).toBeGreaterThan(0);
    expect(pursuing(w, 1)).toBe(true);
  });

  it('(Sol r5) a LIST pursuePath is ONE line for the corridor, the lead AND the waiting point', () => {
    const lv = level({ paths: [{ ...ROAD, id: 'south', points: [at(0, 0, -58), at(0, 0, 0)] }, { ...ROAD, id: 'north', points: [at(0, 0, 2), at(0, 0, 58)] }] });
    const g = trio(1, -30).map((sp) => ({ ...sp, ambush: { ...(sp.ambush as B), pursuePath: ['south', 'north'] } }));
    const w = rig(g, lv);
    hold(w, 1.0, 0, -32);
    const m = (w.phantoms as B[]).find((q) => q.groupId === 1 && !q.dead && q.pursuingNow);
    expect(m).toBeTruthy();
    // a sprinter at z −4 running +z: led across the join onto the 'north' piece
    const ply = { ...(w.player as B), pos: at(0, 0, -4), vel: { x: 0, y: 0, z: 12 } };
    const lead = m.leadPoint(w.ctx(), ply);
    expect(lead).not.toBeNull();
    expect(Math.abs(lead.x)).toBeLessThan(0.01);
    expect(lead.z).toBeGreaterThan(2);
    // the waiting point is on the line, not the member's own position
    const hp = m.holdPoint(w.ctx(), at(5, 0, 20));
    expect(Math.abs(hp.x)).toBeLessThan(0.01);
    expect(Math.abs(hp.z - 20)).toBeLessThan(0.01);
    console.log(`[pursuit] list line: lead (${lead.x.toFixed(2)}, ${lead.z.toFixed(2)}) · hold (${hp.x.toFixed(2)}, ${hp.z.toFixed(2)})`);
  });

  it('(Sol r5) a STARTED strike clears the no-ground clock and wins its step over a later failure, as a found point does', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    const [m, n] = (w.phantoms as B[]).filter((q) => q.groupId === 1 && !q.dead);
    m.noteSearch(w.ctx(), false);
    expect(m.pursueHold).toBe(true);
    m.noteStrike(w.ctx()); // (its tell published)
    n.noteSearch(w.ctx(), false); // a later failure on the same step
    expect(m.pursueHold).toBe(false);
  });

  it('(Sol r5) while holding, a member beyond the ground strike’s reach keeps to the line — or, with no strike of any kind, phases out (no free kills) — it never walks at him', () => {
    // he stands on a 12 m pillar 9 m off the road: no appear point near him, so the group holds; beyond the 6 m ground
    // strike every member keeps to the road (the waiting point), never walking at him
    const w = rig(trio(1, -30), level({ ...flatLevel([solid(box3(8.4, 0, -26.6, 9.6, 12, -25.4))]), paths: [ROAD] }));
    hold(w, 1.0, 0, -32);
    const ms = (w.phantoms as B[]).filter((q) => q.groupId === 1 && !q.dead);
    let minD = Infinity, held = 0, out = 0, approach = 0, settled = 0;
    const startD = new Map<number, number>();
    // (counted from the moment he is on the pillar: the holding members are on the line, visible, before the no-free-kills
    //  clock phases them out)
    for (let i = 0; i < 360; i++) {
      hold(w, 1 / 60, 9, -26, undefined, 12);
      for (const q of ms) {
        if (q.dead) continue;
        if (q.perchWait) out++; // (phased out: gone, holding)
        else if (q.pursueHold && q.seq === 'none') {
          held++;
          const d = Math.hypot(q.pos.x - 9, q.pos.z + 26);
          // never walking AT him: from the moment it holds it never comes inside the lesser of where it stood then and the
          // line's distance (8 m: the line's nearest point is 9 m off) — one already inside only moves out …
          const d0 = startD.get(q.id) ?? d;
          startD.set(q.id, d0);
          approach = Math.max(approach, Math.min(d0, 8) - d);
          // … and once it has reached the line (1.5 s), it is on it: ≥ 8 m from him (the line's nearest point is 9 m off)
          if (i >= 90) { minD = Math.min(minD, d); settled++; }
        }
      }
    }
    console.log(`[pursuit] holding, him on a pillar 9 m off the road: nearest holding member ${minD === Infinity ? '-' : minD.toFixed(2)} m (${held} member-ticks held on the line, ${settled} of them settled after tick 90, ${out} phased out); xs ${ms.map((q) => q.pos.x.toFixed(2)).join(' ')}`);
    // (the reviewer's audit: each half on its own, each with a non-zero count)
    console.log(`[pursuit] holding: the deepest a holding member came inside min(its start, 8 m) ${approach.toFixed(3)} m`);
    expect(held).toBeGreaterThan(0); // visible and holding: on the line —
    expect(approach).toBeLessThanOrEqual(0.01); //  — it never walks at him
    expect(settled).toBeGreaterThan(0); // (the reviewer's gap) a SETTLED visible sample on the line, after tick 90
    expect(minD).toBeGreaterThan(8); //  — never walking at him
    expect(out).toBeGreaterThan(0); // else phased out
  });

  it('(the run gap) a HOLDING member inside the ground leap’s minimum is never idle beside him: it takes off, or strikes from where it stands', () => {
    // a 3.2 m pit with 6 m walls on the road: no portal point fits (the group holds); he and one member inside, 2 m apart
    const walls = [box3(-2, 0, -28, 2, 6, -27.6), box3(-2, 0, -24.4, 2, 6, -24), box3(-2, 0, -28, -1.6, 6, -24), box3(1.6, 0, -28, 2, 6, -24)].map((b) => solid(b));
    const w = rig(trio(1, -30), level({ ...flatLevel(walls), paths: [ROAD] }));
    hold(w, 1.0, 0, -32);
    const [m, ...rest] = (w.phantoms as B[]).filter((q) => q.groupId === 1 && !q.dead);
    for (const q of rest) q.die(w.ctx(), false);
    hold(w, 0.6, -0.5, -26.5);
    if (m.seq !== 'none') hold(w, 2.0, -0.5, -26.5);
    Object.assign(m.pos, { x: 1.0, y: 0, z: -25.2 });
    m.vel = { x: 0, y: 0, z: 0 };
    const t0 = w.sim.time;
    let first = -1, held = false;
    w.sim.events.on('enemyTelegraph', (e: B) => { if (e.enemyId === m.id && first < 0) first = w.sim.time - t0; });
    hold(w, 5.0, -0.5, -26.5, () => { if (m.pursueHold) held = true; });
    console.log(`[pursuit] the pit: holding ${held}; first strike started ${first.toFixed(2)} s after it stood 2 m from him; pursuing ${m.pursuingNow}`);
    expect(held).toBe(true);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThanOrEqual(3.0); // (its ordinary cooldown since its last strike, then holdStallTime)
  });

  it('(the Lead’s (a), seed 8) three HOLDING members 1.0 / 2.6 / 4.9 m from a visible STANDING player: a strike starts within 3 s', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    const ms = (w.phantoms as B[]).filter((q) => q.groupId === 1 && !q.dead);
    expect(ms.length).toBe(3);
    hold(w, 3.0, 0, -26); // (let any sequence under way finish)
    const him = { x: 0, z: -26 };
    [1.0, 2.6, 4.9].forEach((d, i) => {
      const q = ms[i];
      q.cancelSequence?.(w.ctx(), 'lost');
      Object.assign(q.pos, { x: him.x + d * Math.sin(i * 2.1), y: 0, z: him.z + d * Math.cos(i * 2.1) });
      q.vel = { x: 0, y: 0, z: 0 };
    });
    const t0 = w.sim.time;
    let first = -1;
    w.sim.events.on('enemyTelegraph', (e: B) => { if (first < 0 && ms.some((q) => q.id === e.enemyId)) first = w.sim.time - t0; });
    // the no-ground clock held set (no portal arrival may start): only a strike from where one stands can
    hold(w, 4.0, him.x, him.z, () => { for (const q of ms) if (!q.dead && !q.pursueHold) q.noteSearch(w.ctx(), false); });
    console.log(`[pursuit] seed 8's case (standing player, all three holding): first strike started ${first.toFixed(2)} s`);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThanOrEqual(3.0);
  });

  it('a SECOND group woken by a HIT fights on today’s leash: it does not pursue and does not take the slot', () => {
    const w = rig([...trio(1, -30), ...trio(2, 10)]);
    hold(w, 1.0, 0, -32);
    const hidden = (w.phantoms as B[]).find((ph) => ph.groupId === 2)!;
    deliverHit(w.ctx(), hidden, makeHit(w.player, hidden, { kind: 'shuriken', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
    hold(w, 0.5, 0, -32);
    expect(springs(w, 2)).toBe(1);
    expect(awakeOf(w, 2)).toBeGreaterThan(0);
    expect(pursuing(w, 2)).toBe(false);
    expect(pursuing(w, 1)).toBe(true);
  });

  it("ENDS: a 'hazard' or 'water' return ends it — the group goes home hidden at its CURRENT health; 'unstuck' does not", () => {
    for (const reason of ['unstuck', 'hazard', 'water'] as const) {
      const w = rig(trio(1, -30));
      hold(w, 1.0, 0, -32);
      const hurt = (w.phantoms as B[])[0];
      deliverHit(w.ctx(), hurt, makeHit(w.player, hurt, { kind: 'swipe', damage: 5, poiseDamage: 0, heavy: false, knockback: 0 }));
      const hp = hurt.hp();
      hold(w, 0.5, 0, -10);
      w.sim.events.emit('playerReturned', { pos: { ...(w.player as B).pos }, reason });
      hold(w, 0.5, 0, -10);
      if (reason === 'unstuck') expect(pursuing(w, 1)).toBe(true);
      else {
        expect(pursuing(w, 1)).toBe(false);
        expect(awakeOf(w, 1)).toBe(0);
        expect(hurt.hp()).toBe(hp); // road enemies do not heal
      }
    }
  });

  it('ENDS: a resume shrine’s reach (within 4 m); and a player standing in the trigger when it re-arms must leave it before it springs again', () => {
    const w = rig(trio(1, -30), level({ checkpoints: [{ id: 9, pos: at(0, 0, 20), shrine: true, name: 'test shrine' }] }));
    hold(w, 1.0, 0, -32);
    hold(w, 2, 0, 10);
    expect(pursuing(w, 1)).toBe(true);
    hold(w, 0.3, 0, 17); // 3 m from the shrine
    expect(pursuing(w, 1)).toBe(false);
    expect(awakeOf(w, 1)).toBe(0);
    // re-arm while he stands in the trigger: it ends by a hazard return there
    hold(w, 0.5, 0, -32);
    expect(springs(w, 1)).toBe(2);
    w.sim.events.emit('playerReturned', { pos: at(0, 0, -32), reason: 'hazard' });
    hold(w, 2, 0, -32); // still inside the trigger after the re-arm
    expect(springs(w, 1)).toBe(2);
    hold(w, 0.5, 0, -22); // out (beyond radius + 1)…
    hold(w, 0.5, 0, -32); // …and back in
    expect(springs(w, 1)).toBe(3);
  });

  it('ENDS: 3 s outside the corridor within the trailing 10 s — CUMULATIVE: stepping over the line and back does not reset it', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    const t0 = w.sim.time;
    let endAt = -1;
    // 0.5 s outside (x 30), 0.5 s inside (x 20), repeated
    for (let i = 0; i < 60 * 12 && endAt < 0; i++) {
      (w.player as B).health.hp = (w.player as B).health.max;
      put(w, Math.floor(i / 30) % 2 === 0 ? 30 : 20, -10);
      w.step();
      if (!pursuing(w, 1)) endAt = w.sim.time - t0;
    }
    console.log(`[pursuit] in / out across the corridor every 0.5 s: ended after ${endAt.toFixed(2)} s`);
    expect(endAt).toBeGreaterThan(5.4);
    expect(endAt).toBeLessThan(6.2);
  });

  // ---- THE CADENCE (the Lead's ruling): a pursuing group presses at a leashed group's rhythm
  /** every strike START by a member of group `g`: a portal's vanish beginning, or a ground leap's tell */
  const startLog = (w: ReturnType<typeof setup>, g: number) => {
    const out: { t: number; id: number }[] = [];
    const of = (id: number) => (w.phantoms as B[]).find((ph) => ph.id === id && ph.groupId === g);
    w.sim.events.on('teleport', (e: B) => { if (e.phase === 'vanish' && of(e.actorId) && attackVanish(of(e.actorId)!.seq)) out.push({ t: w.sim.time, id: e.actorId }); });
    w.sim.events.on('enemyTelegraph', (e: B) => { if (of(e.enemyId)?.ground) out.push({ t: w.sim.time, id: e.enemyId }); });
    return out;
  };
  it('CADENCE: strike starts by DIFFERENT LIVING members of a pursuing group are at least pursueStartGap (2.5 s) apart', () => {
    expect(PHANTOM_AI.pursueStartGap).toBe(2.5);
    const w = rig(trio(1, -40));
    const log = startLog(w, 1);
    hold(w, 1, 0, -40);
    expect(pursuing(w, 1)).toBe(true);
    hold(w, 30, 0, -40);
    let minGap = Infinity;
    for (let i = 1; i < log.length; i++) if (log[i].id !== log[i - 1].id) minGap = Math.min(minGap, log[i].t - log[i - 1].t);
    console.log(`[pursuit] cadence: ${log.length} starts in 30 s; the closest two by different members ${minGap.toFixed(2)} s apart`);
    expect(log.length).toBeGreaterThan(4);
    expect(minGap).toBeGreaterThanOrEqual(PHANTOM_AI.pursueStartGap - 1e-6);
  });
  /** group 1's strike starts for 30 s after its spring, with the gap set to `gap`; `pre` members killed before it springs;
   *  `killFirstStarter`: the first member to start dies at that moment */
  const cadenceRun = (gap: number, pre: number, killFirstStarter: boolean) => {
    const saved = PHANTOM_AI.pursueStartGap;
    (PHANTOM_AI as B).pursueStartGap = gap;
    try {
      const w = rig(trio(1, -40));
      for (let k = 0; k < pre; k++) (w.phantoms as B[]).find((ph) => ph.groupId === 1 && !ph.dead)!.die(w.ctx(), false);
      const log = startLog(w, 1);
      let killed = false;
      hold(w, 31, 0, -40, () => {
        if (!killFirstStarter || killed || !log.length) return;
        const starter = (w.phantoms as B[]).find((ph) => ph.id === log[0].id && !ph.dead);
        if (starter) { starter.die(w.ctx(), false); killed = true; }
      });
      if (killFirstStarter) expect(killed).toBe(true);
      return log.map((e) => `${e.id}@${e.t.toFixed(3)}`).join(' ');
    } finally {
      (PHANTOM_AI as B).pursueStartGap = saved;
    }
  };
  it('CADENCE: a LONE survivor keeps its own cooldown — its starts are the same with the gap as without it', () => {
    const withGap = cadenceRun(2.5, 2, false);
    console.log(`[pursuit] a sole member: starts ${withGap}`);
    expect(withGap.split(' ').length).toBeGreaterThan(3);
    expect(withGap).toBe(cadenceRun(0, 2, false));
  });
  it('CADENCE: a start by a member SINCE DEAD does not count — the survivor starts as it would with no gap', () => {
    const withGap = cadenceRun(2.5, 1, true);
    console.log(`[pursuit] the first starter killed: starts ${withGap}`);
    expect(withGap.split(' ').length).toBeGreaterThan(3);
    expect(withGap).toBe(cadenceRun(0, 1, true));
  });

  it('CADENCE (Sol, PR #427): the first portal CANCELLED in its tell without killing its owner — the next start by a different member still waits pursueStartGap (2.5 s) from that start; with the gate off it comes far sooner', () => {
    const run = (gap: number) => {
      const saved = PHANTOM_AI.pursueStartGap;
      (PHANTOM_AI as B).pursueStartGap = gap;
      try {
        const w = rig(trio(1, -40));
        const log = startLog(w, 1);
        let cancelled = false;
        hold(w, 12, 0, -40, () => {
          if (cancelled || !log.length) return;
          const first = (w.phantoms as B[]).find((ph) => ph.id === log[0].id);
          if (first && first.seq === 'tell') { first.cancelSequence(w.ctx(), 'blocked'); cancelled = true; }
        });
        expect(cancelled).toBe(true);
        const next = log.find((e) => e.id !== log[0].id);
        return next ? next.t - log[0].t : Infinity;
      } finally {
        (PHANTOM_AI as B).pursueStartGap = saved;
      }
    };
    const withGate = run(2.5);
    const without = run(0);
    console.log(`[pursuit] first portal cancelled in its tell: the next member's start ${withGate.toFixed(3)} s later (gate off: ${without.toFixed(3)} s)`);
    expect(withGate).toBeGreaterThanOrEqual(PHANTOM_AI.pursueStartGap - 1e-6);
    expect(without).toBeLessThan(PHANTOM_AI.pursueStartGap); // (the case catches a gate forced open)
  });

  it('(Sol, PR #427) a RETREAT is no strike start: on a hazard return the pursuing group vanishes home, and none of those vanishes counts as a start', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    expect(pursuing(w, 1)).toBe(true);
    const raw: number[] = [];
    const counted: number[] = [];
    w.sim.events.on('teleport', (e: B) => {
      const ph = (w.phantoms as B[]).find((x) => x.id === e.actorId && x.groupId === 1);
      if (!ph || e.phase !== 'vanish') return;
      raw.push(e.actorId);
      if (attackVanish(ph.seq)) counted.push(e.actorId);
    });
    w.sim.events.emit('playerReturned', { pos: at(0, 0, -24.5), reason: 'hazard' });
    hold(w, 0.1, 0, -24.5);
    console.log(`[pursuit] hazard return: ${raw.length} retreat vanishes, ${counted.length} counted as starts`);
    expect(raw.length).toBeGreaterThanOrEqual(2);
    expect(counted.length).toBe(0);
  });

  it('ENDS: his death', () => {
    const w = rig(trio(1, -30));
    hold(w, 1.0, 0, -32);
    w.sim.events.emit('playerDied', { pos: at(0, 0, -32) });
    hold(w, 0.2, 0, -10);
    expect(pursuing(w, 1)).toBe(false);
  });

  it('NO GROUND: on a pillar top with no appear point near him nothing is started; it ends 10 s after the first completed search that found none', () => {
    const w = rig(trio(1, -30), level({ ...flatLevel([solid(box3(-0.6, 0, 9.4, 0.6, 12, 10.6))]), paths: [ROAD] }));
    hold(w, 1.0, 0, -32);
    const swipes = w.events('swipe').length;
    const t0 = w.sim.time;
    let endAt = -1;
    for (let i = 0; i < 60 * 16 && endAt < 0; i++) {
      (w.player as B).health.hp = (w.player as B).health.max;
      put(w, 0, 10, 12);
      w.step();
      if (!pursuing(w, 1)) endAt = w.sim.time - t0;
    }
    console.log(`[pursuit] on the pillar: ended after ${endAt.toFixed(2)} s; swipes meanwhile ${w.events('swipe').length - swipes}`);
    expect(endAt).toBeGreaterThan(PHANTOM_AI.pursueNoGround - 0.1);
    expect(endAt).toBeLessThan(PHANTOM_AI.pursueNoGround + 4);
  });

  it('no other group’s spring releases the pursuit: a NON-pursuing group’s road spring leaves the slot holder pursuing', () => {
    const w = rig([...trio(1, -30), ...trio(2, 10, null, false)]);
    hold(w, 1.0, 0, -32);
    expect(pursuing(w, 1)).toBe(true);
    hold(w, 1.0, 0, 10); // into the plain group's trigger: it springs (leashed) …
    expect(springs(w, 2)).toBe(1);
    expect(pursuing(w, 2)).toBe(false);
    expect(pursuing(w, 1)).toBe(true); // … and the pursuit holds on
    expect(awakeOf(w, 1)).toBe(3);
  });

  it('AUTHORING: a path id naming MORE THAN ONE path is reported, and the group stays leashed', () => {
    const lv = level({ paths: [ROAD, { ...ROAD, points: [at(5, 0, -58), at(5, 0, 58)] }] });
    expect(pursuitAuthoringErrors({ ...lv, spawns: { ...lv.spawns, enemies: trio(1, -30) } }).join(' ')).toMatch(/names more than one path/);
    const w = rig(trio(1, -30), lv);
    hold(w, 1.0, 0, -32);
    expect(springs(w, 1)).toBe(1);
    expect(pursuing(w, 1)).toBe(false);
  });

  it('AUTHORING: a missing, unknown or conflicting path is reported, and the WHOLE group falls back to today’s leash at run time', () => {
    const bad = (path: string | null, mix = false) => {
      const g = trio(1, -30, path);
      if (mix) (g[2].ambush as B).pursuePath = 'other';
      return g;
    };
    const lv = (sp: EnemySpawn[]) => level({ spawns: { ...flatLevel().spawns, enemies: sp } });
    expect(pursuitAuthoringErrors(lv(trio(1, -30)))).toEqual([]);
    expect(pursuitAuthoringErrors(lv(bad(null))).join(' ')).toMatch(/names no pursuePath/);
    expect(pursuitAuthoringErrors(lv(bad('nowhere'))).join(' ')).toMatch(/unknown pursuePath 'nowhere'/);
    expect(pursuitAuthoringErrors(lv(bad('road', true))).join(' ')).toMatch(/conflicting pursuePath/);
    // run time: the conflicting group is leashed — 30 m from its point it lets go
    const w = rig(bad('road', true));
    hold(w, 1.0, 0, -32);
    expect(springs(w, 1)).toBe(1);
    expect(pursuing(w, 1)).toBe(false);
    hold(w, PHANTOM_AI.ambushLetGo + 0.5, 0, 0);
    expect(awakeOf(w, 1)).toBe(0);
  });
});
