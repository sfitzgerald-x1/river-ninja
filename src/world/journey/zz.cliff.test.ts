import { it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../../mechanics/combat';
import { createPlayer } from '../../mechanics/player';
import { buildJourney } from '../ascent/journey';
it('cliff', () => {
  const L: Level = structuredClone(buildJourney(1)); L.spawns.enemies = []; const f = (v: number) => v.toFixed(2);
  const sim = new Sim(L), p = createPlayer({ spawn: { x: 55, y: 78, z: 921 }, yaw: 0, combat: createCombatKit().combat }); sim.add(p); const P = p as unknown as Record<string, any>;
  const act = () => { const c = P.combat ?? P.kit ?? {}; const a = c.action ?? c.combat?.action; return a ? `${a.kind}${a.move ? ' ' + a.move : ''} t ${Number(a.t ?? 0).toFixed(2)}` : 'none'; };
  // the audit's case 1 (its keys), the flight moved by `to` at tick 40: before the second charge, well clear of the rocks
  const fly = (to: { x: number; y: number; z: number } | null, second: 'spin' | 'none' | 'short', trace = false) => {
    const yaw = 1.137; p.respawn({ x: 57.3 - Math.sin(yaw) * 0.25, y: 86.52, z: 915.3 - Math.cos(yaw) * 0.25 }, sim.context(emptyInput(), FIXED_DT)); for (let k = 0; k < 30; k++) sim.step(emptyInput(), FIXED_DT);
    const n0 = P.unstuckReturns as number; let spell = 0, longest = 0, since = -1, first = ''; const tr: { x: number; y: number; z: number }[] = [];
    for (let k = -44; k < 420; k++) {
      if (to && k === 40) { p.pos.x += to.x; p.pos.y += to.y; p.pos.z += to.z; }
      const two = second === 'none' ? [999, 999] : second === 'short' ? [54, 58] : [54, 83], a = (k >= -44 && k < 11) || (k >= two[0] && k < two[1]), i = emptyInput(), fwd = k >= -4;
      i.cameraYaw = yaw; i.move = { x: 0, y: fwd ? 1 : 0 }; i.down = { ...i.down, forward: fwd, sprint: fwd, jump: k >= 0 && k < 70, attack: a }; i.held = { ...i.held, sprint: fwd ? 1 : 0, attack: a ? (k < 11 ? k + 44 : k - two[0]) * FIXED_DT : 0 };
      i.pressed = { ...i.pressed, jump: k === 0, attack: k === -44 || k === two[0] }; i.released = { ...i.released, attack: k === 11 || k === two[1] };
      sim.step(i, FIXED_DT); tr.push({ ...p.pos }); const w = tr[tr.length - 31]; const still = !!w && !p.body.grounded && k > 45 && Math.hypot(p.pos.x - w.x, p.pos.y - w.y, p.pos.z - w.z) < 0.025; spell = still ? spell + 1 : 0; if (spell > longest) longest = spell; if (still && since < 0) (since = k), (first = `(${f(p.pos.x)}, ${f(p.pos.y)}, ${f(p.pos.z)})`);
      if (trace && k >= 48 && k <= 260 && (k < 96 ? k % 4 === 0 : k % 20 === 0)) { const v = p.body.vel, g = [-0.35, 0, 0.35].map((d) => sim.physics.terrainHeight(p.pos.x + d, p.pos.z).toFixed(1)); console.log(`CLIFF t${k} (${f(p.pos.x)}, ${f(p.pos.y)}, ${f(p.pos.z)}) v (${f(v.x)}, ${f(v.y)}, ${f(v.z)}) ${p.body.mode} ${p.body.grounded ? 'ground' : 'off'} action ${act()} ground W/mid/E ${g.join('/')}`); }
    }
    return `${longest ? `STILL ${(longest / 60 + 0.5).toFixed(1)} s from ${(since / 60 - 0.5).toFixed(1)} s at ${first}` : 'not still'}, net ${P.unstuckReturns - n0}, ends (${f(p.pos.x)}, ${f(p.pos.y)}, ${f(p.pos.z)}) ${p.body.grounded ? 'ground' : p.body.mode}`;
  };
  console.log(`CLIFF keys of the player ${Object.keys(P).slice(0, 60).join(',')}`);
  console.log(`CLIFF as the audit's case 1: ${fly(null, 'spin', true)}`);
  console.log(`CLIFF no second swing: ${fly(null, 'none')}`); console.log(`CLIFF a short second swing: ${fly(null, 'short')}`);
  for (const dz of [2, 4, 6, 8, 10, 14, 18, 22, 26, 30, 34]) for (const dy of [0, 3]) console.log(`CLIFF moved ${dz} m north along the same cliff, ${dy} m up: ${fly({ x: 0, y: dy, z: dz }, 'spin')}`);
  // other cliffs, all over the level: a steep face to the east (rising 6 m and more within 2 m), open floor before it, as here
  let n = 0, held = 0; const ex: string[] = []; const t = L.terrain, at = tr0(); 
  function tr0() { return { x: 58.6, y: 88 }; }
  const H = (x: number, z: number) => sim.physics.terrainHeight(x, z);
  for (let z = t.originZ + 20; z < 740 && n < 160; z += 7) for (let x = t.originX + 12; x < t.originX + t.cols * t.cellSize - 12 && n < 160; x += 2) {
    const g = H(x, z); if (!(H(x + 1, z) - g > 7 && Math.abs(H(x - 1.2, z) - g) < 1 && Math.abs(H(x - 3, z) - g) < 1.5 && H(x + 1, z + 2) - g > 6 && H(x + 1, z - 2) - g > 6 && !sim.physics.waterAt(x - 1, z))) continue;
    n++; const r = fly({ x: x + 0 - 60, y: g - 78, z: z - 917 }, 'spin'); if (r.startsWith('STILL')) { held++; if (ex.length < 8) ex.push(`cliff foot (${x.toFixed(0)}, ${g.toFixed(0)}, ${z.toFixed(0)}): ${r}`); }
  }
  void at; console.log(`CLIFF other cliffs south of the palace: held at ${held} of ${n}`); for (const e of ex) console.log(`CLIFF    ${e}`);
}, 900_000);
