// THE PALACE FORTRESS's GROUND (`palaceGround.ts`): against the same stretched journey with only this edit off —
//   (1) every changed vertex is a rect's (inside it), at its height; every rect vertex at its height but the rim's rock
//       (> 80 m);
//   (2) nothing outside the changed cells moves: solids (by id and box) but the natural rocks and trunks removed, decor but
//       the items removed, zones, spawns, checkpoints, rivers, paths; south of the fortress (z < 786) the level identical;
//   (3) the dry moat: its floor flat at 65 from end to end, no water in it.
// The hillside outside the west walls (`palaceSlope.ts`), the last thing this step does, is off in both levels: what it changes is held piece by
// piece in `palaceSlope.test.ts`, which also holds that it touches nothing inside the walls. So are the bank outside the east walls and the brook beside it
// (`palaceBank.ts`, `palaceBank.test.ts`).
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { asBuilt } from './journey/palace/lift.testkit';
import { PALACE_GROUND, PALACE_GROUND_OF, PALACE_GROUND_ON, palaceRectVertex, palaceRaisedVertex } from './palaceGround';
import { PALACE_BANK_ON, PALACE_BROOK_ON } from './palaceBank';
import { PALACE_SLOPE_ON } from './palaceSlope';
import { LEG4_LAKE } from './relief';
import { jzRect, STRETCH_OF } from './stretch';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const T = 2_400_000;

function build(seed: number, ground: boolean): Level {
  PALACE_GROUND_ON.on = ground;
  PALACE_SLOPE_ON.on = PALACE_BANK_ON.on = PALACE_BROOK_ON.on = false;
  try {
    return asBuilt(() => buildJourney(seed)); // (the heights here are the palace's own: that the valley raises its ground as one piece is `lift.test.ts`)
  } finally {
    PALACE_GROUND_ON.on = true;
    PALACE_SLOPE_ON.on = PALACE_BANK_ON.on = PALACE_BROOK_ON.on = true;
  }
}

