// THE LIVE DRIVER (the Mechanics Lead's 466ea4ce, after the reviewer's own observer found what huntfuzz could not see): the
// REAL player on the fixture field with randomised REAL inputs — walking, sprinting, stepping in and out of the glade,
// swiping, throwing, Ink Fire, dodging, waiting, and a hazard return (`playerRespawn` without a death) while the truce is
// broken — observed every tick as the reviewer observes:
//   (a) no tell OPENS on him while `sheltered`;
//   (b) no hit of his is applied to a member while an unbroken truce shelters him (his blow) or from a thing released in
//       sanctuary; none refused that should land (a targetable member, his blow unsheltered or his projectile released
//       outside);
//   (c) the event stream is well-formed: every 'broken' interval closes exactly once — 'restored', the hunt's 'ended',
//       or `playerDied` — and none is left open while the controller stops;
//   (d) 'restored' on exactly the tick the truce is first clear again;
//   (e) at most one debt, never dropped while a member can answer.
// And `strikeAim` (CharacterView, view only): on every hunt cut, published from the mark's first step (≥ 48 ticks before
// the cut, both the portal arrival and the strike opened on foot), exact on the cut's step (the cutter's feet and yaw),
// every hit inside its padded wedge; publishing it changes no gameplay state (identical traces with it on and off).
// Default: 20 seeds × 3,000 ticks; HUNTLIVE=full: 100 seeds × 6,000.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, Rng, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { boxInWedge, facingWedge } from '../shared/hitbox';
import { PHANTOM } from '../shared/tuning';
import { HUNT_AIM } from './hunt';
import { at, GLADE, huntField, huntWorldReal, traceOf } from './huntkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const ENV = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const FULL = ENV.HUNTLIVE === 'full';
const SEEDS = FULL ? 100 : 20;
const TICKS = FULL ? 6000 : 3000;
const CHEST = BODY_SIZE.ninja.height * 0.6;

interface LiveOut {
  violations: string[];
  counts: Record<string, number>;
  aim: { cuts: number; minLead: number; kinds: Record<string, number>; hitsChecked: number };
  trace: string[];
}

