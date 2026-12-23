// A MEASUREMENT, NEVER MERGED: the reds of the palace garden (3015, 3016, 3017) with and without EnemySpawn.answersUnreachable.
// The runs, seeds and places are /workspace/ref_terrace_probe.ts "peek from the terrace"; then the garden's own fight on its floor.
import { afterEach, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { BarredGates } from '../../core/barredGates';
import { emptyInput } from '../../core/input';
import { yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { ANSWER } from './answer';

type A = any;
type Press = 'throw' | 'ability2' | 'attack';
const f = (v: number) => v.toFixed(1), at = (p: A) => `(${f(p.x)}, ${f(p.y)}, ${f(p.z)})`, REDS = 506, WHITES = 507, FIELD = [3015, 3016, 3017];
let built: A = null;
/** The probe's `up`: the garden's squads awake after him; `set`: then he is put on the terrace's edge. */
function up(seed: number, z1: number, fire: boolean, set: boolean, field: boolean) {
  const L = structuredClone((built ??= buildJourney(1))) as A;
  if (field) for (const id of FIELD) {
    const e = L.spawns.enemies.find((s: A) => s.id === id);
    if (!e || e.groupId !== REDS) throw new Error(`no spawn ${id} in group ${REDS}`);
    e.answersUnreachable = true;
  }
  const ph = new PhysicsWorld(L), x0 = 6 + (seed % 5), z0 = 862 + (seed % 7), warn: string[] = [];
  L.spawns.player = { x: x0, y: ph.groundHeight(x0, z0, 70).y, z: z0 };
  L.spawns.playerYaw = -1.5;
  const sim = new Sim(L, { activation: true }) as A, gates = new BarredGates(sim, { opened: [1, 2, 3, 11, 12, 13], warn: (m: string) => warn.push(m) }), p = components.createPlayer(sim, L) as A;
  components.spawnSome(sim, L, L.spawns.enemies.filter((e: A) => [505, REDS, WHITES].includes(e.groupId)));
  gates.restore();
  if (fire) p.combat.ab.grant('fire');
  const foes = sim.actors.filter((a: A) => a !== p) as A[], reds = foes.filter((a) => a.groupId === REDS && FIELD.includes(a.id)), s = { lost: 0, hp: p.hp() };
  const step = (yaw: number, go: boolean, aim?: A, press?: Press) => {
    const i = emptyInput(), q = p.pos;
    if (go) {
      i.down.forward = i.down.sprint = true;
      i.move = { x: 0, y: 1 };
    }
    i.cameraYaw = yaw;
    i.cameraPos = { x: q.x - 4 * Math.sin(yaw), y: q.y + 2.4, z: q.z - 4 * Math.cos(yaw) };
    const d = aim ? { x: aim.x - i.cameraPos.x, y: aim.y + 1.1 - i.cameraPos.y, z: aim.z - i.cameraPos.z } : { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }, l = Math.hypot(d.x, d.y, d.z);
    i.aimDir = { x: d.x / l, y: d.y / l, z: d.z / l };
    if (press) (i.pressed as A)[press] = (i.down as A)[press] = true;
    sim.step(i, FIXED_DT);
    gates.step();
    if (p.hp() < s.hp) s.lost += s.hp - p.hp();
    p.health.hp = p.health.max;
    s.hp = p.hp();
  };
  const to = (x: number, z: number) => yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z }), flat = (a: A) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z);
  const sees = (a: A) => a.alive() && sim.physics.lineOfSight({ x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z }, { x: a.pos.x, y: a.pos.y + 1.1, z: a.pos.z });
  for (let n = 0; n < 300 && foes.filter((a) => a.groupId === REDS && a.awareness() === 'alert').length < 2; n++) step(to(-2, 868), true);
  if (set) p.motor.reset({ x: -28.4, y: ph.groundHeight(-28.4, z1, 74).y + 0.02, z: z1 }, sim.physics, Math.PI / 2, true);
  s.lost = 0;
  return { sim, p, foes, reds, s, step, to, sees, flat };
}
const EDGE = [882, 878, 886, 874, 890];
const PASSES = [
  { name: 'field absent', field: false, throwBack: true, cover: true },
  { name: 'throw alone', field: true, throwBack: true, cover: false },
  { name: 'cover alone', field: true, throwBack: false, cover: true },
  { name: 'both', field: true, throwBack: true, cover: true },
] as const;
afterEach(() => {
  ANSWER.on.throwBack = ANSWER.on.cover = true;
});

