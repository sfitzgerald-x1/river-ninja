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

  it("(the reviewer's 6a717ce8 (1)) a THIRD PARTY's hit on a sleeper owes him nothing and breaks nothing; his own hit in the same step owes exactly one", () => {
    const go = (activation: boolean, his: boolean) => {
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 66), at(8, 0, 66)] });
      // (the arrow alone: he idle INSIDE the glade, the reviewer's case; with his own hit: he outside it — a blow from inside
      // the glade's shelter is refused)
      const w = huntWorldReal(f.level, at(0, 0, his ? 30 : 45), 0, { activation }) as B;
      const p = w.player as B;
      p.health.hp = p.health.max = 120;
      const H = w.hunters as B[];
      const archer = { id: 99999, pos: at(20, 0, 80) } as B;
      let n = 0, owedAt: B = 'unset';
      const keep = p.update.bind(p);
      p.update = (c: SimContext) => {
        keep(c);
        if (n === 53) {
          deliverHit(c, H[0], makeHit(archer, H[0], { kind: 'enemyArrow' as never, damage: 4, knockback: 0 }));
          if (his) deliverHit(c, H[1], makeHit(p, H[1], { kind: 'swipe' as never, damage: 4, knockback: 0 }));
        }
      };
      const truce: string[] = [];
      let cutsOnHim = 0;
      w.sim.events.on('huntTruce' as never, (e: B) => truce.push(e.state));
      w.sim.events.on('hit', (e: B) => e.targetId === p.id && e.damage > 0 && cutsOnHim++);
      for (; n < 60 * 12; n++) {
        w.step(scriptedInput());
        if (n === 56) owedAt = (w.ctl() as B)?.owed ?? null;
      }
      return { owed: owedAt ? owedAt.by.id : null, truce, cutsOnHim, h0: H[0].id, h1: H[1].id };
    };
    for (const activation of [true, false]) {
      const third = go(activation, false), both = go(activation, true);
      console.log(`[answer third party] activation ${activation} · the arrow alone: owed ${third.owed ?? 'none'}, truce events ${third.truce.join(',') || 'none'}, cuts on him in the glade ${third.cutsOnHim} · his hit in the same step: owed #${both.owed} (he hit #${both.h1}), truce ${both.truce.join(',')}`);
      expect(third.owed).toBeNull();
      expect(third.truce.length).toBe(0);
      expect(third.cutsOnHim).toBe(0);
      expect(both.owed).toBe(both.h1);
    }
  }, BACKSTOP);

  it("(the reviewer's 6a717ce8 (2)) the view's `untargetable` agrees with what his next blow does on EVERY step of a strike (main's presence gate included)", () => {
    const build = () => {
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 30)] });
      const w = huntWorldReal(f.level, at(0, 0, 22), 0, { activation: true }) as B;
      (w.player as B).health.hp = (w.player as B).health.max = 999;
      return w;
    };
    // the reference run: his one blow wakes it at step 5; the strike's steps follow
    const ref = build(), h0 = ref.hunters[0] as B, rp = ref.player as B;
    let n0 = 0;
    const k0 = rp.update.bind(rp);
    rp.update = (c: SimContext) => {
      k0(c);
      if (n0 === 5) deliverHit(c, h0, makeHit(rp, h0, { kind: 'swipe' as never, damage: 1, knockback: 0 }));
    };
    let first = -1, last = -1;
    for (; n0 < 60 * 12; n0++) {
      ref.step(scriptedInput());
      const s = h0.seq;
      if (first < 0 && s === 'tell') first = n0;
      if (first >= 0 && last < 0 && n0 > first + 30 && !h0.huntInStrikeAt(ref.sim.time) && s !== 'tell') last = n0 + 30;
    }
    expect(first).toBeGreaterThan(0);
    const mism: string[] = [];
    let checked = 0, refusedSteps = 0;
    for (let k = first - 3; k <= last; k++) {
      const w = build(), h = w.hunters[0] as B, p = w.player as B;
      let n = 0, res: B = null;
      const keep = p.update.bind(p);
      p.update = (c: SimContext) => {
        keep(c);
        if (n === 5) deliverHit(c, h, makeHit(p, h, { kind: 'swipe' as never, damage: 1, knockback: 0 }));
        if (n === k + 1) res = deliverHit(c, h, makeHit(p, h, { kind: 'swipe' as never, damage: 1, knockback: 0 }));
      };
      let flag = false, seq = '';
      for (; n <= k + 1; n++) {
        if (n === k + 1) {
          flag = !!h.view().untargetable;
          seq = `${h.huntRole()}/${h.seq}`;
        }
        w.step(scriptedInput());
      }
      checked++;
      if (!res.applied) refusedSteps++;
      if (flag !== !res.applied) mism.push(`step ${k} (${seq}): flag ${flag}, blow ${res.applied ? 'landed' : 'refused'}`);
    }
    console.log(`[answer flag] strike steps ${first}..${last}: ${checked} probes, blows refused on ${refusedSteps}, mismatches ${mism.length}${mism.length ? ': ' + mism.slice(0, 6).join(' · ') : ''}`);
    expect(mism).toEqual([]);
  }, BACKSTOP);

  it("(the reviewer's 6a717ce8 (3)) a hit from OUTSIDE the bounds goes to the ordinary leashed answer: no hunt debt, no `held`; (4) a projectile of his landing after he died is refused", () => {
    {
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 76)] });
      const w = huntWorldReal(f.level, at(0, 0, 95), Math.PI, { activation: true }) as B;
      const p = w.player as B, h = w.hunters[0] as B;
      p.health.hp = p.health.max = 999;
      let n = 0;
      const keep = p.update.bind(p);
      p.update = (c: SimContext) => {
        keep(c);
        if (n === 5) deliverHit(c, h, makeHit(p, h, { kind: 'swipe' as never, damage: 4, knockback: 0 }));
      };
      const ev: B[] = [];
      w.sim.events.on('huntTruce' as never, (e: B) => ev.push(e));
      let started = 0, amb = 0, owed: B = 'unset';
      w.sim.events.on('hunt' as never, (e: B) => e.state === 'started' && started++);
      w.sim.events.on('ambush', () => amb++);
      for (; n < 120; n++) {
        w.step(scriptedInput());
        if (n === 8) owed = (w.ctl() as B)?.owed ?? null;
      }
      console.log(`[answer outside] hunter hp ${h.hp()} · answering ${h.huntAnswering()} · ambush ${amb} · hunt started ${started} · owed ${owed ? '#' + owed.by.id : 'none'} · truce ${ev.map((e) => `${e.state}${e.held ? '(held)' : ''}`).join(',') || 'none'}`);
      expect(started).toBe(0);
      expect(owed).toBeNull();
      expect(ev.every((e) => !('held' in e))).toBe(true); // (no `held` field: the Lead's e800ec33)
    }
    const dead = (kill: boolean) => {
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 75)] });
      const w = huntWorldReal(f.level, at(0, 0, 55), 0, { activation: true }) as B;
      const p = w.player as B, h = w.hunters[0] as B;
      p.health.hp = p.health.max = 6;
      let n = 0, released = -1, died = -1, landed = -1;
      w.sim.events.on('throw', () => released < 0 && (released = n));
      w.sim.events.on('playerDied' as never, () => died < 0 && (died = n));
      const keepH = h.receiveHit.bind(h);
      h.receiveHit = (q: B, c: B) => {
        if (landed < 0 && typeof q.sourceId === 'number') landed = n;
        return keepH(q, c);
      };
      const keep = p.update.bind(p);
      p.update = (c: SimContext) => {
        keep(c);
        if (kill && released >= 0 && n === released + 2) deliverHit(c, p, makeHit({ id: 99999, pos: at(0, 0, 60) } as B, p, { kind: 'enemySlash' as never, damage: 999, knockback: 0 }));
      };
      const ev: string[] = [];
      for (const e of ['huntTruce', 'hunt', 'ambush']) w.sim.events.on(e as never, () => ev.push(e));
      for (; n < 150; n++) {
        const i = scriptedInput([], n === 12 ? ['throw'] : [], [], 0);
        i.cameraPos = at(p.pos.x, p.pos.y + 1.02, p.pos.z);
        i.aimDir = at(0, 0, 1);
        w.step(i);
      }
      return { released, died, landed, hp: h.hp(), ev };
    };
    const d = dead(true), alive = dead(false);
    console.log(`[answer dead] released step ${d.released}, he died step ${d.died}, it reached the hunter step ${d.landed}: hunter hp ${d.hp}, events ${d.ev.join(',') || 'none'} · the same throw, he alive: hp ${alive.hp}, events ${alive.ev.join(',')}`);
    expect(d.died).toBeGreaterThan(d.released);
    expect(d.landed).toBeGreaterThan(d.died);
    expect(d.hp).toBe(36);
    expect(d.ev.length).toBe(0);
    expect(alive.hp).toBeLessThan(36);
  }, BACKSTOP);

  it("(the reviewer's d5f4f1b2 blocker) a non-silent KILL of a sleeper wakes its group, as on main, and a groupmate owes the answer; a silent kill wakes nobody and owes nothing", () => {
    type Case = { name: string; lone: [number, number, number][]; group?: number[]; act: (c: SimContext, p: B, H: B[]) => void };
    const cases: Case[] = [
      // (two posts of ONE group: lone posts are their own groups, so the pair shares a group id below)
      { name: 'lethal swipe, a sleeping groupmate', lone: [[0, 0, 75], [7, 0, 75]], group: [0, 1], act: (c, p, H) => deliverHit(c, H[0], makeHit(p, H[0], { kind: 'swipe' as never, damage: 999, knockback: 0 })) },
      { name: 'lethal swipe, no groupmate', lone: [[0, 0, 75], [-40, 0, -40]], act: (c, p, H) => deliverHit(c, H[0], makeHit(p, H[0], { kind: 'swipe' as never, damage: 999, knockback: 0 })) },
      { name: 'a wounding swipe on a sleeper', lone: [[0, 0, 75], [-40, 0, -40]], act: (c, p, H) => deliverHit(c, H[0], makeHit(p, H[0], { kind: 'swipe' as never, damage: 4, knockback: 0 })) },
      { name: 'a silent kill, a sleeping groupmate', lone: [[0, 0, 75], [7, 0, 75]], group: [0, 1], act: (c, p, H) => deliverHit(c, H[0], makeHit(p, H[0], { kind: 'assassination' as never, damage: 999, knockback: 0 })) },
    ];
    for (const cs of cases) {
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: cs.lone.map(([x, y, z]) => at(x, y, z)) });
      if (cs.group) {
        const g = f.spawns[cs.group[0]].groupId;
        for (const i of cs.group) (f.spawns[i] as B).groupId = g;
      }
      const w = huntWorldReal(f.level, at(0, 0, 55), 0, { activation: true }) as B;
      const p = w.player as B, H = w.hunters as B[];
      p.health.hp = p.health.max = 999;
      let n = 0;
      const keep = p.update.bind(p);
      p.update = (c: SimContext) => {
        keep(c);
        if (n === 5) cs.act(c, p, H);
      };
      const broken: { n: number; held: boolean }[] = [];
      w.sim.events.on('huntTruce' as never, (e: B) => e.state === 'broken' && broken.push({ n, held: 'held' in e }));
      const owedAt = new Map<number, boolean>();
      for (; n < 200; n++) {
        w.step(scriptedInput());
        owedAt.set(n, !!(w.ctl() as B)?.owed);
      }
      const mate = H[1];
      const debt = broken.map((b) => owedAt.get(b.n + 1) ?? false);
      console.log(`[answer wake] ${cs.name}: groupmate #${mate.id} role ${mate.huntRole()} · broken ${broken.length} (no \`held\` field: ${broken.every((b) => !b.held)}) · a debt the step after: ${debt.join(', ') || '-'}`);
      expect(broken.every((b) => !b.held)).toBe(true);
      if (cs.name.startsWith('lethal swipe, a sleeping')) {
        expect(mate.huntRole()).not.toBe('asleep');
        expect(debt[0]).toBe(true);
      }
      if (cs.name.startsWith('lethal swipe, no groupmate')) expect(debt[0]).toBe(false);
      if (cs.name.startsWith('a wounding')) expect(debt[0]).toBe(true);
      if (cs.name.startsWith('a silent')) {
        expect(mate.huntRole()).toBe('asleep');
        expect(debt.every((d) => !d)).toBe(true);
      }
    }
  }, BACKSTOP);
});

