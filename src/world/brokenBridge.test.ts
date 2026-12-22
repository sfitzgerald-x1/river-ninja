// THE BROKEN BRIDGE (`addBrokenBridge`), on a gorge cut here with the terrain coder's rims (x 58 and 102) into the built valley's
// raised ground, until his own is in the build; seed 1, or 1–12 with `JOURNEY_LONG=1`:
//  - every length is the number given, whatever they are (three layouts), the two decks level, the pier as high over them as asked, each half's deck as long
//    as asked;
//  - the pier's eastern edge is one the real player grabs and pulls himself up by;
//  - nothing else stands in the gorge beside it;
//  - the REAL player sprints from the bank out along each half, down the middle and along both edges: onto it without a stop, at
//    full speed at its end, never through it; and off its end without a jump he drops into the gorge.
//  - A FALL PUTS HIM BACK ON THE HALF HE CAME FROM: from the east half he drops into the first gap, and from the pier into the
//    second; both times the gorge's boundary water returns him, unhurt, to the east half. (And from the west half, to the west.)
// Whether a gap can be crossed, and by what, is the movement coder's to measure.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from './ascent/journey';
import { addBrokenBridge, BROKEN_BRIDGE, type BrokenBridge, FOREST_BRIDGES_OF } from './forestBridges';
import { longForm } from './journey/mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1];
const RIMS = { west: 58, east: 102 };
const LAYOUTS: Record<string, BrokenBridge> = {
  shipped: BROKEN_BRIDGE,
  'no pier, one 28 m gap': { ...BROKEN_BRIDGE, deck: { east: 8.5, west: 9 }, east: 8, firstGap: 28, pier: null, secondGap: 0 },
  'a thin low pier': { ...BROKEN_BRIDGE, deck: { east: 10, west: 8 }, east: 3, firstGap: 12.5, pier: { x: 1.2, z: 3, over: -0.8 }, secondGap: 22 },
};

/** the valley with a plain gorge under the bridge's site and no whole bridge there */
function gorge(seed: number): Level {
  const L = buildJourney(seed);
  const upper = new Set((FOREST_BRIDGES_OF.get(L) ?? []).filter((b) => b.box.min.z > 658).map((b) => b.solid));
  L.solids = L.solids.filter((s) => !upper.has(s.id) && !(s.box.max.z > 680 && s.box.min.z < 716 && s.box.max.x > 54 && s.box.min.x < 106));
  const t = L.terrain;
  for (let z = 682; z <= 712; z += t.cellSize)
    for (let x = RIMS.west + t.cellSize; x < RIMS.east; x += t.cellSize) t.heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] = 60;
  L.rivers = L.rivers.filter((r) => !r.points.some((p) => p.y > 680 && p.y < 716 && p.x > 60 && p.x < 100));
  // (its banks flat behind both rims, as the terrain coder makes them)
  for (let z = 686; z <= 696; z += t.cellSize)
    for (const x of [48, 50, 52, 54, 56, 58, 102, 104, 106, 108, 110, 112]) t.heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] = 74.8;
  // (its boundary water, as the terrain coder's: from just inside the rims, 0.6 m under the surface)
  L.zones.push({ id: Math.max(...L.zones.map((z) => z.id)) + 1, kind: 'deepWater', box: { min: { x: RIMS.west + 1, y: 57, z: 683 }, max: { x: RIMS.east - 1, y: 61, z: 711 } }, tag: 'valley gorge' });
  L.spawns.enemies = [];
  return L;
}