function live(seed: number, activation: boolean, ticks = TICKS, hp = seed % 4 === 0 ? 6 : 400): LiveOut {
  const rng = new Rng(seed * 7919 + 13);
  // THREE FIELDS, by seed: the full scatter; the reviewer's RIM (three lone hunters just north of the rim); the SPLASH
  // (two 18 HP sleepers behind a wall north of the rim: an Ink Fire into the wall can kill the hunt's last members)
  const kind = seed % 3 === 0 ? 'rim' : seed % 3 === 1 ? 'splash' : 'field';
  const RIM_POSTS: [number, number, number, number][] = [[0, 0, 65, 0], [-4, 0, 70, 1], [4, 0, 76, 1], [-8, 0, 78, 2], [8, 0, 69, 3], [0, 0, 82, 3]]; // (the reviewer's rim field: four groups)
  const f = kind === 'field' ? huntField({ spacing: 18.5 }) : kind === 'rim' ? huntField({ spacing: 0, nest: false, pair: false, lone: RIM_POSTS.map(([x, y, z]) => at(x, y, z)) }) : huntField({ spacing: 0, nest: false, pair: false, lone: [at(-1.45, 0, 72.7), at(1.45, 0, 72.7)] });
  if (kind === 'rim') f.spawns.forEach((sp, i) => ((sp as B).groupId = 401 + RIM_POSTS[i][3]));
  if (kind === 'splash') {
    (f.spawns[1] as B).groupId = (f.spawns[0] as B).groupId; // (one group: the splash can kill the hunt's last members)
    f.level.solids.push({ id: 9001, box: box3(-0.5, -0.5, 72, 0.5, 3, 72.25), kind: 'wall' } as never); // (the reviewer's wall, between the two sleepers)
  }
  // A REAL KILL VOLUME beside the rim (x 12…15, z 50…53): walking into it is a hazard return (`playerReturned`), no death
  const KILL = { x: 13.5, z: 51.5 };
  f.level.zones.push({ id: 9002, kind: 'killVolume', box: box3(12, -3, 50, 15, 0.4, 53) } as never);
  const w = huntWorldReal(f.level, at(0, 0, kind === 'rim' ? 53.6 : GLADE.pos.z + GLADE.radius - 1.5), 0, { activation }) as B;
  const p = w.player as B;
  p.health.hp = p.health.max = hp;
  p.combat?.grantAbility?.('fire');
  const H = w.hunters as B[];
  if (kind === 'splash') for (const h of H) h.health.hp = 18;
  const ids = new Set(H.map((h) => h.id));
  const out: LiveOut = { violations: [], counts: {}, aim: { cuts: 0, minLead: Infinity, kinds: {}, hitsChecked: 0 }, trace: [] };
  const v = (s: string) => out.violations.length < 20 && out.violations.push(`seed ${seed}${activation ? '' : ' (activation off)'}: ${s}`);
  const count = (k: string) => (out.counts[k] = (out.counts[k] ?? 0) + 1);
  let tick = 0;
  const ctl = () => w.ctl() as B;
  // ---- the events of this tick
  let restoredNow = 0, closedNow = false, open = false, respawnNow = false;
  w.sim.events.on('huntTruce' as never, (e: B) => {
    if (e.state === 'broken') {
      open = true;
      count('broken');
    } else {
      if (!open) v(`tick ${tick}: 'restored' with no broken interval open`);
      open = false;
      restoredNow++;
      count('restored');
    }
  });
  w.sim.events.on('hunt', (e: B) => {
    if (e.state === 'ended') {
      if (open) count('closed by ended');
      open = false;
      closedNow = true;
    }
  });
  w.sim.events.on('playerDied', () => {
    if (open) count('closed by death');
    open = false;
    closedNow = true;
  });
  w.sim.events.on('playerRespawn' as never, () => (respawnNow = true));
  let returnedNow = false;
  w.sim.events.on('playerReturned', (e: B) => {
    if (e.reason === 'hazard') {
      returnedNow = true;
      count('hazard returns (real)');
    }
  });
  // (a) a tell opens on him while sheltered — judged where the gate judges it, at the opening
  const firstAim = new Map<number, number>(), kindOf = new Map<number, string>();
  w.sim.events.on('teleport', (e: B) => {
    if (e.phase === 'appear' && ids.has(e.actorId)) kindOf.set(e.actorId, 'portal');
  });
  w.sim.events.on('enemyTelegraph', (e: B) => {
    if (!ids.has(e.enemyId)) return;
    count('tells');
    if (!kindOf.has(e.enemyId) || kindOf.get(e.enemyId) === 'done') kindOf.set(e.enemyId, 'on foot');
    const c = ctl();
    if (c && p.alive() && c.sheltered(p, w.sim.time)) v(`tick ${tick}: a tell opened by #${e.enemyId} while he is sheltered`);
  });
  // strikeAim's truth at each cut: the view on the cut's step (read after the step) is checked then
  const cutsNow: { id: number; pos: Vec3; yaw: number }[] = [];
  w.sim.events.on('swipe', (e: B) => {
    if (!ids.has(e.ownerId)) return;
    const h = H.find((x) => x.id === e.ownerId);
    cutsNow.push({ id: e.ownerId, pos: { x: e.pos.x, y: e.pos.y - CHEST, z: e.pos.z }, yaw: h.yaw });
  });
  const hitsOnHim: { by: number }[] = [];
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId === p.id && ids.has(e.attackerId) && e.damage > 0) hitsOnHim.push({ by: e.attackerId });
  });
  // (b) every hit of his on a member, applied or refused
  for (const h of H) {
    const keep = h.receiveHit.bind(h);
    h.receiveHit = (hit: B, c: B) => {
      const byHim = hit.attackerId === p.id && p.alive();
      const C = ctl();
      if (!byHim || !C) return keep(hit, c);
      const alive0 = h.huntLiving(), untargetable = !!h.view().untargetable;
      const stamped = C.gladeThrown(hit), bySource = C.bySource(hit), sheltered = C.sheltered(p, C.now());
      const r = keep(hit, c);
      const applied = !!r?.applied;
      count(applied ? 'his hits applied' : 'his hits refused');
      if (applied && stamped) v(`tick ${tick}: his hit on #${h.id} from a thing released in sanctuary was applied`);
      if (applied && !bySource && sheltered) v(`tick ${tick}: his blow on #${h.id} applied while an unbroken truce shelters him`);
      if (!applied && alive0 && !untargetable && !stamped && (bySource || !sheltered)) v(`tick ${tick}: his ${hit.kind} on targetable #${h.id} refused (stamped ${stamped}, sheltered ${sheltered})`);
      return r;
    };
  }
  // ---- the inputs: a segment at a time
  let seg = 0, segEnd = 0, mode = 'wait', goal: Vec3 = { ...GLADE.pos }, sprint = false, act: string | null = null;
  const nearest = () => H.filter((h) => h.huntLiving()).sort((a, b) => Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) - Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.z))[0];
  const pick = () => {
    seg++;
    segEnd = tick + Math.round((0.3 + rng.next() * 1.7) / FIXED_DT);
    const r = rng.next();
    sprint = rng.next() < 0.35;
    act = null;
    const g = GLADE.pos, R = GLADE.radius;
    if (r < 0.18) ((mode = 'move'), (goal = { x: g.x + (rng.next() - 0.5) * 6, y: 0, z: g.z + (rng.next() - 0.5) * 6 })); // into the glade
    else if (r < 0.36) {
      const a = rng.next() * Math.PI * 2, d = R + 0.5 + rng.next() * 6; // out over the rim
      mode = 'move';
      goal = { x: g.x + Math.sin(a) * d, y: 0, z: g.z + Math.cos(a) * d };
    } else if (r < 0.5) {
      mode = 'move'; // toward the nearest hunter
      const n = nearest();
      goal = n ? { ...n.pos } : { ...g };
    } else if (r < 0.6) ((mode = 'act'), (act = 'attack'));
    else if (r < 0.7) ((mode = 'act'), (act = 'throw'));
    else if (r < 0.78) ((mode = 'act'), (act = 'ability2'));
    else if (r < 0.84) ((mode = 'act'), (act = 'dodge'));
    else if (r < 0.88 && ctl()?.truceBroken(w.sim.time)) ((mode = 'hazard'), (segEnd = tick + 240));
    else mode = 'wait';
  };
  let prevBroken = false, prevOwed: B = null, rimNext = 0, rimWalk = 1, rimStand = 0;
  const prevPub = new Map<number, boolean>(), cutsPrev = new Set<number>();
  const N = ticks;
  for (tick = 0; tick < N; tick++) {
    if (tick >= segEnd) pick();
    // far from the glade: always come back toward it (the rim is where the rules meet)
    if (Math.hypot(p.pos.x - GLADE.pos.x, p.pos.z - GLADE.pos.z) > 30 && mode !== 'move') ((mode = 'move'), (goal = { ...GLADE.pos }));
    let input;
    const n = nearest();
    const yawTo = (q: Vec3) => Math.atan2(q.x - p.pos.x, q.z - p.pos.z);
    if (kind !== 'field' && mode !== 'hazard') {
      // THE RIM WALK (after the reviewer's schedules): facing north, back and forth across the rim (z 48 … 62), an action
      // now and then (throw, Ink Fire, swipe, dodge), sometimes standing; on the splash field Ink Fire goes into the wall
      const acts: B[] = [], down: B[] = [];
      if (tick >= rimNext) {
        rimNext = tick + 13 + Math.floor(rng.next() * 49);
        rimWalk = rng.next() < 0.53 ? -1 : 1;
        if (p.pos.z < 49) rimWalk = 1;
        if (p.pos.z > 61) rimWalk = -1;
        if (rng.next() < 0.64) acts.push((['throw', 'ability2', 'attack', 'dodge'] as const)[Math.floor(rng.next() * 4)]);
        if (rng.next() < 0.14) rimStand = 6 + Math.floor(rng.next() * 60);
        if (rng.next() < 0.05 && ctl()?.truceBroken(w.sim.time)) ((mode = 'hazard'), (segEnd = tick + 240));
      }
      if (p.pos.z > 48.1 && p.pos.z < 62.3 && rimStand === 0) down.push(rimWalk < 0 ? 'back' : 'forward');
      if (p.pos.z <= 48.1) down.push('forward');
      if (p.pos.z >= 62.3) down.push('back');
      if (rimStand) rimStand--;
      input = scriptedInput(down, acts, [], 0);
      input.cameraPos = { x: p.pos.x, y: p.pos.y + 1.6, z: p.pos.z - 3 };
      const tgt = kind === 'splash' && acts[0] === 'ability2' ? { x: 0, y: p.pos.y + 1.55, z: 72 } : n ? { x: n.pos.x, y: n.pos.y + 1, z: n.pos.z } : null;
      if (tgt) {
        const x = tgt.x - p.pos.x, y = tgt.y - (p.pos.y + 1.55), z = tgt.z - p.pos.z, d = Math.hypot(x, y, z) || 1;
        input.aimDir = { x: x / d, y: y / d, z: z / d };
      }
    } else if (mode === 'move') input = scriptedInput(sprint ? ['forward', 'sprint'] : ['forward'], [], [], yawTo(goal));
    else if (mode === 'act') {
      const yaw = n ? yawTo(n.pos) : 0;
      input = scriptedInput([], act && tick === segEnd - Math.round(0.3 / FIXED_DT) - 1 ? [act as never] : [], [], yaw);
      if (n) {
        const eye = { x: p.pos.x, y: p.pos.y + 1.55, z: p.pos.z }, tx = n.pos.x - eye.x, ty = n.pos.y + 1 - eye.y, tz = n.pos.z - eye.z, tl = Math.hypot(tx, ty, tz) || 1;
        input.aimDir = act === 'ability2' && rng.next() < 0.5 ? { x: tx / tl, y: -0.35, z: tz / tl } : { x: tx / tl, y: ty / tl, z: tz / tl }; // (half the Ink Fire casts at the ground ahead: a splash)
        input.cameraPos = { x: eye.x - Math.sin(yaw) * 3, y: eye.y + 0.8, z: eye.z - Math.cos(yaw) * 3 };
      }
    } else if (mode === 'hazard') {
      // a REAL HAZARD RETURN: he runs into the kill volume beside the rim; the player puts him back (`playerReturned`)
      input = scriptedInput(['forward', 'sprint'], [], [], yawTo({ x: KILL.x, y: 0, z: KILL.z }));
      if (returnedNow || tick >= segEnd - 1) mode = 'wait';
    } else input = scriptedInput();
    restoredNow = 0;
    closedNow = false;
    respawnNow = false;
    returnedNow = false;
    const owedBefore = ctl()?.owed ?? null;
    cutsNow.length = 0;
    hitsOnHim.length = 0;
    w.step(input);
    const C = ctl();
    // (the Lead's ruling) a hazard return that is not a death changes NOTHING in the hunt: the debt stays owed
    if (returnedNow && owedBefore && C?.owed !== owedBefore && !closedNow && owedBefore.by.huntLiving() && !(owedBefore.told && !owedBefore.by.huntTelling())) v(`tick ${tick}: a hazard return (playerReturned) cleared or moved the debt`);
    // strikeAim IS PUBLISHED IF AND ONLY IF the hunter is in an OPEN STRIKE that can still cut (its mark open — not a plain
    // return, not a chain — its leap, or the step its cut executes), on EVERY tick
    for (const h of H) {
      // (an executed cut keeps its pose through its step whatever else happens in it; a leap committed to no cut — noLand at
      // launch, or its landing taken — is no warning)
      const open = cutsNow.some((c) => c.id === h.id) || (!h.dead && ((h.seq === 'tell' && !h.returnPlain && !h.snare) || (h.seq === 'leap' && !h.noLand && !h.landBlocked)));
      const pub = !!h.view().strikeAim;
      if (pub !== open && !ENV.LIVE_NOAIM) v(`tick ${tick}: #${h.id} strikeAim ${pub ? 'published' : 'absent'} but its strike is ${open ? 'open' : 'not open'} (seq ${h.seq})`);
      if (prevPub.get(h.id) && !pub) count(cutsPrev.has(h.id) ? 'aims ended by their cut' : 'aims ended by a cancellation');
      prevPub.set(h.id, pub);
    }
    cutsPrev.clear();
    for (const c of cutsNow) cutsPrev.add(c.id);
    // strikeAim: the first published step of each strike, its truth at the cut
    for (const h of H) {
      const sa = h.view().strikeAim;
      if (sa && !firstAim.has(h.id)) firstAim.set(h.id, tick);
    }
    for (const cut of ENV.LIVE_NOAIM ? [] : cutsNow) { // (LIVE_NOAIM: only the a–e observer, for a head without strikeAim)
      const h = H.find((x) => x.id === cut.id);
      const sa = h.view().strikeAim;
      out.aim.cuts++;
      const f0 = firstAim.get(cut.id);
      if (!sa) v(`tick ${tick}: #${cut.id} cut with no strikeAim published on its step (seq ${h.seq}, role ${h.huntRole()}, answering ${h.huntAnswering()}, first ${firstAim.get(cut.id)}, kind ${kindOf.get(cut.id)}, telegraph ${h.view().telegraph})`);
      else {
        if (Math.hypot(sa.pos.x - cut.pos.x, sa.pos.z - cut.pos.z) > 1e-9 || Math.abs(sa.pos.y - cut.pos.y) > 1e-9 || Math.abs(sa.yaw - cut.yaw) > 1e-12) v(`tick ${tick}: #${cut.id}'s strikeAim (${sa.pos.x.toFixed(3)}, ${sa.pos.z.toFixed(3)}, yaw ${sa.yaw.toFixed(4)}) is not its cut (${cut.pos.x.toFixed(3)}, ${cut.pos.z.toFixed(3)}, yaw ${cut.yaw.toFixed(4)})`);
        const kind = kindOf.get(cut.id) ?? '?';
        out.aim.kinds[kind] = (out.aim.kinds[kind] ?? 0) + 1;
        if (f0 === undefined) v(`tick ${tick}: #${cut.id}'s strikeAim never published before its cut`);
        else {
          out.aim.minLead = Math.min(out.aim.minLead, tick - f0);
          if (tick - f0 < 48) v(`tick ${tick}: #${cut.id}'s ${kind} cut published only ${tick - f0} ticks ahead`);
        }
        // every hit of that cut lies inside the unpadded wedge (and its feet centre within PAD of it)
        for (const hh of hitsOnHim.filter((x) => x.by === cut.id)) {
          out.aim.hitsChecked++;
          const c = { x: sa.pos.x, y: sa.pos.y + CHEST, z: sa.pos.z };
          const wedge = { ...facingWedge(c, sa.yaw, PHANTOM.strikeRadius, PHANTOM.strikeArcDeg, 0), yMin: c.y - PHANTOM.strikeHalfHeight, yMax: c.y + PHANTOM.strikeHalfHeight };
          if (!boxInWedge(p.bounds(), wedge)) v(`tick ${tick}: #${cut.id}'s hit on him outside its published wedge`);
          void hh;
        }
      }
      firstAim.delete(cut.id);
      kindOf.set(cut.id, 'done');
    }
    for (const h of H) if (!h.view().strikeAim && firstAim.has(h.id) && !cutsNow.some((c) => c.id === h.id)) firstAim.delete(h.id); // (withdrawn: no cut)
    if (!C) continue;
    // (d) 'restored' exactly on the tick the truce is first clear again
    const broken = C.truceBroken(C.clock); // (as of this tick's own time — the controller's step; sim.time has moved on)
    if (restoredNow > 1) v(`tick ${tick}: ${restoredNow} 'restored' in one tick`);
    if (restoredNow && !(prevBroken && (!broken || C.pendingBroken?.length))) v(`tick ${tick}: 'restored' not on a broken → clear tick (was ${prevBroken}, now ${broken})`);
    if (!restoredNow && prevBroken && !broken && !closedNow) v(`tick ${tick}: the truce came back with no 'restored'`);
    // (e) the debt
    const owed = C.owed;
    if (prevOwed && owed !== prevOwed && !closedNow && !respawnNow) {
      const by = prevOwed.by;
      const awake = H.some((h) => h.huntLiving() && h.huntRole() !== 'asleep');
      if (!owed) {
        if (prevOwed.told) {
          const end = by.huntStrikeEnd?.() ?? 'unknown';
          if (end !== 'cut' && end !== 'his' && awake) v(`tick ${tick}: a told debt dropped (its strike ended '${end}') with a member awake to answer`);
          else count(end === 'cut' || end === 'his' ? 'debts discharged' : 'debts dropped (none awake)');
        } else if (awake) v(`tick ${tick}: an untold debt dropped with a member awake to answer`);
        else count('debts dropped (none awake)');
      } else if (owed.by !== by) count('debts passed on');
    }
    if (owed && owed !== prevOwed) count('debts');
    prevOwed = owed;
    prevBroken = broken;
    if (tick % 60 === 0) out.trace.push(traceOf(H));
  }
  // (c) let the last interval run out (idle, outside time pressure), then nothing may be left open
  for (let k = 0; k < Math.round(8 / FIXED_DT) && open && p.alive(); k++) w.step(scriptedInput());
  if (open && p.alive()) v(`a 'broken' interval never closed (controller ${ctl()?.done ? 'stopped' : 'stepping'})`);
  return out;
}