for (const pass of PASSES)
  it(`peek from the terrace: ${pass.name}`, { timeout: 3_600_000 }, () => {
    ANSWER.on.throwBack = pass.throwBack;
    ANSWER.on.cover = pass.cover;
    for (const how of ['shuriken', 'ink fire'] as const) {
      const sum = { mute: 0, unhit: 0, dead: 0, lost: 0, back: 0, survived: 0, turned: 0, inLine: 0 };
      for (let k = 1; k <= 10; k++) {
        const z = EDGE[(k - 1) % 5], { sim, p, reds, s, step, to, sees, flat } = up(k, z, how === 'ink fire', true, pass.field), t0 = sim.time as number;
        const rec = new Map<number, { answers: number; threw: number; hitHim: number; took: number; diedAt: number }>(reds.map((a) => [a.id, { answers: 0, threw: 0, hitHim: 0, took: 0, diedAt: -1 }]));
        const hits: { a: A; t: number; back: boolean; line: number; open: boolean }[] = [];
        let mine = 0, outs = 0, turned = 0, threw = false, state = 'hide', since = 0;
        sim.events.on('throw', (e: A) => {
          if (e.ownerId === p.id) {
            mine++;
            threw = true;
            return;
          }
          const r = rec.get(e.ownerId);
          if (!r) return;
          r.threw++;
          r.answers++;
          for (const h of hits) if (h.a.id === e.ownerId && sim.time - h.t <= 3) h.back = true;
        });
        sim.events.on('enemyTelegraph', (e: A) => {
          const r = e.kind === 'slash' ? rec.get(e.enemyId) : undefined;
          if (r) r.answers++;
        });
        sim.events.on('deflect', (e: A) => {
          if (e.guard && e.attackerId === p.id && rec.has(e.targetId)) turned++;
        });
        sim.events.on('hit', (e: A) => {
          const q = rec.get(e.attackerId), r = rec.get(e.targetId);
          if (q && e.targetId === p.id && e.damage > 0) q.hitHim++;
          if (!r || e.attackerId !== p.id) return;
          r.took++;
          if (e.killed) r.diedAt = sim.time - t0;
          else hits.push({ a: reds.find((o) => o.id === e.targetId), t: sim.time, back: false, line: 0, open: true });
        });
        for (let n = 0; n < 60 / FIXED_DT; n++) {
          since += FIXED_DT;
          const t = reds.filter((a) => flat(a) < 30 && sees(a)).sort((a, b) => flat(a) - flat(b))[0];
          if (state === 'hide') {
            step(to(-10, z), false);
            if (since > 0.25) {
              state = 'out';
              since = 0;
              outs++;
              threw = false;
            }
          } else if (state === 'out') {
            if (t && p.pos.x > -28.6) step(to(t.pos.x, t.pos.z), false, t.pos, n % 4 === 0 ? (how === 'shuriken' ? 'throw' : 'ability2') : undefined);
            else step(to(-10, z), p.pos.x < -28.0);
            if (threw || since > 1.6) {
              state = 'back';
              since = 0;
            }
          } else {
            const hid = !reds.some((a) => sees(a));
            step(to(-40, z), !hid && p.pos.x > -33);
            if (hid || p.pos.x <= -33 || since > 1.5) {
              state = 'hide';
              since = 0;
            }
          }
          // (how long after a hit he is still in the player's line, without a break; at most 10 s are followed)
          for (const h of hits) if (h.open) {
            if (!sees(h.a) || sim.time - h.t > 10) h.open = false;
            else h.line = sim.time - h.t;
          }
        }
        const dead = reds.filter((a) => rec.get(a.id)!.diedAt >= 0), mute = dead.some((a) => !rec.get(a.id)!.answers), unhit = dead.some((a) => !rec.get(a.id)!.hitHim);
        const back = hits.filter((h) => h.back).length, longest = Math.max(0, ...hits.map((h) => h.line));
        if (mute) sum.mute++;
        if (unhit) sum.unhit++;
        sum.dead += dead.length;
        sum.lost += s.lost;
        sum.back += back;
        sum.survived += hits.length;
        sum.turned += turned;
        sum.inLine = Math.max(sum.inLine, longest);
        const each = reds.map((a) => {
          const r = rec.get(a.id)!, v = a.answer?.state();
          return `${a.id} took ${r.took}, threw ${r.threw}, hit him ${r.hitHim}, ${r.diedAt >= 0 ? `DEAD at ${f(r.diedAt)} s${r.answers ? '' : ' WITHOUT AN ANSWER'}` : `${a.awareness()} ${at(a.pos)}`}${v ? `, way ${v.way}${v.asking ? ' (asking)' : ''}` : ''}`;
        });
        console.log(`ANSWERS RUN ${pass.name} ${how} ${k}, z ${z}: ${outs} times out, ${mine} thrown, hearts lost ${s.lost}, turned ${turned}, back within 3 s ${back}/${hits.length}, longest in his line ${longest.toFixed(2)} s; ${each.join(' | ')}; he ends at ${at(p.pos)}`);
      }
      console.log(`ANSWERS ${pass.name} ${how}: red dead without having been able to answer in ${sum.mute}/10 runs, dead without having hit him ${sum.unhit}/10, reds dead ${sum.dead}, hearts lost ${sum.lost}, throws back ${sum.back} of ${sum.survived} survived hits within 3 s, hits turned ${sum.turned}, longest time in his line after a hit ${sum.inLine.toFixed(2)}`);
    }
  });