describe('the broken bridge', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, { timeout: 1_200_000 }, () => {
      const bad: string[] = [];
      const ground = gorge(seed);
      for (const [name, B] of Object.entries(LAYOUTS)) {
        const L = structuredClone(ground);
        const n = L.solids.length;
        const b = addBrokenBridge(L, RIMS, B);
        const mine = L.solids.slice(n);
        const say = (m: string) => bad.push(`${name}: ${m}`);
        const near = (p: number, q: number) => Math.abs(p - q) < 1e-9;
        const wood = mine.filter((s) => s.material === 'wood');
        const west = b.westEnd - Math.min(...wood.map((s) => s.box.min.x));
        const east = Math.max(...wood.map((s) => s.box.max.x)) - b.eastEnd;
        if (!near(RIMS.east - b.eastEnd, B.east)) say('the east half does not reach as asked');
        if (B.pier) {
          const q = mine.find((s) => s.tag === 'broken-bridge-pier')!.box;
          if (!near(b.eastEnd - q.max.x, B.firstGap) || !near(q.min.x - b.westEnd, B.secondGap)) say(`the gaps are ${(b.eastEnd - q.max.x).toFixed(2)} and ${(q.min.x - b.westEnd).toFixed(2)}`);
          if (!near(q.max.x - q.min.x, B.pier.x) || !near(q.max.z - q.min.z, B.pier.z) || !near(q.max.y - b.top, B.pier.over)) say('the pier is not the size asked');
          if (q.min.y > 60) say('the pier hangs over the bed');
        } else if (!near(b.eastEnd - b.westEnd, B.firstGap) || mine.some((s) => s.material === 'stone')) say('no single gap as asked');
        if (west < B.deck.west - 1e-9 || east < B.deck.east - 1e-9) say(`only ${west.toFixed(1)} / ${east.toFixed(1)} m of deck`);
        if (new Set(wood.map((s) => s.box.max.y)).size !== 1) say('the halves are not level');
        const other = L.solids.slice(0, n).filter((s) => s.box.max.x > RIMS.west + 0.1 && s.box.min.x < RIMS.east - 0.1 && s.box.max.z > 684 && s.box.min.z < 698);
        if (other.length) say(`beside it stands ${other.map((s) => `${s.tag} #${s.id}`).join(', ')}`);
        if (Math.max(...b.steps) > 0.34) say(`a step of ${Math.max(...b.steps).toFixed(2)} m onto a half`);
        if (B !== BROKEN_BRIDGE) continue;
        const sim = new Sim(L);
        const p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0, maxHp: 999 });
        sim.add(p);
        const speeds: string[] = [];
        for (const dir of [1, -1])
          for (const dz of [0, -1.5, 1.5]) {
            const start = dir > 0 ? b.westEnd - west - 6 : b.eastEnd + east + 6;
            const end = dir > 0 ? b.westEnd : b.eastEnd;
            p.respawn({ x: start, y: sim.physics.groundHeight(start, 691 + dz).y + 0.02, z: 691 + dz }, sim.context(emptyInput(), FIXED_DT));
            for (let k = 0; k < 6; k++) sim.step(emptyInput(), FIXED_DT);
            let slow = 0;
            let at = 0;
            let k = 0;
            for (; k < 300 && (end - p.pos.x) * dir > 0; k++) {
              sim.step(inp({ yaw: (dir * Math.PI) / 2, down: ['forward', 'sprint'] as Action[] }), FIXED_DT);
              if (k > 40 && Math.abs(p.vel.x) < 8) slow++;
              if ((end - p.pos.x) * dir > 0.4) at = Math.abs(p.vel.x);
              if ((end - p.pos.x) * dir < west - 1 && p.pos.y < b.top - 0.1 && (end - p.pos.x) * dir > 0.4) bad.push(`through the deck at x ${p.pos.x.toFixed(1)}`);
            }
            if (k >= 300 || slow) bad.push(`the run ${dir > 0 ? 'east' : 'west'} along z ${691 + dz}: ${k >= 300 ? `stopped at x ${p.pos.x.toFixed(1)}` : `slowed for ${slow} ticks`}`);
            speeds.push(at.toFixed(1));
            let low = Infinity;
            for (let j = 0; j < 240 && low > b.top - 5; j++) {
              sim.step(inp({ yaw: (dir * Math.PI) / 2, down: ['forward'] as Action[] }), FIXED_DT);
              low = Math.min(low, p.pos.y);
            }
            if (low > b.top - 5) bad.push(`he ran off the ${dir > 0 ? 'west' : 'east'} half and never fell: lowest ${low.toFixed(1)}`);
          }
        // THE PIER's EASTERN EDGE: from the air beside it, his head just under its top, he holds forward and climbs up
        const pierTop = b.top + B.pier!.over;
        let climbed = false;
        {
          p.respawn({ x: b.eastEnd + 1.5, y: b.top + 0.02, z: 691 }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
          sim.step(inp({ yaw: -Math.PI / 2, down: ['forward', 'jump'] as Action[], pressed: ['jump'] as Action[] }), FIXED_DT);
          Object.assign(p.pos, { x: b.pier![1] + 0.8, y: pierTop - 1.7, z: 691 });
          for (let k = 0; k < 150 && !climbed; k++) {
            const hang = p.motor.mode === 'ledgeHang';
            sim.step(inp({ yaw: -Math.PI / 2, down: ['forward', ...(k < 20 || hang ? (['jump'] as Action[]) : [])], pressed: hang && k % 10 === 0 ? (['jump'] as Action[]) : [] }), FIXED_DT);
            climbed = p.motor.grounded && Math.abs(p.pos.y - pierTop) < 0.1 && p.pos.x < b.pier![1] + 0.36;
          }
          if (!climbed) say(`he does not get up the pier's eastern edge: ${p.motor.mode} at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)})`);
        }
        // THE RETURN
        const returned: { x: number; reason: string }[] = [];
        sim.events.on('playerReturned', (e) => returned.push({ x: e.pos.x, reason: e.reason }));
        const fallFrom = (name2: string, stand: number, over: number | null, off: number, back: (x: number) => boolean) => {
          p.respawn({ x: stand, y: b.top + 0.02, z: 691 }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
          const hp = p.hp();
          if (over !== null) {
            // (set down on the pier from the air: whether he can jump to it is not this test's question)
            Object.assign(p.pos, { x: over, y: pierTop + 0.6, z: 691 });
            for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT);
            if (!p.motor.grounded || Math.abs(p.pos.x - over) > 0.6) say(`${name2}: he does not stand on the pier (x ${p.pos.x.toFixed(1)}, y ${p.pos.y.toFixed(1)})`);
          }
          returned.length = 0;
          for (let k = 0; k < 600 && !returned.length; k++) sim.step(inp({ yaw: (off * Math.PI) / 2, down: ['forward'] as Action[] }), FIXED_DT);
          if (!returned.length) say(`${name2}: no return, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
          else if (!back(returned[0].x)) say(`${name2}: put back at x ${returned[0].x.toFixed(1)}`);
          if (p.hp() !== hp) say(`${name2}: it cost him ${hp - p.hp()}`);
          return `${name2} → x ${returned[0]?.x.toFixed(1)}`;
        };
        const onEast = (x: number) => x >= b.eastEnd;
        const falls = [
          fallFrom('off the east half', b.eastEnd + 3, null, -1, onEast),
          fallFrom('off the pier, west', b.eastEnd + 3, (b.pier![0] + b.pier![1]) / 2, -1, onEast),
          fallFrom('off the pier, east', b.eastEnd + 3, (b.pier![0] + b.pier![1]) / 2, 1, onEast),
          fallFrom('off the west half', b.westEnd - 3, null, 1, (x) => x <= b.westEnd),
        ];
        console.log(`BROKEN BRIDGE seed ${seed}: west half to x ${b.westEnd}, pier x ${b.pier?.join(' … ')}, east half from x ${b.eastEnd}; decks ${west.toFixed(1)} / ${east.toFixed(1)} m, top ${b.top}, ${b.steps.map((q) => q.toFixed(2)).join(' / ')} m over the banks; at the end he runs ${speeds.join(', ')} m/s; up the pier's edge (${B.pier!.over} m over the deck): ${climbed ? 'yes' : 'NO'}; falls: ${falls.join(', ')}`);
      }
      expect(bad).toEqual([]);
    });
});
