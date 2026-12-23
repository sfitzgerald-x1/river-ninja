// ARCHER 2051 AND THE VILLAGE'S BRIDGE: launched from its crown she would lift the player to within 3.15 m of the wall's top (the Movement Audit), so
// she must never get there. The real player tries to bring her: he drives her before him, he leads her on, and he strikes her on from behind, each
// time along the way a player takes to the bridge. THE CONTROL: the same tries on an archer without a box, who has to leave her ground.
import { afterEach, describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { arena } from '../../mechanics/archer/testkit';
import { yawToward } from '../../mechanics/shared/targeting';
import { buildJourney } from '../ascent/journey';
import { TOWN_ROAD } from './summerRoad';
import { LEFT_PATH, SUMMER_WOOD, summerSwitches } from './summerWood';

const Q = SUMMER_WOOD.quiet as unknown as { on: boolean; archer: { id: number } };
const was = Q.on;
const undo: (() => void)[] = [];
afterEach(() => { while (undo.length) undo.pop()!(); Q.on = was; });
const flat = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const nearest = (w: readonly (readonly number[])[], p: readonly number[]) => w.reduce((best, q, k) => (flat(q, p) < flat(w[best], p) ? k : best), 0);
/** the way from her stand to the crown of the bridge: the left path, then the road from where the two meet */
const WAY = (() => {
  const end = LEFT_PATH[LEFT_PATH.length - 1];
  const road = TOWN_ROAD.slice(nearest(TOWN_ROAD, end));
  return [...LEFT_PATH, ...road.slice(0, road.findIndex(([x, z]) => x > -47 && z > 130) + 1)];
})();
/** THE ARCHERS' BORDER: do archers keep to their own ground (`EnemySpawn.guardBox`) yet? This whole file judges it. Set it true, here and in
 *  summerQuiet.test.ts, when archers read `guardBox` */
const ARCHERS_KEEP_THEIR_BOX: boolean = false;
const TRIES = 10, SECS = 90;
type How = 'driven' | 'led on' | 'struck on';

describe.runIf(ARCHERS_KEEP_THEIR_BOX)('archer 2051 is not to be brought to the village\'s bridge', () => {
  for (const seed of [1, 8]) it(`seed ${seed}`, async () => {
    undo.push(summerSwitches(true));
    Q.on = true;
    const L = buildJourney(seed);
    const authored = L.spawns.enemies.find((e) => e.id === Q.archer.id)!;
    expect(authored.guardBox, 'her box').toBeDefined();
    const box = authored.guardBox!;
    const deck = L.solids.filter((s) => s.tag === 'town-bridge-deck').map((s) => s.box);
    expect(deck.length, 'the bridge').toBeGreaterThan(0);
    expect(Math.min(...deck.map((b) => flat(WAY[WAY.length - 1], [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2]))), 'the way ends on the bridge').toBeLessThan(6);
    const off = (p: Vec3, b: { min: Vec3; max: Vec3 }) => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z));
    const toBridge = (p: Vec3) => Math.min(...deck.map((b) => off(p, b)));
    const bad: string[] = [];
    for (const boxed of [true, false]) for (const how of ['driven', 'led on', 'struck on'] as How[]) {
      const rows: { out: number; own: number; bridge: number; end: number; hits: number; at: string }[] = [];
      for (let k = 0; k < TRIES; k++) {
        const spawn: EnemySpawn = structuredClone(authored);
        if (!boxed) delete spawn.guardBox;
        // off her stand, on open ground in her box; he begins 4 to 6 m from her
        const [sx, sz] = [4 + ((k * 3) % 5) - 2, 38 + ((k * 7) % 5)];
        const turn = ((k + 0.3) / TRIES) * 2 * Math.PI;
        const w = arena([spawn], { x: sx + Math.sin(turn) * 5, y: spawn.pos.y + 1, z: sz + Math.cos(turn) * 5 }, { level: L });
        const a = w.archers[0];
        const healed = (b: unknown) => (b as { health: { heal(n: number): void } }).health.heal(999);
        w.run(0.1);
        Object.assign(a.pos, { x: sx, z: sz, y: w.sim.physics.groundHeight(sx, sz, spawn.pos.y + 3).y });
        a.vel.x = a.vel.y = a.vel.z = 0;
        w.alertAll();
        const r = { out: 0, own: 0, bridge: Infinity, end: 0, hits: 0, at: '' };
        let [swing, before] = [0, 0];
        w.run(SECS, (t) => {
          const p = w.player.pos;
          if (how === 'led on') {
            // ahead of her on the way; he waits while she is far behind, and lets her see him
            if (distXZ(p, a.pos) > 16) { w.setCamera(yawToward(p, a.pos)); return w.input(); }
            const [x, z] = WAY[Math.min(WAY.length - 1, nearest(WAY, [p.x, p.z]) + 3)];
            w.setCamera(yawToward(p, { x, y: 0, z }));
            return w.input(['forward']);
          }
          const [x, z] = WAY[Math.min(WAY.length - 1, nearest(WAY, [a.pos.x, a.pos.z]) + 4)];
          const d = Math.hypot(a.pos.x - x, a.pos.z - z) || 1;
          const gap = how === 'driven' ? 4 + 1.5 * Math.sin(t * 0.7 + k) : 1.3;
          const goal = { x: a.pos.x + ((a.pos.x - x) / d) * gap, y: 0, z: a.pos.z + ((a.pos.z - z) / d) * gap };
          if (how === 'struck on' && distXZ(p, a.pos) < 2.2 && t - swing > 0.45) {
            swing = t;
            w.setCamera(yawToward(p, a.pos));
            return w.input(['forward'], ['attack']);
          }
          if (distXZ(p, goal) < 0.3) { w.setCamera(yawToward(p, a.pos)); return w.input(); }
          w.setCamera(yawToward(p, goal));
          return w.input(['forward']);
        }, () => {
          healed(a);
          healed(w.player);
          const o = off(a.pos, box);
          // (a step of HER OWN out of it: farther out than a step before, and he does not touch her. Cornered at the edge his body alone moved her 7 cm)
          if (o > before + 1e-6 && distXZ(w.player.pos, a.pos) > 0.85) r.own = Math.max(r.own, o);
          before = o;
          if (o > r.out) [r.out, r.at] = [o, `(${a.pos.x.toFixed(0)}, ${a.pos.z.toFixed(0)}) at ${w.sim.time.toFixed(0)} s`];
          r.bridge = Math.min(r.bridge, toBridge(a.pos));
        });
        r.end = off(a.pos, box);
        r.hits = w.events('hit', (e) => e.targetId === a.id).length;
        rows.push(r);
        await new Promise((d) => setTimeout(d, 0));
      }
      const say = `${boxed ? 'WITH her box' : 'without one'}, ${how}`;
      const [out, bridge] = [Math.max(...rows.map((r) => r.out)), Math.min(...rows.map((r) => r.bridge))];
      console.log(`LURE seed ${seed}, ${say}: ${rows.length} tries of ${SECS} s; at most ${out.toFixed(2)} m out of her box (${how === 'struck on' ? 'where his blows carry her, he not touching her' : 'by steps of her own'} ${Math.max(...rows.map((r) => r.own)).toFixed(3)}), never nearer than ${bridge.toFixed(1)} m to the bridge; struck ${rows.reduce((n, r) => n + r.hits, 0)} times; out at the end ${rows.map((r) => r.end.toFixed(1)).join(' ')}; farthest ${rows.reduce((m, r) => (r.out > m.out ? r : m)).at || '-'}`);
      const own = Math.max(...rows.map((r) => r.own));
      if (boxed && how !== 'struck on' && own > 1e-3) bad.push(`${say}: ${own.toFixed(3)} m out of her box by steps of her own`);
      if (boxed && bridge < 60) bad.push(`${say}: ${bridge.toFixed(1)} m from the bridge`);
      if (boxed && how === 'struck on' && rows.every((r) => r.hits === 0)) bad.push(`${say}: he never struck her, the row proves nothing`);
      if (!boxed && how === 'driven' && out < 5) bad.push(`${say}: she does not leave her ground without it either, the row proves nothing`);
    }
    expect(bad).toEqual([]);
  }, 1_800_000);
});
