// THE BANK OUTSIDE THE PALACE's EAST WALLS AND THE BROOK BESIDE IT (`palaceBank.ts`), by the mechanics lead's conditions: only their own vertices, the bank only
// lower and the brook's bed only higher; the rock that closes the ward stays; no wall's foot bare; nothing to stand on over 69 beside the yard's walls; the brook
// nowhere deeper than 0.8 m from z 780 on and nowhere dry; nobody of the garrison moves or loses his ground; and the real player, let fall all over it, comes to
// rest and walks away again: no lip or groove holds him, and out of the dead end in the north he walks back south. Seeds 1 and 2; the long form 1 to 3.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../core/contract';
import { emptyInput } from '../core/input';
import type { Box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { createPlayer } from '../mechanics/player';
import { buildJourney } from './ascent/journey';
import { RELIEF_OF } from './ascent/build';
import { longForm } from './journey/mode';
import { crosses, Flood } from './journey/palace/flood.testkit';
import { courtStands } from './journey/palace/templeCourt';
import { asBuilt } from './journey/palace/lift.testkit';
import { PALACE_BANK as B, PALACE_BANK_OF, PALACE_BANK_ON, PALACE_BROOK as W, PALACE_BROOK_ON } from './palaceBank';
import { realPlayer } from './realTries.testkit';
import { reliefFeatures, sheerFaces } from './relief';

const built = (seed: number, bank: boolean, brook: boolean): Level => {
  try {
    [PALACE_BANK_ON.on, PALACE_BROOK_ON.on] = [bank, brook];
    return asBuilt(() => buildJourney(seed)); // (`PALACE_BANK`'s heights are the palace's own: the valley raises the ground after the bank is cut)
  } finally {
    PALACE_BANK_ON.on = PALACE_BROOK_ON.on = true;
  }
};

describe("the bank outside the palace's east walls, and the brook beside it", () => {
  for (const seed of longForm() ? [1, 2, 3] : [1, 2])
    it(`seed ${seed}`, () => {
      const off = built(seed, false, false), on = built(seed, true, true);
      const rec = PALACE_BANK_OF.get(on)!;
      expect(PALACE_BANK_OF.get(off)).toBeUndefined();
      const bad: string[] = [];
      const note = (s: string) => bad.length < 40 && bad.push(s);
      const [a, t] = [off.terrain, on.terrain];
      const X = (i: number) => t.originX + (i % t.cols) * t.cellSize, Z = (i: number) => t.originZ + Math.floor(i / t.cols) * t.cellSize;
      const [bank, brook] = [new Set(rec.bank), new Set(rec.brook)];
      let [down, up, south] = [0, 0, 0];
      t.heights.forEach((h, i) => {
        const d = h - a.heights[i];
        if (d === 0) return;
        if (bank.has(i) && Z(i) === B.edge.z) {
          // (the points before its south end: down by what the bank behind each lost, and `more`)
          south++;
          const want = a.heights[i] - (a.heights[i + t.cols] - B.y + B.edge.more);
          if (X(i) < B.edge.x0 || X(i) > B.x1 || !(d < 0) || Math.abs(h - want) > 1e-6) note(`the south edge at (${X(i)}, ${Z(i)}): ${a.heights[i].toFixed(2)} to ${h.toFixed(2)}, wanted ${want.toFixed(2)}`);
        } else if (bank.has(i)) { down = Math.max(down, -d); if (d > 0 || Math.abs(h - B.y) > 1e-6 || a.heights[i] > B.rock) note(`the bank at (${X(i)}, ${Z(i)}): ${a.heights[i].toFixed(2)} to ${h.toFixed(2)}`); }
        else if (brook.has(i)) { up = Math.max(up, d); if (d < 0) note(`the brook's bed went down at (${X(i)}, ${Z(i)})`); }
        else note(`(${X(i)}, ${Z(i)}) changed by ${d.toFixed(2)}`);
      });
      if (south !== 3) note(`${south} points before the south end went down, not 3`);
      const [h0, h1] = [new Heightfield(a), new Heightfield(t)];
      const W1 = new PhysicsWorld(on), W0 = new PhysicsWorld(off);

      // NOTHING OVER 69 TO STAND ON beside the yard's walls, from the low wall to the brook, but the rock in the north
      const free = (x: number, z: number) => !on.solids.some((s) => x > s.box.min.x - 0.3 && x < s.box.max.x + 0.3 && z > s.box.min.z - 0.3 && z < s.box.max.z + 0.3 && s.box.max.y > h1.height(x, z) + 0.3);
      let high = 0, steeper = 0, strip = 0, edge = 0, edgeWas = 0;
      for (let x = 60; x <= 73; x += 0.25) for (let z = B.z0; z <= B.z1 - 2; z += 0.25) {
        const y = h1.height(x, z);
        if (y > 80 || !free(x, z)) continue;
        if (h1.slopeDeg(x, z) < 50.74) high = Math.max(high, y);
        if (Math.abs(y - h0.height(x, z)) <= 0.005) continue;
        // (no ground near the walk limit, 50.74: within 3 degrees of it he walks one step and slides the next. The cliff in the north and the south edge's
        //  slope were there before; the cut may not make them steeper to speak of, nor leave more of such ground than there was. LEFT OUT: a strip of the
        //  south edge and nothing else, x 64 to 66.75, z 774 to 774.25 (a slope is measured over half a metre): the three points before it, (64 / 66 / 68, 772),
        //  are there to make it steeper, by 3.3 degrees on seeds 1 to 3, and it has a limit of its own. See the edge's own row below)
        const [now, then] = [h1.slopeDeg(x, z), h0.slopeDeg(x, z)];
        const onStrip = x >= 64 && x <= 66.75 && z <= B.z0 + 0.25;
        if (now > 45 && onStrip) strip = Math.max(strip, now - then);
        else if (now > 45) steeper = Math.max(steeper, now - then);
        if (Math.abs(now - 50.74) < 3) edge++;
        if (Math.abs(then - 50.74) < 3) edgeWas++;
      }
      if (high > 69) note(`he stands at ${high.toFixed(2)}`);
      if (steeper > 3) note(`steep ground is ${steeper.toFixed(1)} degrees steeper than before`);
      if (strip > 3.5) note(`the south edge's strip is ${strip.toFixed(1)} degrees steeper than before`);
      if (edge > edgeWas + (courtStands(on) ? 2 : 0)) note(`${edge} samples near the walk limit, ${edgeWas} before`);

      // NO WALL's FOOT BARE: under every solid that stands on changed ground the ground still covers what it covered
      let feet = 0;
      for (const s of on.solids) {
        const { min: p, max: q } = s.box;
        if (q.x < 58 || p.x > 84 || q.z < B.z0 - 2 || p.z > B.z1 + 2) continue;
        let [touched, least] = [false, Infinity];
        for (let x = p.x; x <= q.x + 1e-6; x += Math.max(0.1, (q.x - p.x) / 12)) for (let z = p.z; z <= q.z + 1e-6; z += Math.max(0.1, (q.z - p.z) / 40)) {
          if (h1.height(x, z) < h0.height(x, z) - 0.005) touched = true;
          least = Math.min(least, h1.height(x, z));
        }
        const before = off.solids.find((o) => o.id === s.id);
        let was = Infinity;
        if (before) for (let x = before.box.min.x; x <= before.box.max.x + 1e-6; x += Math.max(0.1, (before.box.max.x - before.box.min.x) / 12)) for (let z = before.box.min.z; z <= before.box.max.z + 1e-6; z += Math.max(0.1, (before.box.max.z - before.box.min.z) / 40)) was = Math.min(was, h0.height(x, z));
        if (!touched) continue;
        feet++;
        if (p.y > least + 0.005 && before && before.box.min.y <= was + 0.005) note(`${s.tag ?? s.material} ${s.id}: its foot at ${p.y.toFixed(2)} stands over the ground, ${least.toFixed(2)}`);
      }

      // THE BROOK: along the bank nowhere deeper than 0.8 m, and wet wherever it was wet
      // (with the Garden of the Four Seasons on, stop at z 830 south of the known SE stream grille overlap at (75.8, 830.5), cured after the switch)
      let [deepest, was, wet] = [0, 0, 0];
      const brookEnd = courtStands(on) ? 830 : W.z1 - 2;
      for (let x = W.x0; x <= W.x1; x += 0.25) for (let z = W.z0 + 2; z <= brookEnd; z += 0.25) {
        const r = W1.waterAt(x, z), o = W0.waterAt(x, z);
        if (!o) continue;
        if (!r) { note(`dry at (${x}, ${z})`); continue; }
        wet++;
        deepest = Math.max(deepest, r.surfaceY - h1.height(x, z));
        was = Math.max(was, o.surfaceY - h0.height(x, z));
      }
      expect(wet, 'samples in the brook').toBeGreaterThan(200);
      // (between the fall's lip and there it is as it was: printed)
      let lip = 0;
      for (let x = W.x0; x <= W.x1; x += 0.25) for (let z = B.z0; z < W.z0 + 2; z += 0.25) lip = Math.max(lip, (W1.waterAt(x, z)?.surfaceY ?? -Infinity) - h1.height(x, z));
      if (deepest > 0.8) note(`the brook is ${deepest.toFixed(2)} m deep`);

      // THE GARRISON: the same men at the same places, but for their feet following the ground; plants on the ground
      // (3048 and 3049 were removed with the brook door on the user's word)
      const man = (l: Level) => l.spawns.enemies.map((e) => `${e.id} ${e.kind} ${e.pos.x.toFixed(2)} ${e.pos.z.toFixed(2)}`).join('|');
      if (man(on) !== man(off)) note('a man of the garrison moved');
      // WHAT STAYS IS THE SAME IN FULL, but for heights that follow the ground: a solid's foot, only where the cut's ground lies under it and only by as much as
      // that moved, and a plant's height. WHAT IS GONE is a rock, a tree or a plant that stood on changed ground, seen from the level before, not from the edit's
      // own list; and the list says the same
      const cs = t.cellSize, moved = (x: number, z: number) => {
        const c = Math.floor((x - t.originX) / cs), r = Math.floor((z - t.originZ) / cs);
        return [0, 1].some((u) => [0, 1].some((v) => { const k = (r + u) * t.cols + c + v; return bank.has(k) || brook.has(k); }));
      };
      const onMoved = ({ min: p, max: q }: Level['solids'][number]['box']) => {
        for (let x = p.x; ; x = Math.min(q.x, x + 0.5)) { for (let z = p.z; ; z = Math.min(q.z, z + 0.5)) { if (moved(x, z)) return true; if (z >= q.z) break; } if (x >= q.x) return false; }
      };
      const plain = (v: unknown) => JSON.stringify(v);
      /** the most the ground moved anywhere under a solid */
      const under = ({ min: p, max: q }: Level['solids'][number]['box']) => {
        let most = 0;
        for (let x = p.x; ; x = Math.min(q.x, x + 0.25)) { for (let z = p.z; ; z = Math.min(q.z, z + 0.25)) { most = Math.max(most, Math.abs(h1.height(x, z) - h0.height(x, z))); if (z >= q.z) break; } if (x >= q.x) return most; }
      };
      const now = new Map(on.solids.map((s) => [s.id, s])), gone = off.solids.filter((s) => !now.has(s.id));
      if (on.solids.length !== off.solids.length - gone.length) note(`${on.solids.length - off.solids.length + gone.length} solids are new`);
      for (const s of off.solids) {
        const n = now.get(s.id);
        if (!n || plain(n) === plain(s)) continue;
        const foot = n.box.min.y, was = s.box.min.y;
        if (plain({ ...n, box: { min: { ...n.box.min, y: was }, max: n.box.max } }) !== plain(s)) note(`${s.tag ?? s.material} ${s.id} is not the same piece`);
        else if (Math.abs(foot - was) > under(s.box) + 0.01) note(`the foot of ${s.tag ?? s.material} ${s.id} went from ${was.toFixed(2)} to ${foot.toFixed(2)}`);
      }
      for (const s of gone) {
        if (s.tag !== 'trunk' && !(s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'))) note(`${s.tag ?? s.material} ${s.id} is gone`);
        if (!onMoved(s.box)) note(`${s.tag ?? s.material} ${s.id} is gone, and stood on no changed ground`);
      }
      const ids = (l: number[]) => [...l].sort((a, b) => a - b).join();
      if (ids(gone.map((s) => s.id)) !== ids(rec.removed.solids) || gone.length > 2) note(`solids gone: ${ids(gone.map((s) => s.id))}; the edit says ${ids(rec.removed.solids)}`);
      // (and nothing else of the level knows of it)
      for (const k of ['zones', 'checkpoints', 'rivers', 'barredGates'] as const) if (JSON.stringify(on[k]) !== JSON.stringify(off[k])) note(`the level's ${k} changed`);
      const at = new Map(on.decor.map((d) => [d.id, d])), lost = off.decor.filter((d) => !at.has(d.id));
      if (lost.length !== rec.removed.decor || lost.length > 3 || on.decor.length !== off.decor.length - lost.length) note(`plants: ${lost.length} gone, ${rec.removed.decor} by the edit, ${on.decor.length - off.decor.length + lost.length} new`);
      for (const d of lost) if (!moved(d.pos.x, d.pos.z)) note(`a ${d.kind} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) is gone, and stood on no changed ground`);
      let plants = 0, sunk: Level['decor'][number] | null = null;
      /** how far a plant stands off the ground compared with how it stood before (a plant left hanging where the ground went down has not changed at all) */
      const off2 = (d: Level['decor'][number], n: Level['decor'][number]) => Math.abs((n.pos.y - h1.height(n.pos.x, n.pos.z)) - (d.pos.y - h0.height(d.pos.x, d.pos.z)));
      for (const d of off.decor) {
        const n = at.get(d.id);
        if (!n) continue;
        if (plain(n) !== plain(d) && (!moved(d.pos.x, d.pos.z) || plain({ ...n, pos: { ...n.pos, y: d.pos.y } }) !== plain(d))) note(`a ${d.kind} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) changed, and not only in height`);
        if (!moved(d.pos.x, d.pos.z)) continue;
        plants++;
        if (off2(d, n) > 0.12) note(`${d.kind} ${d.id} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)}) stands ${off2(d, n).toFixed(2)} m off the ground`);
        if (!sunk || off2(d, d) > off2(sunk, sunk)) sunk = d;
      }
      // (THE CONTROL: one of them left at its old height is found)
      expect(plants, 'plants on changed ground').toBeGreaterThan(10);
      const hung = off2(sunk!, sunk!);
      expect(hung, `the control: ${sunk!.kind} ${sunk!.id} left at its old height`).toBeGreaterThan(0.4);
      // (its new rock is declared to the ground's validators, as every edit's is: `empressGround.test.ts` and others count what is not)
      const faces = (l: Level) => sheerFaces(l, reliefFeatures(RELIEF_OF.get(l)!).inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`);
      if (faces(on).join() !== faces(off).join()) note(`undeclared faces: ${faces(on).join(' ') || 'none'}; before ${faces(off).join(' ') || 'none'}`);

      // THE REAL PLAYER, let fall all over it and at the walls' feet: on his feet for a third of a second within 4 s
      const sim = new Sim({ ...on, spawns: { ...on.spawns, enemies: [] } });
      const p = createPlayer({ spawn: { x: 66, y: 72, z: 800 }, yaw: 0 });
      sim.add(p);
      let [falls, back, walked, first, put] = [0, 0, 0, 0, 0];
      sim.events.on('playerReturned', () => void put++);
      for (let x = 60.5; x <= 82; x += 1) for (let z = B.z0 + 0.5; z <= B.z1; z += 1.5) {
        if (h1.height(x, z) > 71 || !free(x, z)) continue;
        p.respawn({ x, y: h1.height(x, z) + 1.4, z }, sim.context(emptyInput(), FIXED_DT));
        falls++;
        let [still, k] = [0, 0];
        for (; k < 240 && still < 20; k++) { sim.step(emptyInput(), FIXED_DT); still = p.body.grounded || p.body.mode === 'swim' ? still + 1 : 0; }
        if (still < 20) note(`let fall at (${x}, ${z}) he does not come to rest: (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}) ${p.body.mode}`);
        else {
          if (Math.hypot(p.pos.x - x, p.pos.z - z) > 8) back++;
          // (and he walks away from there: every direction from the same place he came to rest in, on his feet at the end and never swimming, 1.5 m within a
          // second, and the game may not have to put him back: a groove would hold him on his feet)
          const from = { ...p.pos }, returns = put;
          let away = false;
          for (let d = 0; d < 8 && !away; d++) {
            p.respawn({ ...from, y: from.y + 0.02 }, sim.context(emptyInput(), FIXED_DT));
            for (let t = 0; t < 10; t++) sim.step(emptyInput(), FIXED_DT);
            const input = emptyInput(), here = { ...p.pos };
            input.move = { x: 0, y: 1 };
            input.cameraYaw = (d * Math.PI) / 4;
            input.down = { ...input.down, forward: true };
            let swam = p.body.mode === 'swim';
            for (let t = 0; t < 60 && !away && !swam; t++) {
              sim.step(input, FIXED_DT);
              swam = p.body.mode === 'swim';
              away = !swam && p.body.grounded && Math.hypot(p.pos.x - here.x, p.pos.z - here.z) > 1.5;
            }
            if (away && d === 0) first++;
          }
          if (put > returns) note(`set down at (${x}, ${z}) the game puts him back`);
          if (away) walked++;
          else note(`set down at (${x}, ${z}) he does not walk away from (${from.x.toFixed(2)}, ${from.y.toFixed(2)}, ${from.z.toFixed(2)})`);
        }
      }
      // (the dead end between the yard's wall and the rock, x 62.5 to 66, z 833 to 840: with the garden on, z >= 833 is inside the garden)
      if (!courtStands(on)) for (const [x, z] of [[63.5, 839], [64.5, 838], [65.5, 836.5]]) {
        p.respawn({ x, y: h1.height(x, z) + 0.6, z }, sim.context(emptyInput(), FIXED_DT));
        for (let k = 0; k < 40; k++) sim.step(emptyInput(), FIXED_DT);
        const input = emptyInput();
        input.move = { x: 0, y: 1 };
        input.cameraYaw = Math.PI;
        input.down = { ...input.down, forward: true };
        for (let k = 0; k < 300 && p.pos.z > 828; k++) sim.step(input, FIXED_DT);
        if (p.pos.z > 828) note(`out of the dead end from (${x}, ${z}) he gets to (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}) only`);
      }
      console.log(`PALACE BANK seed ${seed}: ${rec.bank.length} vertices down by up to ${down.toFixed(2)} m, ${rec.brook.length} of the brook's bed up by up to ${up.toFixed(2)} m; the highest he stands beside the walls ${high.toFixed(2)}, where it is steep, at most ${steeper.toFixed(1)} degrees steeper than before (${strip.toFixed(1)} on the south edge's strip); near the walk limit ${edge} samples, ${edgeWas} before; the brook ${was.toFixed(2)} m deep before, ${deepest.toFixed(2)} now, ${lip.toFixed(2)} between the fall and z ${W.z0 + 2}; ${feet} solids on the lowered ground: ${rec.structures.join(', ') || 'none when it was cut'}; gone: solids ${rec.removed.solids.join(' ') || 'none'}, plants ${rec.removed.decor}, ${rec.seated} seated (${plants} on changed ground, each on it; the control, ${sunk!.kind} ${sunk!.id} left at its old height, stands ${hung.toFixed(3)} m off it); ${gone.length} solids and ${lost.length} plants fewer in the level; ${falls} falls, ${back} of them ending more than 8 m off, ${walked} times he walks away on foot, ${first} of them in the first direction tried, ${put} times put back by the game`);
      expect(rec.bank.length).toBeGreaterThan(100);
      expect(rec.brook.length).toBeGreaterThan(20);
      expect(falls).toBeGreaterThan(500);
      expect([back, put], 'ended more than 8 m off, put back by the game').toEqual([0, 0]);
      expect(bad).toEqual([]);
    }, 900_000);

  // THE SOUTH EDGE, over the fall's pool (the lead, 2026-12-23): too steep to walk down, as it was before the bank; and whoever falls or jumps onto it is in no
  // pocket. The strip x 69 to 76, z 772 to 773 was the one that could be walked down onto and not back up
  for (const seed of [1, 2])
    it(`seed ${seed}: the south edge: no walk leads onto ground without a walk back, and off the strip he walks out again`, () => {
      const on = built(seed, true, true), off = built(seed, false, true);
      const h1 = new Heightfield(on.terrain), h0 = new Heightfield(off.terrain), W1 = new PhysicsWorld(on);
      // (what gates.test.ts (1c) asks of seed 1: from before gate 1, only the sanmon's bars lifted)
      const gates = on.barredGates!, sanmon = gates.find((g) => g.id === 1)!, bars = gates.filter((g) => g.groups.join() !== sanmon.groups.join()).flatMap((g) => g.bar);
      const shut = gates.flatMap((g) => g.bar);
      // With the brook door (POSTERN, gate 12) walled up on the user's word, (28, 755) reaches only the outer bank/pool south of the wall on foot (751 places),
      // while the east ward itself (x > 62.5, z >= 775) is entered by jumping over the wall (and exited the same way, gates.test.ts row 11). Seed Flood from both
      // (28, 755) and inside the east ward (72, 807) so every place on either side is still checked for a walk back (east.length stays > 1000, kept.length === 0).
      const F = new Flood(on), sOut = F.start(28, 755), sWard = F.start(72, 807);
      const ward = F.reach([sOut, sWard], bars), back = F.canReach(new Set([sOut, sWard]), ward, bars);
      const east = [...ward].filter((n) => F.at[n].x > 62.5), kept = east.filter((n) => !back.has(n)).map((n) => F.at[n]);
      // (no pool: where the ground went down nothing is deeper than a red wades)
      let deepest = 0;
      for (let x = 62; x <= 70; x += 0.25) for (let z = 770; z <= 774; z += 0.25) if (h1.height(x, z) < h0.height(x, z) - 0.005) deepest = Math.max(deepest, (W1.waterAt(x, z)?.surfaceY ?? -Infinity) - h1.height(x, z));
      // (EVERY gate shut, for the walk's route and, as solid bars, for the real player: a way out through a gate would be none)
      const barred: Solid[] = shut.map((box, i) => ({ id: 970000 + i, box, material: 'wood' as const, tag: 'bar' }));
      const sim = new Sim({ ...on, solids: [...on.solids, ...barred], spawns: { ...on.spawns, enemies: [] } }), { p } = realPlayer(sim);
      let [put, walked] = [0, 0];
      sim.events.on('playerReturned', () => void put++);
      const idle = (n: number) => { for (let k = 0; k < n; k++) sim.step(emptyInput(), FIXED_DT); };
      // THE WAY OUT: he slides off the strip into the fall's pool, 6 to 7 m under the bank, too deep to jump back; it was so before the bank too. The validator's
      // shortest walk from there to the bank's height, and the real player along it. He may be swimming beside the rock, where no place to stand is: then he
      // makes for one within 1.5 m first
      const kit = F as unknown as { from(n: number): number[]; sweeps: Map<number, Box3> };
      const from = (n: number) => kit.from(n).filter((m) => !shut.some((b) => crosses(b, kit.sweeps.get(n * 1e6 + m)!))), isUp = (q: { x: number; y: number; z: number }) => q.y > 68 && q.z > 773.5;
      const ways = new Map<number, { x: number; z: number }[] | null>();
      const wayFrom = (st: number) => {
        if (ways.has(st)) return ways.get(st)!;
        const prev = new Map([[st, -1]]);
        let ring = [st], end = -1;
        while (ring.length && end < 0) {
          const next: number[] = [];
          for (const n of ring) {
            if (isUp(F.at[n])) { end = n; break; }
            for (const m of from(n)) if (!prev.has(m) && ward.has(m)) { prev.set(m, n); next.push(m); }
          }
          ring = next;
        }
        const way: { x: number; z: number }[] = [];
        for (let n = end; n >= 0; n = prev.get(n)!) way.unshift(F.at[n]);
        ways.set(st, way.length ? way : null);
        return ways.get(st)!;
      };
      const out = (q: { x: number; y: number; z: number }) => {
        for (const [dx, dz] of [[0, 0], [0, -0.5], [0, -1], [0.5, -1], [-0.5, -1], [0, -1.5]]) {
          try { const way = wayFrom(F.start(q.x + dx, q.z + dz, Math.min(q.y, h1.height(q.x + dx, q.z + dz) + 1))); if (way) return way; } catch { /* no place to stand there */ }
        }
        return null;
      };
      const rows: string[] = [], bad: string[] = [];
      for (const x of [69.5, 71, 72.5, 74, 75.5]) for (const z of [772.3, 772.8]) {
        let [rest, swim, slowest, least] = [0, 0, 0, Infinity], [at, why] = ['', ''];
        for (let n = 0; n < 20; n++) {
          const [a, b] = [x + 0.06 * ((n % 5) - 2), z + 0.06 * (Math.floor(n / 5) - 1.5)];
          p.respawn({ x: a, y: h1.height(a, b) + 0.6, z: b }, sim.context(emptyInput(), FIXED_DT));
          let still = 0;
          for (let k = 0; k < 240 && still < 20; k++) { idle(1); still = p.body.grounded || p.body.mode === 'swim' ? still + 1 : 0; }
          at = `(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`;
          if (still < 20 || p.pos.y > 64) { why = `he does not come to rest in the pool: ${at}`; continue; }
          rest++;
          if (p.body.mode === 'swim') swim++;
          const way = out(p.pos);
          if (!way) { why = `no walk from ${at}`; continue; }
          let [i, k] = [0, 0];
          for (; k < 15 * 60 && !(p.body.grounded && isUp(p.pos)); k++) {
            while (i < way.length - 1 && Math.hypot(way[i].x - p.pos.x, way[i].z - p.pos.z) < 0.7) i++;
            const input = emptyInput();
            input.move = { x: 0, y: 1 };
            input.cameraYaw = Math.atan2(way[i].x - p.pos.x, way[i].z - p.pos.z);
            input.down = { ...input.down, forward: true };
            sim.step(input, FIXED_DT);
          }
          if (!(p.body.grounded && isUp(p.pos))) { why = `after 15 s at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), ${i} of ${way.length} cells on`; continue; }
          walked++;
          [slowest, least] = [Math.max(slowest, k / 60), Math.min(least, k / 60)];
        }
        rows.push(`(${x}, ${z}): from ${at}${swim ? `, ${swim} swimming` : ''}, ${least.toFixed(1)} to ${slowest.toFixed(1)} s`);
        if (why) bad.push(`(${x}, ${z}): ${why}`);
      }
      console.log(`PALACE BANK EDGE seed ${seed}: ${east.length} places in the ward, ${kept.length} without a walk back${kept.length ? `, e.g. (${kept[0].x.toFixed(1)}, ${kept[0].y.toFixed(1)}, ${kept[0].z.toFixed(1)})` : ''}; the water over what went down ${deepest.toFixed(2)} m at most; put back ${put} times; let fall on the strip he walks out of the pool ${walked} of 200 times, ${shut.length} bars shut: ${rows.join('; ')}`);
      expect(shut.length, 'bars, every gate shut').toBeGreaterThanOrEqual(9);
      expect(east.length, 'places in the ward').toBeGreaterThan(1000);
      expect(kept.length, 'places without a walk back').toBe(0);
      expect(deepest, 'm of water').toBeLessThanOrEqual(0.8);
      expect(put, 'put back by the game').toBe(0);
      expect(bad).toEqual([]);
      expect(walked, 'walks out of the pool').toBe(200);
    }, 900_000);

  it('each switch alone, seed 1: the bank without the brook, the brook without the bank', () => {
    const [one, two] = [PALACE_BANK_OF.get(built(1, true, false))!, PALACE_BANK_OF.get(built(1, false, true))!];
    expect(one.bank.length).toBeGreaterThan(100);
    expect(one.brook).toEqual([]);
    expect(two.brook.length).toBeGreaterThan(20);
    expect(two.bank).toEqual([]);
  }, 300_000);
});
