// @ts-nocheck
// PROOF ONLY, never to be merged, for the Mechanics Lead: the player RESTS at the Fort shrine for a minute, twenty times (and ten at the Sakura shrine), with the Bandit King's planner as on main and with
// the second look at his footing. Half of the times nobody has seen him; the other half he comes from the King's court with the King and his men after him. On the journey, his seal shut.
//   [rest] how near the King and his men come to the resting player, their hits on him, and whether the two minutes are the same step for step
import { expect, it } from 'vitest';
import { distXZ, Rng } from '../../core/math';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { KING_FOOTING } from './king';
import { setupReal } from './kingkit';
const say = (s) => console.log(`[rest] ${s}`), f = (n) => n.toFixed(2);
for (const [NAME, RESTS] of [['Fort shrine', 20], ['Sakura shrine', 10]]) it(`${RESTS} rests of a minute at the ${NAME}: with the new planner nobody of his is there sooner than today and no more blows land`, () => {
  const lv = buildJourney(1), king = lv.spawns.enemies.find((e) => e.boss === 'banditKing'), shrine = lv.checkpoints.find((c) => c.shrine && c.name === NAME);
  const group = lv.spawns.enemies.filter((e) => e.groupId === king.groupId || (e.fortId === king.fortId && e.class === 'archer')), court = lv.forts.find((q) => q.id === king.fortId).courtyard;
  say(`${NAME} at (${f(shrine.pos.x)}, ${f(shrine.pos.y)}, ${f(shrine.pos.z)}), ${f(distXZ(shrine.pos, king.pos))} m from his post`);
  const worse = [], early = [], nearer = [], at = (t) => (t === null ? 'never' : `${f(t)} s`); let hitsA = 0, hitsB = 0;
  for (let n = 1; n <= RESTS; n++) {
    const chased = n > RESTS / 2, rest = (on) => {
      KING_FOOTING.on = on;
      try {
        const rng = new Rng(0x5e57 + n * 977), level = structuredClone(lv); level.spawns.enemies = [];
        const w = setupReal(structuredClone(group), { ...shrine.pos }, level, 0, { henchmen: true, check: false }), k = w.king(), p = w.player, ph = w.sim.physics;
        let hits = 0, byKing = 0, resting = false, blow = null, began = 0; w.sim.events.on('hit', (e) => { if (e.targetId === p.id && resting) { hits++; blow ??= w.sim.time - began; if (e.attackerId === k.id) byKing++; } });
        const place = (x, z, near) => { const y = ph.groundHeight(x, z, near + 1.5).y; return { x, y: y + 0.001, z }; };
        const hold = (q, s, each) => { for (let i = 0; i < Math.round(s * 60); i++) { Object.assign(p.pos, q); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; w.step(scriptedInput([], [], [], 0)); each?.(); } };
        const seat = place(shrine.pos.x + rng.range(-1, 1), shrine.pos.z + rng.range(-1, 1), shrine.pos.y);
        if (chased) { const m = { x: (court.min.x + court.max.x) / 2, z: (court.min.z + court.max.z) / 2 }; hold(place(m.x + rng.range(-5, 5), m.z + rng.range(3, 8), king.pos.y), 3); }
        const from = distXZ(k.pos, seat), engaged = k.bossInfo().engaged; let near = Infinity, men = Infinity, tKing = null, tMan = null, i = 0; const tr = [], each = new Map(); resting = true; began = w.sim.time;
        hold(seat, 60, () => { i++; if (tKing === null && distXZ(k.pos, seat) < 3.5) tKing = i / 60; for (const m of k.henchmenList()) if (m.alive() && !each.has(m.id) && distXZ(m.pos, seat) < 3.5) { each.set(m.id, i / 60); tMan ??= i / 60; } near = Math.min(near, distXZ(k.pos, seat)); for (const m of k.henchmenList()) if (m.alive()) men = Math.min(men, distXZ(m.pos, seat)); tr.push(k.pos.x, k.pos.z, ...k.henchmenList().flatMap((m) => [m.pos.x, m.pos.z])); });
        return { near, men, hits, byKing, tKing, tMan, each, blow, alive: p.alive(), tr, from, engaged, end: k.bossInfo().engaged };
      } finally { KING_FOOTING.on = true; }
    };
    const a = rest(false), b = rest(true), d = a.tr.findIndex((v, i) => v !== b.tr[i]), same = d < 0 && a.tr.length === b.tr.length;
    say(`${NAME} ${n} ${chased ? 'CHASED' : 'unseen'}: engaged ${a.engaged}/${b.engaged}, King ${f(a.from)} m off at first; nearest King ${f(a.near)} -> ${f(b.near)}, his men ${f(a.men)} -> ${f(b.men)}; within 3.5 m: King after ${at(a.tKing)} -> ${at(b.tKing)}, a man after ${at(a.tMan)} -> ${at(b.tMan)}; hits ${a.hits} -> ${b.hits}, of them the King's ${a.byKing} -> ${b.byKing}${a.alive && b.alive ? '' : ' PLAYER DEAD'}; engaged at the end ${a.end}/${b.end}; ${same ? 'identical' : `differs from ${f(d / (a.tr.length / 3600) / 60)} s`}`);
    if (b.near < a.near - 0.01 || b.men < a.men - 0.01) nearer.push(n); { // the lead's reading (cd35d2ea): no more blows and none sooner; nobody of his there more than 1 s sooner
      const sooner = (x, y) => y !== null && y !== undefined && (x === null || x === undefined || y < x - 1), who = [...new Set([...a.each.keys(), ...b.each.keys()])].filter((id) => sooner(a.each.get(id), b.each.get(id)));
      if (b.hits > a.hits || (b.blow !== null && (a.blow === null || b.blow < a.blow - 1e-6))) worse.push(n); if (sooner(a.tKing, b.tKing) || who.length) early.push(n);
      say(`${NAME} ${n} first blow ${at(a.blow)} -> ${at(b.blow)}; each man there: ${[...new Set([...a.each.keys(), ...b.each.keys()])].map((id) => `${id} ${at(a.each.get(id) ?? null)} -> ${at(b.each.get(id) ?? null)}`).join(', ') || 'none'}${who.length ? `; MORE THAN 1 S SOONER: ${who.join(' ')}` : ''}`);
    } hitsA += a.hits; hitsB += b.hits;
  }
  say(`SUM ${NAME}: THERE MORE THAN 1 S SOONER in ${early.join(' ') || 'none'}; (not judged: nearer than today in rests ${nearer.join(' ') || 'none'}); MORE OR SOONER BLOWS in ${worse.join(' ') || 'none'}; hits all together ${hitsA} -> ${hitsB}`);
  expect({ early, worse }).toEqual({ early: [], worse: [] });
}, 0);
