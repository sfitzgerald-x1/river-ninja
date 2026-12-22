// THE MECHANICS LEAD's RULING f66d3c38 on the rim loop and the lull kills (the boss reviewer's re-check of 74239e10):
// R1 A STALKING HUNTER CANNOT BE HURT (awake, not in its own strike on him: his blows pass it); R2 A STRIKE THAT OPENED ON
// HIM UNSHELTERED PLAYS OUT (stepping back into the glade does not erase it); R3 A WAKE IS ANSWERED (one strike despite
// the lull and the wave's count); R4 the truce stays broken while that answer is owed. The real player throughout.
import { describe, expect, it } from 'vitest';
import type { SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { HUNT } from './hunt';
import { at, GLADE, huntField, huntWorldReal } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 600_000;
const EDGE = GLADE.pos.z + GLADE.radius;
const inGlade = (p: B) => Math.hypot(p.pos.x - GLADE.pos.x, p.pos.z - GLADE.pos.z) <= GLADE.radius;

/** The reviewer's rim loop: from z 52.49 he steps over the rim to z 53.22, throws / casts at the nearest hunter, steps
 *  back in as soon as it releases, waits 2 s, again; no dodges, 3 minutes. Every APPLIED hit of his on a hunter is
 *  classified by the hunter's state the moment before: asleep, in its wake cue, in its own strike — or a STALKER (R1). */
function rim(kind: 'throw' | 'fire' | 'splash', activation = true) {
  const wall = kind === 'splash';
  const posts = wall ? [[1.4, 0, 64.7], [1.55, 0, 65.5], [-1.5, 0, 65.4]] : [[0, 0, 66], [6, 0, 70], [-6, 0, 74]];
  const f = huntField({ spacing: 0, nest: false, pair: false, lone: posts.map(([x, y, z]) => at(x, y, z)) });
  if (wall) (f.level.solids as B[]).push({ id: 934, box: box3(-0.55, -0.5, 64, 0.55, 3, 64.4), kind: 'wall' });
  const w = huntWorldReal(f.level, at(0, 0, EDGE - 0.51), 0, { activation }) as B;
  const p = w.player as B;
  p.health.hp = p.health.max = 6;
  if (kind !== 'throw') p.combat.grantAbility('fire');
  const states: Record<string, number> = {};
  const H = w.hunters as B[];
  for (const h of H) {
    const keep = h.receiveHit.bind(h);
    h.receiveHit = (q: B, c: B) => {
      const st = h.huntRole() === 'asleep' ? 'asleep' : c.time < h.huntWakeT + HUNT.coverTell - 1e-9 ? 'wake cue' : h.huntInStrikeAt(c.time) ? 'in its strike' : 'STALKER';
      const r = keep(q, c);
      if (r.applied && q.attackerId === p.id) states[st] = (states[st] ?? 0) + 1;
      return r;
    };
  }
  let kills = 0, cutsOnHim = 0, cutsInside = 0, h32 = 0;
  w.sim.events.on('hit', (e: B) => {
    if (e.attackerId === p.id && e.killed) kills++;
    if (e.targetId === p.id && e.damage > 0) {
      cutsOnHim++;
      if (inGlade(p)) cutsInside++;
    }
  });
  let phase = 'out', since = 0, rel = 0, releases = 0;
  w.sim.events.on('throw', (e: B) => e.ownerId === p.id && releases++);
  const aim = (act: B[], down: B[], tx: number, tz: number) => {
    const i = scriptedInput(down, act, [], 0);
    i.cameraPos = at(p.pos.x, p.pos.y + 1.02, p.pos.z);
    const d = at(tx - p.pos.x, 1.02 - (p.pos.y + 1.02), tz - p.pos.z), l = Math.hypot(d.x, d.y, d.z) || 1;
    i.aimDir = at(d.x / l, d.y / l, d.z / l);
    return i;
  };
  for (let k = 0; k < 10800 && p.alive(); k++) {
    const near = H.filter((h) => h.alive()).sort((a, b) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z))[0];
    const nx = wall ? 0 : near?.pos.x ?? 0, nz = wall ? 65 : near?.pos.z ?? 80;
    if (phase === 'out') {
      if (p.pos.z >= EDGE + 0.22) {
        phase = 'fire';
        since = k;
        rel = releases;
        w.step(aim([kind === 'throw' ? 'throw' : 'ability2'], [], nx, nz));
      } else w.step(aim([], ['forward'], nx, nz));
    } else if (phase === 'fire') {
      if (k - since >= 36 || releases > rel) phase = 'in';
      w.step(aim([], [], nx, nz));
    } else if (phase === 'in') {
      if (p.pos.z <= EDGE - 0.51) {
        phase = 'wait';
        since = k;
      }
      w.step(aim([], ['back'], nx, nz));
    } else {
      if (k - since >= 120) phase = 'out';
      w.step(aim([], p.pos.z > EDGE - 0.35 ? ['back'] : [], nx, nz));
    }
    const s = H.map((h) => `${h.pos.x},${h.pos.z},${h.hp()}`).join(';') + `|${p.pos.x},${p.pos.z},${p.hp()}`;
    for (let j = 0; j < s.length; j++) h32 = (Math.imul(h32, 31) + s.charCodeAt(j)) | 0;
  }
  return { states, kills, pips: 6 - Math.max(0, p.hp()), died: !p.alive(), cutsOnHim, cutsInside, releases, hash: h32 >>> 0 };
}

