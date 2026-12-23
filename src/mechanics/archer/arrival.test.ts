// "HE HAS JUST APPEARED" (shared/arrival.ts, the lead's rule): after a death, a load or a boss's exit no archer begins a draw at the
// player until he has moved 3 m from the spot or has begun an attack.
import { describe, expect, it } from 'vitest';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { ARRIVAL_MOVE, justArrived } from '../shared/arrival';
import { deliverHit, makeHit } from '../shared/damage';
import { ARCHER } from '../shared/tuning';
import { arena, archerSpawn, at, flatLevel, solid } from './testkit';

type W = ReturnType<typeof arena>;
const SPOT = at(0, 0, 18);
const draws = (w: W) => w.events('enemyTelegraph', (p) => p.kind === 'shoot').length;
/** An alert archer 18 m from the player, who appears (again) at SPOT in the way named. */
const WAYS: Record<string, (w: W) => void> = {
  'a death: he comes back (the player’s own respawn)': (w) => w.player.respawn({ ...SPOT }, w.ctx()),
  'a loaded game, or a start (playerSpawn alone)': (w) => w.sim.events.emit('playerSpawn', { pos: { ...SPOT }, yaw: 0, reason: 'start', duration: 0 }),
  'a death as the game plays it, at a shrine or a boss’s exit (respawn, then playerSpawn)': (w) => {
    w.player.respawn({ ...SPOT }, w.ctx());
    w.sim.events.emit('playerSpawn', { pos: { ...SPOT }, yaw: 0, reason: 'respawn', duration: 0.6 });
  },
};
function appeared(way: (w: W) => void): W {
  const w = arena([archerSpawn(10, at(0, 0, 0), 0)], SPOT);
  w.run(0.05);
  way(w);
  w.run(0.7);
  w.alertAll();
  return w;
}