describe('THE LIVE DRIVER: the real player, randomised real inputs, the reviewer’s observer', () => {
  it(`${SEEDS} seeds × ${TICKS} ticks, each seed in BOTH activation modes (identical): (a) no tell on a sheltered man; (b) his hits judged right; (c) every 'broken' closed once; (d) 'restored' on the first clear tick; (e) no debt dropped while someone can answer; strikeAim exact at every cut, ≥ 48 ticks ahead`, () => {
    const all: string[] = [];
    const counts: Record<string, number> = {};
    const aim = { cuts: 0, minLead: Infinity, kinds: {} as Record<string, number>, hitsChecked: 0 };
    let pairsEqual = 0;
    for (let s = 1; s <= SEEDS; s++) {
      const r = live(s, true);
      const off = live(s, false);
      if (JSON.stringify(off.trace) === JSON.stringify(r.trace)) pairsEqual++;
      else all.push(`seed ${s}: activation on and off differ`);
      all.push(...off.violations);
      all.push(...r.violations);
      for (const [k, x] of Object.entries(r.counts)) counts[k] = (counts[k] ?? 0) + x;
      aim.cuts += r.aim.cuts;
      aim.hitsChecked += r.aim.hitsChecked;
      aim.minLead = Math.min(aim.minLead, r.aim.minLead);
      for (const [k, x] of Object.entries(r.aim.kinds)) aim.kinds[k] = (aim.kinds[k] ?? 0) + x;
    }
    console.log(`[live] ${SEEDS} seeds × both activation modes (${pairsEqual} pairs identical) × ${TICKS} · ${JSON.stringify(counts)} · strikeAim: ${aim.cuts} cuts ${JSON.stringify(aim.kinds)}, earliest publication ${aim.minLead} ticks before its cut, ${aim.hitsChecked} hits inside the wedge · violations ${all.length}${all.length ? ': ' + all.slice(0, 10).join(' | ') : ''}`);
    expect(all).toEqual([]);
    expect(aim.cuts).toBeGreaterThan(0);
    expect(aim.minLead).toBeGreaterThanOrEqual(48);
  }, FULL ? 3_600_000 : 900_000);

  for (const activation of [true, false])
    it(`(the reviewer's blocker 1, by name) Ink Fire into the wall kills the hunt's last two sleepers; he steps into the glade: the broken interval closes with 'restored' on the tick the truce clears (activation ${activation ? 'on' : 'off'})`, () => {
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(-1.45, 0, 72.7), at(1.45, 0, 72.7)] });
      (f.spawns[1] as B).groupId = (f.spawns[0] as B).groupId;
      f.level.solids.push({ id: 9001, box: box3(-0.5, -0.5, 72, 0.5, 3, 72.25), kind: 'wall' } as never); // (the reviewer's wall, between the two sleepers)
      const w = huntWorldReal(f.level, at(0, 0, 55), 0, { activation }) as B;
      const p = w.player as B;
      p.health.hp = p.health.max = 999;
      p.combat.grantAbility('fire');
      const H = w.hunters as B[];
      for (const h of H) h.health.hp = 18;
      const ev: [number, string][] = [];
      let tick = 0;
      w.sim.events.on('huntTruce' as never, (e: B) => ev.push([tick, e.state]));
      w.sim.events.on('hunt', (e: B) => e.state === 'ended' && ev.push([tick, 'ended']));
      let deadAt = -1, clearAt = -1;
      for (tick = 0; tick < 600; tick++) {
        const i = scriptedInput([], tick === 4 ? ['ability2'] : [], [], 0);
        i.cameraPos = { x: p.pos.x, y: p.pos.y + 1.02, z: p.pos.z };
        i.aimDir = { x: 0, y: 0, z: 1 };
        if (tick === 120) Object.assign(p.pos, { x: 0, y: 0.001, z: 52 }); // (into the glade before the deadline, as the reviewer's)
        w.step(i);
        if (deadAt < 0 && H.every((h) => !h.huntLiving())) deadAt = tick;
        const C = w.ctl() as B;
        if (C && clearAt < 0 && ev.some((e) => e[1] === 'broken') && !C.truceBroken(C.clock)) clearAt = tick;
      }
      const restored = ev.filter((e) => e[1] === 'restored');
      console.log(`[live splash] activation ${activation}: both dead at tick ${deadAt}; events ${JSON.stringify(ev)}; the truce clear at tick ${clearAt}; he is in the glade: ${(w.ctl() as B).inGlade(p)}`);
      expect(deadAt).toBeGreaterThan(0);
      expect(ev.filter((e) => e[1] === 'broken').length).toBeGreaterThan(0);
      expect(restored.length).toBe(1);
      expect(restored[0][0]).toBe(clearAt);
    }, 120_000);

  it('(the Lead\'s ruling) a HAZARD RETURN that is not a death (`playerReturned`) changes nothing in the hunt: the debt stays owed, the broken truce runs on to its own close', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 70), at(3, 0, 74)] });
    (f.spawns[1] as B).groupId = (f.spawns[0] as B).groupId;
    f.level.zones.push({ id: 9002, kind: 'killVolume', box: box3(-1.5, -3, 60, 1.5, 0.4, 61.5) } as never);
    const w = huntWorldReal(f.level, at(0, 0, 66), 0, { activation: true }) as B;
    const p = w.player as B;
    p.health.hp = p.health.max = 400;
    const [a] = w.hunters as B[];
    for (let n = 0; n < 4; n++) w.step(scriptedInput());
    deliverHit(w.sim.context(scriptedInput(), FIXED_DT), a, makeHit(p, a, { kind: 'swipe' as never, damage: 4, knockback: 0 }));
    w.step(scriptedInput());
    const owed = w.ctl().owed;
    expect(owed).toBeTruthy();
    let returned = 0, restored = 0;
    w.sim.events.on('playerReturned', (e: B) => e.reason === 'hazard' && returned++);
    w.sim.events.on('huntTruce' as never, (e: B) => e.state === 'restored' && restored++);
    let afterReturn: B = 'none';
    for (let n = 0; n < 120 && !returned; n++) {
      w.step(scriptedInput(['back', 'sprint'], [], [], 0));
      if (returned) afterReturn = w.ctl().owed;
    }
    console.log(`[live hazard] returned ${returned} · the debt before ${owed?.by.id} (told ${owed?.told}) · after the return ${afterReturn === 'none' ? 'none' : afterReturn?.by.id ?? null} · restored so far ${restored}`);
    expect(returned).toBe(1);
    expect(afterReturn === owed || (owed.told && afterReturn === null)).toBe(true); // (the same debt; or its told strike resolved on that step)
    expect(restored).toBe(0);
  }, 120_000);

  it("(the reviewer's read of d9791eb8, by name) seed 26 of its rim schedules: a hunter's cut executes and his shuriken wounds it on the SAME tick — strikeAim stays published on the cut's tick, both activation modes", () => {
    for (const activation of [true, false]) {
      const posts = [[0, 0, 65], [-4, 0, 70], [4, 0, 76], [-8, 0, 78], [8, 0, 69], [0, 0, 82]], groups = [0, 1, 1, 2, 3, 3];
      const f = huntField({ spacing: 0, nest: false, pair: false, lone: posts.map(([x, y, z]) => at(x, y, z)) });
      f.spawns.forEach((sp, i) => ((sp as B).groupId = 401 + groups[i]));
      const w = huntWorldReal(f.level, at(0, 0, 53.6), 0, { activation }) as B;
      const p = w.player as B;
      p.health.hp = p.health.max = 999;
      p.combat.grantAbility('fire');
      const H = w.hunters as B[];
      // (the reviewer's schedule generator, n = 26)
      const n = 26;
      let rs = (0x3ac3491f ^ Math.imul(1 + n, 0x9e3779b9)) >>> 0;
      const next = () => ((rs = (Math.imul(1664525, rs) + 1013904223) >>> 0), rs / 4294967296);
      let walk = 1, choose = 1, dive = 0, bad = 0, cutsSeen = 0, woundedCut = 0;
      const cuts = new Set<number>();
      const hitOnCutter = new Set<number>();
      w.sim.events.on('swipe', (e: B) => H.some((h) => h.id === e.ownerId) && cuts.add(e.ownerId));
      w.sim.events.on('hit', (e: B) => e.attackerId === p.id && cuts.has(e.targetId) && hitOnCutter.add(e.targetId));
      for (let k = 0; k < 1600; k++) {
        const acts: B[] = [], down: B[] = [];
        if (k >= choose) {
          choose = k + 13 + Math.floor(next() * 49);
          walk = next() < 0.53 ? -1 : 1;
          const z = p.pos.z;
          if (z < 49) walk = 1;
          if (z > 61) walk = -1;
          if (next() < 0.64) acts.push((['throw', 'ability2', 'attack', 'dodge'] as const)[Math.floor(next() * 4)]);
          if (next() < 0.14) dive = 6;
        }
        if (k >= 5 && p.pos.z > 48.1 && p.pos.z < 62.3 && dive === 0) down.push(walk < 0 ? 'back' : 'forward');
        if (p.pos.z <= 48.1) down.push('forward');
        if (p.pos.z >= 62.3) down.push('back');
        if (dive) dive--;
        const i = scriptedInput(down, acts, [], 0);
        const a = H.filter((q) => q.huntLiving()).sort((u, v) => Math.hypot(u.pos.x - p.pos.x, u.pos.z - p.pos.z) - Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z))[0];
        i.cameraPos = at(p.pos.x, p.pos.y + 1.02, p.pos.z);
        if (a) {
          const x = a.pos.x - p.pos.x, y = a.pos.y - p.pos.y, z = a.pos.z - p.pos.z, d = Math.hypot(x, y, z) || 1;
          i.aimDir = at(x / d, y / d, z / d);
        }
        cuts.clear();
        hitOnCutter.clear();
        w.step(i);
        for (const id of cuts) {
          cutsSeen++;
          if (hitOnCutter.has(id)) woundedCut++;
          if (!H.find((h) => h.id === id).view().strikeAim) bad++;
        }
      }
      console.log(`[live seed 26] activation ${activation}: ${cutsSeen} cuts, ${woundedCut} wounded by him on their own tick, ${bad} without strikeAim on that tick`);
      expect(woundedCut).toBeGreaterThan(0);
      expect(bad).toBe(0);
    }
  }, 300_000);

  it("(the reviewer's read of d9791eb8, by name) a leap COMMITTED TO NO CUT — he stepped onto a 4 m platform before its launch — publishes no strikeAim from its launch", () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 70)] });
    f.level.solids.push({ id: 9101, box: box3(-1.5, 0, 60.5, 1.5, 4, 63.5), kind: 'wall' } as never);
    const w = huntWorldReal(f.level, at(0, 0, 58), 0, { activation: true }) as B;
    const p = w.player as B;
    p.health.hp = p.health.max = 999;
    const [h] = w.hunters as B[];
    for (let n = 0; n < 4; n++) w.step(scriptedInput());
    deliverHit(w.sim.context(scriptedInput(), FIXED_DT), h, makeHit(p, h, { kind: 'swipe' as never, damage: 4, knockback: 0 }));
    let moved = false, launch = -1, swung = false, aimAfterLaunch = 0, tick = 0;
    w.sim.events.on('swipe', (e: B) => e.ownerId === h.id && (swung = true));
    for (tick = 0; tick < 900 && !(launch >= 0 && h.seq !== 'leap'); tick++) {
      w.step(scriptedInput());
      if (!moved && h.seq === 'tell') {
        Object.assign(p.pos, { x: 0, y: 4.001, z: 62 }); // (onto the platform, before its launch)
        moved = true;
      }
      if (launch < 0 && h.seq === 'leap') launch = tick;
      if (launch >= 0 && h.seq === 'leap' && h.view().strikeAim) aimAfterLaunch++;
    }
    console.log(`[live platform] moved ${moved}, launch at tick ${launch}, noLand ${h.noLand}, swung ${swung}, ticks with strikeAim after launch ${aimAfterLaunch}`);
    expect(moved).toBe(true);
    expect(launch).toBeGreaterThan(0);
    expect(swung).toBe(false);
    expect(aimAfterLaunch).toBe(0);
  }, 120_000);

  it('strikeAim on a strike opened ON FOOT (tryGroundLeap: no portal): published from its `enemyTelegraph` step, exact at the cut, ≥ 48 ticks ahead', () => {
    const f = huntField({ spacing: 0, nest: false, pair: false, lone: [at(0, 0, 70)] });
    const w = huntWorldReal(f.level, at(0, 0, 65), 0, { activation: true }) as B;
    const p = w.player as B;
    p.health.hp = p.health.max = 400;
    const h = (w.hunters as B[])[0];
    // a hunt is on and this hunter is a present, alert striker 5 m from him, on its feet: its strike from where it stands
    for (let n = 0; n < 5; n++) w.step(scriptedInput());
    w.ctl().active = true;
    Object.assign(h, { hRole: 'striker', aware: 'alert', presence: 1, seq: 'none', huntShadow: false, phaseOut: false, huntWakeT: -100, grounded: true });
    let first = -1, cutAt = -1, cutPose: B = null, kindPortal = false;
    w.sim.events.on('teleport', (e: B) => e.actorId === h.id && e.phase === 'appear' && (kindPortal = true));
    w.sim.events.on('swipe', (e: B) => e.ownerId === h.id && cutAt < 0 && (cutAt = tick, (cutPose = { x: e.pos.x, z: e.pos.z, yaw: h.yaw })));
    let tick = 0;
    // its strike from where it stands, opened at the end of its OWN update in tick 0 (as its combat opens one)
    const keepU = h.update.bind(h);
    h.update = (c: B) => {
      keepU(c);
      h.update = keepU;
      h.tryGroundLeap(c, { ...p.pos });
    };
    w.step(scriptedInput());
    const opened = h.seq === 'tell';
    if (h.view().strikeAim) first = 0;
    for (tick = 1; tick <= 120 && cutAt < 0; tick++) {
      w.step(scriptedInput());
      if (first < 0 && h.view().strikeAim) first = tick;
      if (cutAt === tick) {
        const sa = h.view().strikeAim;
        expect(sa).toBeTruthy();
        expect(Math.hypot(sa.pos.x - cutPose.x, sa.pos.z - cutPose.z)).toBeLessThan(1e-9);
        expect(Math.abs(sa.yaw - cutPose.yaw)).toBeLessThan(1e-12);
      }
    }
    console.log(`[live on foot] opened ${opened} (portal ${kindPortal}) · strikeAim first at tick ${first}, cut at tick ${cutAt}: ${cutAt - first} ticks of published warning`);
    expect(opened).toBe(true);
    expect(kindPortal).toBe(false);
    expect(first).toBe(0); // (on the step its enemyTelegraph is emitted)
    expect(cutAt - first).toBeGreaterThanOrEqual(48);
  }, 120_000);

  it('strikeAim is VIEW ONLY: the same busy live run with it published and not is identical, tick for tick', () => {
    const on = live(3, true, 1500);
    HUNT_AIM.publish = false;
    let off: LiveOut;
    try {
      off = live(3, true, 1500);
    } finally {
      HUNT_AIM.publish = true;
    }
    console.log(`[live identity] ${on.trace.length} sampled traces, ${on.aim.cuts} cuts with it on; equal: ${JSON.stringify(on.trace) === JSON.stringify(off.trace)}`);
    expect(on.trace).toEqual(off.trace);
    const game = (c: Record<string, number>) => Object.fromEntries(Object.entries(c).filter(([k]) => !k.startsWith('aims ')));
    expect(game(on.counts)).toEqual(game(off.counts));
  }, 600_000);
});