describe('THE RULING f66d3c38: no free kill at the rim or in a lull', () => {
  for (const kind of ['throw', 'fire', 'splash'] as const)
    it(`the rim loop (${kind}) for 3 minutes: every hunter he hits awake is in its own strike; cuts land on him inside the glade; the loop is not free`, () => {
      const r = rim(kind);
      console.log(`[answer rim ${kind}] releases ${r.releases} · his applied hits by the hunter's state ${JSON.stringify(r.states)} · kills ${r.kills} · cuts on him ${r.cutsOnHim} (inside the glade ${r.cutsInside}) · pips lost ${r.pips}${r.died ? ' DIED' : ''}`);
      expect(r.states.STALKER ?? 0).toBe(0); // (R1: every kill is of a hunter that had opened its strike on him)
      if (kind === 'throw') expect(r.cutsOnHim).toBeGreaterThan(0);
    }, BACKSTOP);

  it('R2: a strike that opened on him at the rim lands inside the glade (no hit of his; the truce never broken)', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 64)] });
    const w = huntWorldReal(f.level, at(0, 0, 58), Math.PI, { activation: true }) as B;
    const p = w.player as B;
    p.health.hp = p.health.max = 120;
    const ev: { t: number; e: string; inside?: boolean }[] = [];
    w.sim.events.on('enemyTelegraph', () => ev.push({ t: w.sim.time, e: 'tell', inside: inGlade(p) }));
    w.sim.events.on('hit', (e: B) => e.targetId === p.id && e.damage > 0 && ev.push({ t: w.sim.time, e: 'cut', inside: inGlade(p) }));
    w.sim.events.on('huntTruce' as never, () => ev.push({ t: w.sim.time, e: 'truce' }));
    // he walks at it (a notice wake: no hit), walks back to just outside the rim and stands; the moment a tell opens on
    // him he steps 0.7 m back over the rim (still within the cut's reach) and stands inside
    let mode: 'wake' | 'rim' | 'wait' | 'in' = 'wake', amb = 0, waitFrom = 0;
    w.sim.events.on('ambush', () => amb++);
    for (let k = 0; k < 60 * 30; k++) {
      if (mode === 'wake' && amb) mode = 'rim';
      if (mode === 'rim' && p.pos.z <= EDGE + 0.3) {
        mode = 'wait';
        waitFrom = ev.length;
      }
      if (mode === 'wait' && ev.slice(waitFrom).some((x) => x.e === 'tell')) mode = 'in';
      // (waiting at the rim he keeps just outside it: a cut's knockback that carries him over is walked back)
      const keys = mode === 'wake' ? ['back'] : mode === 'rim' ? ['forward', 'sneak'] : mode === 'wait' ? (p.pos.z < EDGE + 0.2 ? ['back', 'sneak'] : []) : mode === 'in' && p.pos.z > EDGE - 0.4 ? ['forward', 'sneak'] : [];
      w.step(scriptedInput(keys as B, [], [], Math.PI));
    }
    const tell = ev.slice(waitFrom).find((x) => x.e === 'tell'), cut = tell ? ev.find((x) => x.e === 'cut' && x.t > tell.t) : undefined;
    console.log(`[answer R2] first tell at ${tell?.t.toFixed(2)} (he inside: ${tell?.inside}) · first cut on him ${cut ? `${cut.t.toFixed(2)} (he inside the glade: ${cut.inside})` : 'none'} · truce events ${ev.filter((x) => x.e === 'truce').length}`);
    expect(tell?.inside).toBe(false);
    expect(cut?.inside).toBe(true);
    expect(ev.filter((x) => x.e === 'truce').length).toBe(0);
  }, BACKSTOP);

  it('R3 (i) a sleeper of another group hit in a LULL: an answer telegraphs at once, not when the lull ends; R1 (ii) a drawn shadow: the blow passes', () => {
    const go = (target: 'sleeper' | 'shadow') => {
      const f = huntField({});
      const w = huntWorldReal(f.level, at(0, 0, -20), 0, { activation: true }) as B;
      const p = w.player as B;
      p.health.hp = p.health.max = 999;
      let act: ((c: SimContext) => void) | null = null;
      const keep = p.update.bind(p);
      p.update = (c: SimContext) => {
        keep(c);
        const a = act;
        act = null;
        a?.(c);
      };
      const tells: [number, number][] = [];
      w.sim.events.on('enemyTelegraph', (e: B) => tells.push([w.sim.time, e.enemyId]));
      const H = w.hunters as B[];
      const byDist = (a: B, b: B) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z);
      const first = H.slice().sort(byDist)[0];
      act = (c) => deliverHit(c, first, makeHit(p, first, { kind: 'swipe' as never, damage: 1, knockback: 0 }));
      const ctl = () => w.ctl() as B;
      for (let k = 0; k < 60 * 60 && !(ctl()?.phase === 'lull' && w.sim.time - ctl().lullFrom > 1 && !ctl().owed); k++) w.step(scriptedInput());
      const t0 = w.sim.time, lull0 = ctl().phase;
      const awakeG = new Set(H.filter((h) => h.huntRole() !== 'asleep').map((h) => h.groupId));
      const victim = target === 'sleeper' ? H.filter((h) => h.huntLiving() && h.huntRole() === 'asleep' && !awakeG.has(h.groupId)).sort(byDist)[0] : H.find((h) => h.huntLiving() && h.huntRole() === 'shadow' && h.huntStalkingAt(w.sim.time));
      const hp0 = victim.hp();
      let res: B = null;
      act = (c) => (res = deliverHit(c, victim, makeHit(p, victim, { kind: 'swipe' as never, damage: 6, knockback: 0 })));
      const n0 = tells.length;
      for (let j = 0; j < 60 * 25; j++) w.step(scriptedInput());
      const next = tells.slice(n0)[0];
      return { t0, lull0, applied: !!res?.applied, hp0, hp: victim.hp(), next: next ? next[0] - t0 : null, by: next?.[1], victim: victim.id };
    };
    const s = go('sleeper'), d = go('shadow');
    console.log(`[answer lull] (i) sleeper #${s.victim} hit in a ${s.lull0}: applied ${s.applied}, hp ${s.hp0}→${s.hp} · next telegraph at him +${s.next?.toFixed(2)} s by #${s.by} · (ii) drawn shadow #${d.victim}: applied ${d.applied}, hp ${d.hp0}→${d.hp} · next telegraph +${d.next?.toFixed(2)} s`);
    expect(s.lull0).toBe('lull');
    expect(s.applied).toBe(true);
    expect(s.next).not.toBeNull();
    expect(s.next!).toBeLessThan(4); // (an arrival's own time: the 0.8 s no-strike floor, its search and its 0.5 s tell)
    expect(d.applied).toBe(false);
    expect(d.hp).toBe(d.hp0);
  }, BACKSTOP);

  it('unchanged: a hunter in its wake cue and a sleeper take his blows; a silent assassination owes nothing (the truce broken 4 s, then restored)', () => {
    {
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(30, 0, 40), at(-60, 0, -60)] }); // (a second, far: the hunt has a member left)
      const w = huntWorldReal(f.level, at(0, 0, 30), 0, { activation: true }) as B;
      const p = w.player as B, h = w.hunters[0] as B;
      let n = 0, res: B = null, owed: B = 'unset';
      const keep = p.update.bind(p);
      p.update = (c: SimContext) => {
        keep(c);
        if (n === 5) res = deliverHit(c, h, makeHit(p, h, { kind: 'assassination' as never, damage: 999, knockback: 0 }));
      };
      const truce: { t: number; s: string }[] = [];
      w.sim.events.on('huntTruce' as never, (e: B) => truce.push({ t: w.sim.time, s: e.state }));
      for (; n < 60 * 8; n++) {
        w.step(scriptedInput());
        if (n === 8) owed = (w.ctl() as B)?.owed ?? null;
      }
      console.log(`[answer silent] applied ${res?.applied}, killed ${!h.huntLiving()} · owed ${owed ? `#${owed.by.id}` : 'none'} · truce ${truce.map((x) => `${x.s}@${x.t.toFixed(3)}`).join(', ')}`);
      expect(res.applied).toBe(true);
      expect(owed).toBeNull();
      expect(truce.map((x) => x.s)).toEqual(['broken', 'restored']);
      expect(truce[1].t - truce[0].t).toBeLessThan(4 + 2 / 60);
    }
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 40), at(30, 0, 40)] });
    const w = huntWorldReal(f.level, at(0, 0, 30), 0, { activation: true }) as B;
    const p = w.player as B;
    p.health.hp = p.health.max = 999;
    const H = w.hunters as B[];
    const results: B[] = [];
    let n = 0;
    const keep = p.update.bind(p);
    p.update = (c: SimContext) => {
      keep(c);
      if (n === 5) results.push(deliverHit(c, H[0], makeHit(p, H[0], { kind: 'swipe' as never, damage: 1, knockback: 0 }))); // (a sleeper)
      if (n === 15) results.push(deliverHit(c, H[0], makeHit(p, H[0], { kind: 'swipe' as never, damage: 1, knockback: 0 }))); // (its wake cue)
      if (n === 20) results.push(deliverHit(c, H[1], makeHit(p, H[1], { kind: 'assassination' as never, damage: 999, knockback: 0 }))); // (silent)
    };
    const truce: { t: number; s: string }[] = [];
    w.sim.events.on('huntTruce' as never, (e: B) => truce.push({ t: w.sim.time, s: e.state }));
    let owedAfterSilent: B = 'unset';
    for (; n < 60 * 12; n++) {
      w.step(scriptedInput());
      if (n === 22) owedAfterSilent = (w.ctl() as B)?.owed;
    }
    console.log(`[answer unchanged] sleeper hit applied ${results[0]?.applied} · wake-cue hit applied ${results[1]?.applied} · silent kill applied ${results[2]?.applied}, killed ${!H[1].huntLiving()} · owed right after it: ${owedAfterSilent ? `#${owedAfterSilent.by.id}` : 'none from it'}`);
    expect(results[0].applied).toBe(true);
    expect(results[1].applied).toBe(true);
    expect(results[2].applied).toBe(true);
  }, BACKSTOP);

  it('activation on = off on the rim loop', () => {
    const on = rim('throw', true), off = rim('throw', false);
    console.log(`[answer on/off] #${on.hash.toString(16)} / #${off.hash.toString(16)}`);
    expect(on.hash).toBe(off.hash);
  }, BACKSTOP);
});