describe('JUST APPEARED: no draw begins at him', () => {
  for (const [name, way] of Object.entries(WAYS))
    it(name, () => {
      const w = appeared(way);
      w.run(8, emptyInput(), () => void w.alertAll());
      expect(draws(w), 'he stands where he appeared for 8 s').toBe(0);
      expect(justArrived(w.ctx())).toBe(true);
      // under way: he walks off, and she shoots as ever
      w.run(4, w.input(['left']), () => void w.alertAll());
      expect(Math.hypot(w.player.pos.x - SPOT.x, w.player.pos.z - SPOT.z)).toBeGreaterThan(ARRIVAL_MOVE);
      expect(draws(w)).toBeGreaterThan(0);
      // coming back to the spot protects him no more
      expect(justArrived(w.ctx())).toBe(false);
      for (const e of w.events('enemyTelegraph', (p) => p.kind === 'shoot')) expect(e.p.duration).toBe(ARCHER.drawTelegraph);
    }, 60_000);

  it('a loaded game: playerSpawn goes out before any enemy’s first step, and still counts (the player listens from the moment he is bound)', () => {
    const w = arena([archerSpawn(10, at(0, 0, 0), 0)], SPOT);
    (w.player as { bindEvents?: (e: typeof w.sim.events) => void }).bindEvents!(w.sim.events); // as registry.ts does, right after he is made
    w.sim.events.emit('playerSpawn', { pos: { ...SPOT }, yaw: 0, reason: 'start', duration: 0 });
    w.run(8, emptyInput(), () => void w.alertAll());
    expect(draws(w)).toBe(0);
    w.run(4, w.input(['left']), () => void w.alertAll());
    expect(draws(w)).toBeGreaterThan(0);
  }, 60_000);

  it('an attack of his ends it on the spot, for everyone: a sword stroke in the air, a throw', () => {
    for (const key of ['attack', 'throw'] as const) {
      const w = appeared(WAYS['a loaded game, or a start (playerSpawn alone)']);
      expect(justArrived(w.ctx())).toBe(true);
      w.step(w.input([], [key]));
      w.step(w.input([], [], [key]));
      w.run(1);
      expect(justArrived(w.ctx()), key).toBe(false);
      w.run(5, emptyInput(), () => void w.alertAll());
      expect(draws(w), key).toBeGreaterThan(0);
    }
  }, 60_000);

  it('a throw ends it on the step it is accepted, not 0.1 s later when the shuriken leaves his hand', () => {
    const w = appeared(WAYS['a loaded game, or a start (playerSpawn alone)']);
    expect(justArrived(w.ctx())).toBe(true);
    w.step(w.input([], ['throw']));
    expect(w.events('throw'), 'still in his hand').toHaveLength(0);
    expect(justArrived(w.ctx())).toBe(false);
  }, 60_000);

  it('a throw on the very step he is put on the spot ends it', () => {
    const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(10, 0, 18));
    w.run(0.5);
    const full = w.player.hud().shuriken;
    w.sim.events.emit('playerSpawn', { pos: { ...SPOT }, yaw: 0, reason: 'respawn', duration: 0 });
    w.step(w.input([], ['throw']));
    expect(Math.hypot(w.player.pos.x - SPOT.x, w.player.pos.z - SPOT.z), 'he was put there on this step').toBeLessThan(0.5);
    expect(w.player.hud().shuriken, 'and the throw was accepted on it').toBe(full - 1);
    expect(justArrived(w.ctx())).toBe(false);
  }, 60_000);

  it('a throw that a blow stops before the shuriken has left his hand ends it all the same', () => {
    const w = appeared(WAYS['a loaded game, or a start (playerSpawn alone)']);
    const full = w.player.hud().shuriken;
    w.step(w.input([], ['throw']));
    expect(w.player.hud().shuriken, 'accepted').toBe(full - 1);
    (w.player as unknown as { health: { invuln: number } }).health.invuln = 0;
    deliverHit(w.ctx(), w.player, makeHit({ id: 999, pos: at(0, 0, 17) }, w.player, { kind: 'enemySlash', damage: 1, knockback: 2 }));
    w.run(0.5);
    expect(w.events('throw'), 'it never left his hand').toHaveLength(0);
    expect(w.player.hud().shuriken, 'and he has it back').toBe(full);
    expect(justArrived(w.ctx())).toBe(false);
  }, 60_000);

  // (Sol's read of #589: the 3 m counted only on a step an archer was about to draw)
  it('he walks 4 m off behind cover, comes back to the spot and steps out: she draws, he need not strike; one who never went 3 m away stays protected', () => {
    const out = (far: number) => {
      const level = flatLevel([solid(box3(-1, 0, 14, 9, 3, 14.5))]); // (between her and the spot, and everything to its left)
      const w = arena([archerSpawn(10, at(0, 0, 0), 0)], SPOT, { level });
      w.run(0.05);
      WAYS['a loaded game, or a start (playerSpawn alone)'](w);
      w.run(0.7);
      const x = () => w.player.pos.x - SPOT.x;
      const walk = (key: 'left' | 'right', until: () => boolean) => {
        let ok = false;
        w.run(6, w.input([key]), () => {
          w.alertAll();
          return (ok = until());
        });
        expect(ok, `he gets there (${x().toFixed(2)} m from the spot)`).toBe(true);
      };
      walk('left', () => x() >= far);
      walk('right', () => x() <= 0.32);
      expect(draws(w), 'nobody has had a line to him yet').toBe(0);
      walk('right', () => x() <= -1.6);
      w.run(5, emptyInput(), () => void w.alertAll());
      expect(Math.hypot(w.player.pos.x - SPOT.x, w.player.pos.z - SPOT.z), 'he stands within 3 m of the spot').toBeLessThan(ARRIVAL_MOVE);
      expect((w.archers[0] as unknown as { seen: boolean }).seen, 'in her view').toBe(true);
      return draws(w);
    };
    expect(out(4), 'after 4 m').toBeGreaterThan(0);
    expect(out(1.5), 'after 1.5 m').toBe(0);
  }, 60_000);

  it('announced for a place 10 m from where his body still is, at once or with the usual entrance: protected when he stands there, and for as long as he stands still', () => {
    for (const duration of [0, 0.6]) {
      const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(10, 0, 18));
      w.run(0.5);
      w.sim.events.emit('playerSpawn', { pos: { ...SPOT }, yaw: 0, reason: 'respawn', duration });
      w.run(8, emptyInput(), () => void w.alertAll());
      expect(Math.hypot(w.player.pos.x - SPOT.x, w.player.pos.z - SPOT.z), 'he was put there').toBeLessThan(0.5);
      expect(justArrived(w.ctx()), `duration ${duration}`).toBe(true);
      expect(draws(w), `duration ${duration}`).toBe(0);
    }
  }, 60_000);

  it('holding Ink Fire ends it too, before the bolt is let go: he cannot stand there and charge under protection', () => {
    const w = appeared(WAYS['a loaded game, or a start (playerSpawn alone)']);
    w.player.grantAbility!('fire');
    w.run(0.1);
    w.step(w.input(['ability2'], ['ability2']));
    w.run(0.4, w.input(['ability2']));
    expect((w.player.hud() as { fireCharge?: unknown }).fireCharge, 'he is holding the charge').toBeDefined();
    expect(w.events('abilityUsed', (p) => p.id === 'fire').length, 'nothing let go yet').toBe(0);
    expect(justArrived(w.ctx())).toBe(false);
  }, 60_000);

  it('a stroke of an enemy’s does not end it, nor does he by turning on the spot; an ordinary fight (nobody announced him) never has it', () => {
    const w = appeared(WAYS['a loaded game, or a start (playerSpawn alone)']);
    w.sim.events.emit('swipe', { ownerId: 77, pos: at(0, 1, 0), dir: at(0, 0, 1), planeNormal: at(0, 1, 0), radius: 2, arc: 2, comboIndex: 0, air: false });
    expect(justArrived(w.ctx())).toBe(true);
    const plain = arena([archerSpawn(10, at(0, 0, 0), 0)], SPOT);
    plain.run(0.05);
    expect(justArrived(plain.ctx())).toBe(false);
  }, 60_000);
});