describe('the palace fortress ground (post-stretch)', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const off = build(seed, false);
      const on = build(seed, true);
      const rec = PALACE_GROUND_OF.get(on)!;
      expect(rec, 'the palace ground ran').toBeTruthy();
      const t = on.terrain;
      const C = t.cols;
      const cs = t.cellSize;
      const Xk = (k: number) => t.originX + (k % C) * cs;
      const Zk = (k: number) => t.originZ + Math.floor(k / C) * cs;
      const faults: string[] = [];
      const note = (s: string) => {
        if (faults.length < 12) faults.push(s);
      };
      // (THE SWITCH TAKES TWO MORE PIECES OF GROUND: the frozen lake's island — square on, main's round one off, its tree with it —
      // and K9's cleared rocks. Both are pinned record by record in `palaceOff.test.ts`; here they are left out of the edit's own)
      const I = LEG4_LAKE.island;
      const isle = jzRect({ x0: I.x0 - I.bank, x1: I.x1 + I.bank, z0: I.z0 - I.bank, z1: I.z1 + I.bank }, on);
      const onIsle = (x: number, z: number) => x >= isle.x0 - 1e-6 && x <= isle.x1 + 1e-6 && z >= isle.z0 - 1e-6 && z <= isle.z1 + 1e-6;
      const k9 = new Set((STRETCH_OF.get(on)?.replaced ?? []).filter((q) => q.by === 'the palace' && q.kind === 'solid' && q.removed).map((q) => q.id));
      const isleTree = (q: Level['solids'][number]) => q.tag === 'trunk' && onIsle((q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2);
      // (1) the heights
      const owner = (x: number, z: number) => {
        let o: (typeof PALACE_GROUND.rects)[number] | undefined;
        for (const R of PALACE_GROUND.rects) if (palaceRectVertex(R, x, z)) o = R;
        return o;
      };
      let changed = 0;
      let lowest = Infinity;
      let highest = -Infinity;
      for (let k = 0; k < t.heights.length; k++) {
        const x = Xk(k);
        const z = Zk(k);
        const R = owner(x, z);
        const d = t.heights[k] - off.terrain.heights[k];
        if (Math.abs(d) > 1e-9) {
          changed++;
          lowest = Math.min(lowest, d);
          highest = Math.max(highest, d);
          // (the ward's crease, the gorge's rim and the rock behind the upper ward: only ever raised; `palaceCreases.test.ts` and `palaceRim.test.ts` hold the rest)
          if (!R && !onIsle(x, z) && !(palaceRaisedVertex(x, z) && d > 0)) note(`changed outside the rects at (${x}, ${z})`);
        }
        if (R && off.terrain.heights[k] <= PALACE_GROUND.rim && Math.abs(t.heights[k] - R.y) > 1e-6) note(`${R.name} at (${x}, ${z}) reads ${t.heights[k].toFixed(2)}, not ${R.y}`);
        if (R && off.terrain.heights[k] > PALACE_GROUND.rim && Math.abs(d) > 1e-9) note(`the rim at (${x}, ${z}) changed`);
      }
      // (2) the records — but those the palace's own post-stretch job added or reshaped (the stretch's `replaced`, by 'the
      // palace': the world coder's pieces stand from under the ground they sit on, so they follow it — their geometry is the
      // palace validator's to judge)
      // (each build by ITS OWN list: the palace's piece count follows the ground — a step whose tread the ground would bury is
      // left out — so the two builds' palace pieces carry different ids, the world coder's report on 98d78a4c)
      const palaceOwn = (L: Level, kind: string) => new Set((STRETCH_OF.get(L)?.replaced ?? []).filter((q) => q.by === 'the palace' && q.kind === kind).map((q) => q.id));
      // (what is built AFTER the palace counts on from its last id, so it carries different ids in the two builds: compared without them)
      const after = (L: Level) => {
        const ids = new Set((STRETCH_OF.get(L)?.replaced ?? []).filter((q) => q.kind === 'solid' && q.added && q.by === 'the pond crossing').map((q) => q.id));
        return { ids, pieces: JSON.stringify(L.solids.filter((s) => ids.has(s.id)).map((s) => ({ ...s, id: 0 }))) };
      };
      if (after(on).pieces !== after(off).pieces) note("the pond's stone bridge differs");
      const mine = (L: Level) => {
        const own = (kind: string) => palaceOwn(L, kind);
        const later = after(L).ids;
        const [so, de, zo, ck, pa] = [own('solid'), own('decor'), own('zone'), own('checkpoint'), own('path')];
        return {
          solids: L.solids.filter((s) => !so.has(s.id) && !later.has(s.id) && !k9.has(s.id) && !isleTree(s)),
          decor: L.decor.filter((d) => !de.has(d.id) && d.tag !== 'snow-sakura'),
          zones: L.zones.filter((q) => !zo.has(q.id)),
          checkpoints: L.checkpoints.filter((q) => !ck.has(q.id)),
          paths: (L.paths ?? []).filter((q) => !pa.has(q.id)),
        };
      };
      const offM = mine(off);
      const onM = mine(on);
      const onCell = (x: number, z: number) => {
        const c = Math.floor((x - t.originX) / cs);
        const r = Math.floor((z - t.originZ) / cs);
        return [[0, 0], [1, 0], [0, 1], [1, 1]].some(([dc, dr]) => rec.edited.includes((r + dr) * C + c + dc));
      };
      const removed = new Set(rec.removed.solids);
      const onById = new Map(onM.solids.map((s) => [s.id, s]));
      for (const s of offM.solids) {
        const q = onById.get(s.id);
        if (removed.has(s.id)) {
          if (q) note(`solid #${s.id} recorded removed but still stands`);
          continue;
        }
        if (!q) note(`solid #${s.id} ${s.tag ?? ''} missing`);
        else if (JSON.stringify(q) !== JSON.stringify(s)) note(`solid #${s.id} ${s.tag ?? ''} changed`);
      }
      // (only the removals that stand in the "off" build: a rock the palace's own clearing already took there is not counted
      // twice — the world coder's report on ae041589)
      const offIds = new Set(offM.solids.map((so) => so.id));
      const removedHere = [...removed].filter((i) => offIds.has(i)).length;
      if (onM.solids.length !== offM.solids.length - removedHere) note('a solid added');
      const onDecor = new Set(onM.decor.map((d) => JSON.stringify(d)));
      let decorGone = 0;
      for (const d of offM.decor)
        if (!onDecor.has(JSON.stringify(d))) {
          decorGone++;
          if (!onCell(d.pos.x, d.pos.z)) note(`decor #${d.id} off the changed cells missing`);
        }
      if (decorGone !== rec.removed.decor) note(`decor removed ${decorGone}, recorded ${rec.removed.decor}`);
      if (onM.decor.length !== offM.decor.length - decorGone) note('decor added');
      for (const k of ['zones', 'checkpoints', 'paths'] as const) if (JSON.stringify(onM[k]) !== JSON.stringify(offM[k])) note(`${k} differ`);
      for (const k of ['rivers', 'forts'] as const) if (JSON.stringify(on[k]) !== JSON.stringify(off[k])) note(`${k} differ`);
      // (spawns: the palace's own, by 'the palace', aside)
      const sp = (L: Level) => {
        const ownEnemy = palaceOwn(L, 'enemy');
        return JSON.stringify({ ...L.spawns, enemies: L.spawns.enemies.filter((e) => !ownEnemy.has(e.id)) });
      };
      if (sp(on) !== sp(off)) note('spawns differ');
      // (south of the fortress: the terrain identical)
      for (let k = 0; k < t.heights.length; k++) if (Zk(k) < 786 && t.heights[k] !== off.terrain.heights[k]) note(`south of the fortress at (${Xk(k)}, ${Zk(k)})`);
      // (3) the moat
      const M = PALACE_GROUND.rects.find((r) => r.name === 'the dry moat')!;
      const hf = new Heightfield(t);
      const W = new PhysicsWorld(on);
      let wet = 0;
      let off65 = 0;
      // (over its grid extent: the vertices inside it)
      const gz0 = Math.ceil((M.z0 - t.originZ) / cs) * cs + t.originZ;
      const gz1 = Math.floor((M.z1 - t.originZ) / cs) * cs + t.originZ;
      for (let z = gz0; z <= gz1; z += 0.5)
        for (let x = M.x0; x <= M.x1; x += 0.5) {
          if (W.waterAt(x, z)) wet++;
          if (Math.abs(hf.height(x, z) - 65) > 1e-6) off65++;
        }
      if (wet) note(`${wet} moat points under water`);
      // (dry is the level's property: no water and no lake ice — paint 5, the frozen lake's — anywhere in the moat's cut, its
      // floor and both faces, x −30 … −22)
      let cutWet = 0;
      let cutIce = 0;
      for (let z = M.z0 - 2; z <= M.z1 + 2; z += 0.5) for (let x = M.x0 - 2; x <= M.x1 + 2; x += 0.5) if (W.waterAt(x, z)) cutWet++;
      if (t.paint)
        for (let k = 0; k < t.heights.length; k++) {
          const x = Xk(k);
          const z = Zk(k);
          if (x >= M.x0 - 2 - 1e-6 && x <= M.x1 + 2 + 1e-6 && z >= M.z0 - 2 - 1e-6 && z <= M.z1 + 2 + 1e-6 && t.paint[k] === 5) cutIce++;
        }
      if (cutWet) note(`${cutWet} points of the moat's cut under water`);
      if (cutIce) note(`${cutIce} vertices of the moat's cut painted lake ice`);
      if (off65) note(`${off65} moat points off its 65 floor`);
      console.log(
        `PALACE GROUND seed ${seed}: ${changed} vertices changed (${lowest.toFixed(2)} … +${highest.toFixed(2)} m); removed ${rec.removed.solids.length} natural solids [${rec.removed.solids.join(' ')}], ${rec.removed.decor} decor; ` +
          `structures on changed cells ${rec.structuresOnEdited.join(', ') || 'none'}; spawns ${rec.spawnsOnEdited.join(', ') || 'none'}; checkpoints ${rec.checkpointsOnEdited.join(', ') || 'none'}`,
      );
      expect(faults).toEqual([]);
    }, T);
});
