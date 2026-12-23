// THE GUARD TOWER BY THE RED GATES (gateTower.ts): where it stands, that the real player gets up on it and from it onto the gate tops with an
// ordinary double jump, and that a miss costs him nothing. (That it leaves the fork's link free: gatesFork.test.ts, on the level as shipped.)
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildJourney } from '../ascent/journey';
import { GATE_TOPS, gateTopsRow } from './gateTops';
import { GATE_TOWER, GATE_TOWER_ON, isGateTowerDeck } from './gateTower';

describe('the guard tower by the red gates', () => {
  const build = (on: boolean) => { GATE_TOWER_ON.on = on; try { return buildJourney(1); } finally { GATE_TOWER_ON.on = true; } };
  const L = build(true);
  const [cx, cz] = GATE_TOWER.at;
  /** (by their place too: other lookouts carry the same tags) */
  const pieces = (l: Level) => l.solids.filter((q) => /^lookout-(deck|post|rail|ladder|roof)$/.test(q.tag ?? '') && Math.hypot((q.box.min.x + q.box.max.x) / 2 - cx, (q.box.min.z + q.box.max.z) / 2 - cz) < 3);
  const deck = L.solids.find(isGateTowerDeck)!;
  const top = deck.box.max.y;
  /** the last gate of the run, nearest the tower: its beam's middle */
  const gate = gateTopsRow()[0];
  const TRIES = 10;

  const start = (x: number, y: number, z: number, yaw: number) => {
    const sim = new Sim(L);
    const p = createPlayer({ spawn: { x, y, z }, yaw, autoRespawn: false });
    sim.add(p);
    for (let t = 0; t < 20; t++) sim.step(inp({ yaw }), FIXED_DT);
    return { sim, p };
  };
  type P = ReturnType<typeof createPlayer>;
  /** the tag of what he stands on: undefined in the air, 'ground' on the terrain */
  const on = (p: P) => (p.motor.grounded ? (p.body.groundSolid ? (p.body.groundSolid.tag ?? 'untagged') : 'ground') : undefined);

  it('where it stands: beside the last red gate, far from Gate 9 and from the knight\'s ground; no line of 44 m reaches that', () => {
    expect([deck.box.min.x, deck.box.max.x, deck.box.min.z, deck.box.max.z].map((v) => Math.round(v * 1000) / 1000)).toEqual([45.6, 48.4, 359.1, 361.9]);
    expect(top - new Sim(L).physics.terrain.height(cx, cz)).toBeCloseTo(GATE_TOWER.deckH, 2);
    expect(Math.hypot(cx - 18.9, cz - 426.8)).toBeGreaterThanOrEqual(40);
    for (const x of [20, 34]) for (const z of [304, 318]) expect(Math.hypot(cx - x, cz - z), `the knight's corner (${x}, ${z})`).toBeGreaterThan(44);
    expect(Math.hypot(cx - gate.x, cz - gate.z)).toBeLessThanOrEqual(6);
  });

  it('it is an open wooden lookout: posts, deck, ladder, rails and a roof well over his head; only the ladder is climbed', () => {
    const of = (tag: string) => pieces(L).filter((q) => q.tag === tag);
    // (four posts under the deck and two under the roof; a rail on the far side from the gates, one on the side away from the square, two beside the ladder)
    expect(['lookout-deck', 'lookout-post', 'lookout-rail', 'lookout-ladder', 'lookout-roof'].map((t) => of(t).length)).toEqual([1, 6, 4, 1, 1]);
    expect(pieces(L).filter((q) => q.climbable).map((q) => q.tag)).toEqual(['lookout-ladder']);
    const roof = of('lookout-roof')[0];
    expect(roof.box.min.y - top).toBeGreaterThanOrEqual(2.25);
    expect(roof.box.min.x - deck.box.min.x, 'the roof ends short of the side he jumps from').toBeCloseTo(0.65, 2);
    expect(of('lookout-rail').filter((q) => q.box.max.x < deck.box.min.x + 0.2), 'no rail along that side').toEqual([]);
    const [a, b] = of('lookout-rail').filter((q) => q.box.min.z > cz + 1).sort((p, q) => p.box.min.x - q.box.min.x);
    expect(b.box.min.x - a.box.max.x, 'the gap at the ladder').toBeCloseTo(0.9, 2);
    // (nobody rests on a rail or on the roof; the roof lies on its two posts)
    const bare = pieces(L).filter((q) => q.box.max.y > top + 0.01 && !q.slideTop);
    expect(bare.map((q) => q.tag)).toEqual(['lookout-post', 'lookout-post']);
    for (const q of bare) expect(q.box.max.y).toBeCloseTo(roof.box.min.y, 3);
  });

  it('one archer on the deck, alone in her group, not over the hidden shuriken', () => {
    const { id, group } = GATE_TOWER.archer;
    const her = L.spawns.enemies.filter((e) => e.id === id || e.groupId === group);
    expect(her.map((e) => [e.id, e.groupId, e.kind, e.class, e.leg, e.pos.x, e.pos.z])).toEqual([[id, group, 'ninja', 'archer', 3, cx, cz]]);
    expect(her[0].pos.y - top).toBeCloseTo(0.02, 3);
    const find = gateTopsRow().at(-1)!;
    expect(Math.hypot(cx - find.x, cz - find.z)).toBeGreaterThan(16);
  });

  it('THE REAL PLAYER gets up from the square: at the ladder with a jump, forward held, within 15 s, every time', () => {
    const rng = new Rng(17);
    const failed: string[] = [];
    const modes = new Set<string>();
    let slowest = 0;
    for (let k = 0; k < TRIES; k++) {
      const [x, z] = [cx + rng.range(-0.8, 0.4), cz + GATE_TOWER.half + rng.range(1.6, 3.1)];
      const { sim, p } = start(x, new Sim(L).physics.groundHeight(x, z).y, z, Math.PI);
      let t = 0;
      let wait = 0;
      for (; t < 15 / FIXED_DT && on(p) !== 'lookout-deck'; t++) {
        const away = p.pos.z - (cz + GATE_TOWER.half);
        const jump = p.motor.grounded && away < 1.2 && wait-- <= 0;
        if (jump) wait = 20;
        // (toward the ladder's middle; at its foot straight at it)
        const yaw = away > 0.8 ? Math.atan2(cx - p.pos.x, cz + GATE_TOWER.half - p.pos.z) : Math.PI;
        sim.step(inp({ yaw, down: ['forward', 'jump'], pressed: jump ? ['jump'] : [] }), FIXED_DT);
        modes.add(p.motor.mode);
      }
      slowest = Math.max(slowest, t * FIXED_DT);
      if (on(p) !== 'lookout-deck') failed.push(`from (${x.toFixed(2)}, ${z.toFixed(2)}): at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}), ${p.motor.mode}`);
    }
    console.log(`TOWER up ${TRIES - failed.length} of ${TRIES}, ${slowest.toFixed(1)} s at most (${[...modes].join(' ')})`);
    expect(failed).toEqual([]);
  });

  /** from the deck toward the last gate's beam until he is down again: on what, and the hearts he lost. `jumps`: how many he uses (0: he runs off).
   *  He slows as he comes over the beam, as a player does: forward let go, a touch of back */
  const leap = (dx: number, dz: number, jumps: 0 | 1 | 2) => {
    const yaw0 = Math.atan2(gate.x - cx - dx, gate.z - cz - dz);
    const { sim, p } = start(cx + dx, top + 0.03, cz + dz, yaw0);
    expect(on(p), 'he begins on the deck').toBe('lookout-deck');
    const hp = p.health.hp;
    let [used, yaw, off] = [0, yaw0, false];
    for (let t = 0; t < 600; t++) {
      const [ex, ez] = [gate.x - p.pos.x, gate.z - p.pos.z];
      const far = Math.hypot(ex, ez);
      if (far > 0.8 && !off) yaw = Math.atan2(ex, ez);
      const togo = ex * Math.sin(yaw) + ez * Math.cos(yaw);
      const speed = p.vel.x * Math.sin(yaw) + p.vel.z * Math.cos(yaw);
      const press = used < jumps && (used === 0 ? p.motor.grounded && far < 3.9 : !p.motor.grounded && p.vel.y < 2);
      if (press) used++;
      const keys: Action[] = jumps === 0 || speed < Math.min(8.5, 3 * togo) ? ['forward'] : speed > 3 * togo + 1 ? ['back'] : [];
      sim.step(inp({ yaw, down: [...keys, ...(jumps ? ['jump' as const] : [])], pressed: press ? ['jump'] : [] }), FIXED_DT);
      off ||= !p.motor.grounded;
      if (off && p.motor.grounded) break;
    }
    const stands = on(p);
    // (a moment more, no keys: what a landing costs has been counted by then)
    for (let t = 0; t < 60; t++) sim.step(inp({ yaw }), FIXED_DT);
    return { stands, lost: hp - p.health.hp, y: p.pos.y };
  };

  it('THE REAL PLAYER: an ordinary double jump from the deck lands on the gate tops, at least 8 times in 10; a miss leaves him on the road, unhurt', () => {
    const rng = new Rng(23);
    const tries = Array.from({ length: TRIES }, () => leap(rng.range(-0.6, 0.6), rng.range(-0.6, 0.6), 2));
    const landed = tries.filter((q) => q.stands === GATE_TOPS.piece.tag);
    const missed = tries.filter((q) => q.stands !== GATE_TOPS.piece.tag);
    console.log(`TOWER onto the gate tops ${landed.length} of ${TRIES}; missed onto: ${missed.map((q) => q.stands ?? 'nothing').join(' ') || 'none'}`);
    expect(landed.length).toBeGreaterThanOrEqual(8);
    expect(tries.map((q) => q.lost)).toEqual(tries.map(() => 0));
    expect(missed.filter((q) => q.y > top - 1).map((q) => q.y)).toEqual([]);
    // (whatever the ten did, the fall itself: he runs off the edge toward the beam without a jump)
    const falls = Array.from({ length: TRIES }, () => leap(rng.range(-0.6, 0.6), rng.range(-0.6, 0.6), 0));
    expect(falls.map((q) => [q.stands, q.lost])).toEqual(falls.map(() => ['ground', 0]));
  });

  it('switched off, nothing of it is there', () => {
    const off = build(false);
    expect(pieces(off)).toEqual([]);
    expect(off.spawns.enemies.filter((e) => e.id === GATE_TOWER.archer.id || e.groupId === GATE_TOWER.archer.group)).toEqual([]);
    // (then the crates beside the last gate are the way up; with the tower they are gone)
    const crates = (l: Level) => l.solids.filter((q) => q.tag === 'crate').length;
    expect(crates(off) - crates(L)).toBe(GATE_TOPS.crates.length);
    // (and no other enemy differs)
    expect(off.spawns.enemies).toEqual(L.spawns.enemies.filter((e) => e.id !== GATE_TOWER.archer.id));
  });
}, 600_000);