/** The ordinary fight on the garden's floor, 30 s: he runs at the nearest red, cuts when near and throws now and then. */
function floor(seed: number, field: boolean): { prints: string[]; out: boolean[] } {
  const { p, foes, reds, step, to, flat } = up(seed, 0, false, false, field), prints: string[] = [], out: boolean[] = [];
  for (let n = 0; n < 30 / FIXED_DT; n++) {
    const t = foes.filter((a) => a.alive() && a.groupId === REDS).sort((a, b) => flat(a) - flat(b))[0];
    if (!t) step(to(-2, 868), false);
    else step(to(t.pos.x, t.pos.z), flat(t) > 1.8, t.pos, flat(t) < 2.6 ? (n % 18 === 0 ? 'attack' : undefined) : n % 80 === 0 ? 'throw' : undefined);
    prints.push([p, ...foes].map((a) => `${a.pos.x},${a.pos.y},${a.pos.z},${a.hp()}`).join(';'));
    // (out of reach, as a red with the field judges it)
    out.push(reds.some((a) => a.alive() && (a.answer?.state().way === 'no' || a.unreachable)));
  }
  return { prints, out };
}
it('the ordinary fight on the floor', { timeout: 3_600_000 }, () => {
  let same = 0;
  for (let k = 1; k <= 20; k++) {
    const a = floor(k, false), b = floor(k, true), i = a.prints.findIndex((v, n) => v !== b.prints[n]);
    if (i < 0) same++;
    else console.log(`ANSWERS floor run ${k}: differs from step ${i} (${f(i * FIXED_DT)} s); the player out of reach then: ${b.out[i] ? 'yes' : 'no'}, in the second before: ${b.out.slice(Math.max(0, i - 60), i).some(Boolean) ? 'yes' : 'no'}`);
  }
  console.log(`ANSWERS floor: identical ${same}/20`);
});
