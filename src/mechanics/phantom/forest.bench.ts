// BENCH ONLY — the forest walk (the journey's snowy bamboo forest, leg 4): the decent bot walks the leg's road from its
// start to the brook bridge (z 617) through the flagged phantom ambushes; seeds 1–20: deaths, pips lost per walk, the
// worst single ambush, two openers within 0.25 s. Not a suite test (the file name does not match *.test.ts): run it in a
// tree with the journey merged (origin/rn/journey + rn/phantom-ambush), copied to `forest.scratch.test.ts`, or with
//   npx vitest run --dir src/mechanics/phantom src/mechanics/phantom/forest.bench.ts
// The journey's compose module is loaded dynamically so this branch type-checks without it.
// Measured on rn/journey 7b5b37e + 9bb3cd2 (F1, F2): 0 deaths / 20, 0.45 pips a walk, worst ambush 2 pips, 0 double openers.
// HELD FOR AFTER THE LAUNCH (the Mechanics Lead's ruling): option (2) — the FIRST strike after a spring deals 2 pips, the
// rest 1; guard: a group of three can take at most 2 + 1 + 1 = 4 of 5 pips, never a kill from full health.
import { it } from 'vitest';
import type { Action, EnemySpawn } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng } from '../../core/math';
import { setupReal } from './testkit';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const END_Z = 617;
it('forest walk', async () => {
  const COMPOSE = '../../world/journey/compose';
  const { composeLeg4 } = (await import(/* @vite-ignore */ COMPOSE)) as { composeLeg4: (seed: number) => unknown };
  const rows: string[] = [];
  let deaths = 0, pipsTot = 0, worst = 0, doubles = 0, maxSimul = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const C = composeLeg4(seed) as B;
    const level = C.level;
    const road: { x: number; y: number; z: number }[] = C.structures.checks.road;
    const spawns: EnemySpawn[] = level.spawns.enemies.filter((e: B) => e.class === 'phantom' && e.ambush);
    const start = { ...road[0], y: road[0].y + 0.05 };
    const w = setupReal(spawns, start, level);
    const p = w.player as B;
    p.grantAbility?.('berserk'); p.grantAbility?.('fire'); p.grantAbility?.('phase');
    const rng = new Rng(0xf0e57 + seed * 131);
    const gid = new Map<number, number>(spawns.map((s) => [s.id, s.groupId]));
    const lostBy = new Map<number, number>();
    const rolls: number[] = [];
    w.sim.events.on('enemyTelegraph', (e: B) => {
      if (!gid.has(e.enemyId)) return;
      if (rng.next() < 0.2) return; // the decent bot misses one tell in five
      const react = 0.25 + rng.range(-0.04, 0.04);
      rolls.push(w.sim.time + Math.max(react, e.duration - 0.1));
    });
    const strikeTimes: { t: number; id: number }[] = [];
    w.sim.events.on('hit', (e: B) => {
      if (e.targetId !== p.id || !gid.has(e.attackerId) || !(e.damage > 0)) return;
      strikeTimes.push({ t: w.sim.time, id: e.attackerId });
      const g = gid.get(e.attackerId)!;
      lostBy.set(g, (lostBy.get(g) ?? 0) + e.damage);
    });
    let wp = 1, n = 0, side = 1, lastAtk = -9;
    const hp0 = p.hp();
    for (; n < 60 * 120 && p.alive() && p.pos.z < END_Z; n++) {
      while (wp < road.length - 1 && Math.hypot(road[wp].x - p.pos.x, road[wp].z - p.pos.z) < 1.5) wp++;
      const t = w.sim.time;
      // the nearest awake, present phantom
      let foe: B = null, fd = Infinity;
      for (const ph of w.phantoms as B[]) {
        if (!ph.alive() || ph.awareness() === 'unaware') continue;
        const v = ph.view();
        if ((v.presence ?? 1) < 0.5) continue;
        const d = Math.hypot(ph.pos.x - p.pos.x, ph.pos.z - p.pos.z);
        if (d < fd) { fd = d; foe = ph; }
      }
      const tgt = foe && fd < 8 ? foe.pos : road[wp];
      const yaw = Math.atan2(tgt.x - p.pos.x, tgt.z - p.pos.z);
      const ri = rolls.findIndex((r) => r <= t && r > t - 0.05);
      const down: Action[] = [], pressed: Action[] = [];
      if (ri >= 0) { rolls.splice(ri, 1); side = -side; down.push(side > 0 ? 'right' : 'left'); pressed.push('dodge'); }
      else if (foe && fd < 2.3 && t - lastAtk > 0.3) { pressed.push('attack'); lastAtk = t; }
      else if (!foe || fd > 1.8) down.push('forward');
      w.step(scriptedInput(down, pressed, [], yaw));
    }
    // two openers at once: two different phantoms' damaging hits within 0.25 s
    let dbl = 0;
    for (let i = 1; i < strikeTimes.length; i++) if (strikeTimes[i].t - strikeTimes[i - 1].t < 0.25 && strikeTimes[i].id !== strikeTimes[i - 1].id) dbl++;
    doubles += dbl;
    const awake = Math.max(0, ...[...new Set(spawns.map((s) => s.groupId))].map((g) => (w.phantoms as B[]).filter((ph) => ph.groupId === g).length));
    maxSimul = Math.max(maxSimul, awake);
    const lost = hp0 - p.hp();
    const died = !p.alive();
    if (died) deaths++;
    pipsTot += Math.min(lost, hp0);
    const w1 = Math.max(0, ...lostBy.values());
    worst = Math.max(worst, w1);
    rows.push(`seed ${seed}: ${died ? 'DIED' : p.pos.z >= END_Z ? 'through' : 'timeout'} t ${w.sim.time.toFixed(1)} s, pips lost ${lost} (by group ${JSON.stringify([...lostBy])}), ambush cues ${w.events('ambush').length}, phantoms killed ${(w.phantoms as B[]).filter((ph) => !ph.alive()).length}/${spawns.length}, double openers ${dbl}`);
  }
  console.log('FOREST\n' + rows.join('\n') + `\nFOREST TOTAL deaths ${deaths}/20 · pips lost per walk ${(pipsTot / 20).toFixed(2)} · worst single ambush ${worst} pips · double openers ${doubles}`);
});