describe('JUST APPEARED on the journey (seed 1)', () => {
  // The one real place where the rule decides: archers 124 and, with the 40 m bow, 125 see some of the ground within 3 m of where he appears at the
  // Bandit King's exit. DO NOT ADD THE OTHER PLACES BACK: at the Hamlet, Waystation, Sanmon, Garden gate and Terrace shrines and on the exit's own spot
  // no archer saw him on a single step, and at a shrine none may draw at him anyway (ARCHER_AI.noDraw): 20 arrivals there prove nothing.
  for (const id of [124, 125])
  it(`the Bandit King’s exit: he takes a step into archer ${id}’s view and stands there: 20 arrivals, no draw; the same with a stroke of his: she draws, with her full warning`, () => {
    const L = buildJourney(1);
    const c = L.checkpoints.find((k) => k.bossExit !== undefined && Math.hypot(k.pos.x + 42, k.pos.z + 115) < 3)!;
    const her = L.spawns.enemies.find((e) => e.id === id)!;
    // From every foothold of her post (she steps about on it: 125 sees none of it from the middle, and half of it from its front edge) the places in
    // her line within 3 m of the spot. Played from the foothold that sees most, with him at the place in its line nearest to the spot.
    const probe = arena([her], { ...c.pos }, { level: L, player: 'stub' }).sim.physics;
    const y0 = probe.groundHeight(her.pos.x, her.pos.z, her.pos.y + 0.5).y;
    type P = { x: number; y: number; z: number };
    let foot: P = { ...her.pos }, found: P | null = null, most = 0, of = 0, best = Infinity, feet = 0, seeing = 0;
    for (let ax = -2; ax <= 2; ax += 0.5)
      for (let az = -2; az <= 2; az += 0.5) {
        const at0 = { x: her.pos.x + ax, y: probe.groundHeight(her.pos.x + ax, her.pos.z + az, y0 + 0.45).y, z: her.pos.z + az };
        if (Math.hypot(ax, az) > 2.1 || Math.abs(at0.y - y0) > 0.2) continue;
        feet++;
        let n = 0, near: P | null = null, m0 = Infinity;
        of = 0;
        for (let dx = -3; dx <= 3; dx += 0.2)
          for (let dz = -3; dz <= 3; dz += 0.2) {
            const p = { x: c.pos.x + dx, y: probe.groundHeight(c.pos.x + dx, c.pos.z + dz, c.pos.y + 0.6).y, z: c.pos.z + dz }, m = Math.hypot(dx, p.y - c.pos.y, dz);
            if (m >= ARRIVAL_MOVE - 0.05) continue;
            of++;
            if (!probe.lineOfSight({ x: at0.x, y: at0.y + 1.35, z: at0.z }, { x: p.x, y: p.y + 1.02, z: p.z })) continue;
            n++;
            if (m < m0) [m0, near] = [m, p];
          }
        if (n) seeing++;
        if (n > most) [most, foot, found, best] = [n, at0, near, m0];
      }
    console.log(`[arrival] ${c.name}, archer ${id}: ${seeing} of ${feet} footholds of her post see some of the ground within 3 m, at most ${most} of ${of} places; from there the nearest is ${best.toFixed(1)} m from the spot, ${found ? Math.hypot(found.x - foot.x, found.y + 1.02 - foot.y - 1.35, found.z - foot.z).toFixed(1) : '-'} m from her bow`);
    expect(found, `${id} sees some of it`).not.toBeNull();
    const place = found!;
    const run = (strikes: boolean) => {
      let seen = 0, steps = 0, drew = 0;
      for (let i = 0; i < 20; i++) {
        const w = arena([{ ...her, pos: foot }], { ...c.pos }, { level: L, player: 'real' });
        w.run(0.05 + i * 0.21);
        w.player.respawn({ ...c.pos }, w.ctx());
        const stand = () => {
          Object.assign(w.player.pos, place);
          Object.assign(w.player.vel, at(0, 0, 0));
          (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
          w.alertAll();
          steps++;
          if ((w.archers[0] as unknown as { seen: boolean }).seen) seen++;
        };
        stand();
        if (strikes) {
          w.step(w.input([], ['attack']));
          w.step(w.input([], [], ['attack']));
        }
        w.run(6, emptyInput(), stand);
        if (draws(w)) drew++;
        for (const e of w.events('enemyTelegraph', (q) => q.kind === 'shoot')) expect(e.p.duration, 'her full warning').toBe(ARCHER.drawTelegraph);
      }
      return { drew, view: seen / steps };
    };
    const still = run(false), struck = run(true);
    const say = (r: { drew: number; view: number }) => `she drew in ${r.drew} of 20, he in her view ${(100 * r.view).toFixed(0)} % of the time`;
    console.log(`[arrival] ${c.name}: he stands in ${id}'s view: ${say(still)}; he strikes first: ${say(struck)}`);
    expect(still.view).toBeGreaterThan(0.8);
    expect(still.drew).toBe(0);
    expect(struck.drew).toBe(20);
  }, 300_000);
});
