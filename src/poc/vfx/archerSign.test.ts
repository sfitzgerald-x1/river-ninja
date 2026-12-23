// NO ARROW HITS A PLAYER WHO HAS SEEN NO SIGN OF IT (the Mechanics Lead's row for the 40 m bow). archerLanes.test.ts holds the first two frames of
// a draw, at places where nobody moves. Here the archer is the real one, on the user's own map, he is the real player and moves, his camera turns,
// and the arrows really fly. For each arrow, on every frame of its draw: was there the glint on her bow, the mark, or she herself, in his picture?
import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { type Action, ACTIONS, type EnemySpawn, FIXED_DT, type GroundSampler, type InputState, type Level, type ScreenProjector, type Solid } from '../../core/contract';
import { cameraPasses, ThirdPersonCamera, tunnelHeadroom } from '../../core/camera';
import { emptyInput } from '../../core/input';
import { angleDiff, box3, clamp, dist3, distXZ, forwardFromYaw, rightFromYaw, Rng, type Vec3, yawOf } from '../../core/math';
import { ARCHER_AI, onGround, otherGrounds } from '../../mechanics/archer/archer';
import { flightClear, solveShot } from '../../mechanics/archer/ballistics';
import { arena } from '../../mechanics/archer/testkit';
import { ARCHER } from '../../mechanics/shared/tuning';
import { bowOf, OPEN } from '../../render/vfx/farSign';
import { InkVfx } from '../../render/vfx/index';
import { cemeterySolids } from '../../render/world/cemetery';
import { buildJourney } from '../../world/ascent/journey';
import { longForm } from '../../world/journey/mode';

afterEach(() => vi.unstubAllGlobals());

const LONG = longForm();
/** How far from her he starts (m), and how long he plays from each place (s). */
const FROM = LONG ? [11, 16, 22, 28, 34, 38.5] : [18, 34];
const SECONDS = LONG ? 30 : 20;
const SCREENS = [{ name: 'wide 16:9', w: 1280, h: 720 }, { name: 'phone 9:19.5', w: 390, h: 845 }] as const;
type Screen = (typeof SCREENS)[number];
/** Bar 2: a hit needs at least so many frames with a sign (0.5 s). */
const LEAST = Math.round(0.5 / FIXED_DT);
/** She herself counts as a sign up to this far from the camera (m, eye depth: as archerLanes and the VFX's own hand-over measure it). */
const NEAR_HER = 18;
/** He keeps within this of the place he started from, or a few runs would take him out of her line for good. */
const LEASH = 9;

interface Arrow {
  archer: number; place: Vec3; screen: string; at: number;
  /** Feet to feet as it leaves (m), and what he was doing as she began to draw and as it left. */
  dist: number; began: string; doing: string;
  /** Frames of the draw; those with a sign; the longest unbroken stretch of them; and by kind (one frame may have several). */
  frames: number; signed: number; stretch: number; longest: number; glint: number; mark: number; herself: number;
  hit: boolean;
  /** The last frame of the draw without a sign: where she, he and the camera were, and what lay between (for the captain, before anyone builds a cure). */
  blind: string;
}
const secs = (frames: number) => (frames * FIXED_DT).toFixed(2);
const xyz = (p: Vec3) => `${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}`;
const body = (p: Vec3) => box3(p.x - 0.3, p.y + 0.02, p.z - 0.3, p.x + 0.3, p.y + 1.7, p.z + 0.3);
function shuffled<A>(rng: Rng, list: readonly A[]): A[] { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = rng.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; }
/** Every kind of turn once in a seeded order, then all of them again. */
function deck<A>(rng: Rng, kinds: readonly A[]): () => A { let left: A[] = []; return () => { if (!left.length) left = shuffled(rng, kinds); return left.pop()!; }; }
const alone = (level: Level, spawn: EnemySpawn, at: Vec3) => arena([structuredClone(spawn)], at, { level });

/** Places on foot in her line, one for each distance of FROM where there is one: her arrow, solved as she solves it, gets there from her post. */
function placesOf(level: Level, spawn: EnemySpawn): Vec3[] {
  const w = alone(level, spawn, spawn.pos), her = w.archers[0], { physics } = w.sim, ctx = w.ctx(), others = otherGrounds(level, spawn.groupId), rng = new Rng(spawn.id * 7919 + 5), out: Vec3[] = [];
  const good = (p: Vec3): boolean => {
    const b = body(p), water = physics.waterAt(p.x, p.z), flat = Math.max(0.01, distXZ(spawn.pos, p)), f = ARCHER_AI.bowForward / flat;
    if (!Number.isFinite(p.y) || !physics.isFree(b) || (water !== null && water.surfaceY > p.y) || physics.inZone(b, 'killVolume') || physics.inZone(b, 'deepWater')) return false;
    if (her.inNoDrawZone(ctx, p)) return false; // (there she never draws)
    const bow = { x: spawn.pos.x + (p.x - spawn.pos.x) * f, y: spawn.pos.y + ARCHER_AI.bowHeight, z: spawn.pos.z + (p.z - spawn.pos.z) * f }, chest = { x: p.x, y: p.y + 1.02, z: p.z }, range = dist3(bow, chest);
    if (range > ARCHER.maxRange || (range > ARCHER_AI.otherGround.beyond && onGround(others, p)) || !physics.lineOfSight(bow, chest)) return false;
    const shot = solveShot(bow, chest); return shot.reachable && flightClear(physics, bow, shot.vel, shot.flight, 0);
  };
  for (const d of FROM) {
    const angles = shuffled(rng, Array.from({ length: 48 }, (_, k) => k * Math.PI / 24)); let found: Vec3 | undefined;
    for (const off of [0, -1.5, 1.5]) for (const a of angles) {
      if (found) break;
      const r = Math.min(39.5, d + off), x = spawn.pos.x + r * Math.sin(a), z = spawn.pos.z + r * Math.cos(a), top = physics.groundHeight(x, z, spawn.pos.y + 2);
      const ground = physics.terrain.normal(x, z).y > 0.75 ? [physics.terrainHeight(x, z)] : [], floor = top.solid ? (top.solid.tag === 'trunk' || top.solid.slideTop ? [] : [top.y]) : [];
      found = [...floor, ...ground].map(y => ({ x, y, z })).find(good);
    }
    if (found) out.push(found);
  }
  return out;
}

/** The effects on a camera of the game's, without a canvas (as in archerLanes). One for the whole test: each game takes it over with `attach`. */
function effects(level: Level) {
  const paper = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => paper }) });
  const vfx = new InkVfx(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 4000); vfx.init(new T.Scene(), camera); vfx.setLevel(level);
  const graves = cemeterySolids(level.solids), passes = (s: Solid): boolean => cameraPasses(s) && !graves?.has(s); // (src/game/main.ts lensPasses)
  return { vfx, camera, paper: paper as unknown as CanvasRenderingContext2D, passes, headroom: tunnelHeadroom(level.decor) ?? undefined };
}
type Effects = ReturnType<typeof effects>;

/** One game: she alone with him, SECONDS long, from `place`. Every arrow she loosed; `returns`: how often he had to be put back there. */
function play(level: Level, spawn: EnemySpawn, place: Vec3, screen: Screen, fx: Effects, seed: number): { arrows: Arrow[]; returns: number } {
  const { vfx, camera, paper } = fx, { w: W, h: H } = screen, w = alone(level, spawn, place), { sim, player } = w, { physics } = sim, her = w.archers[0], rng = new Rng(seed);
  const signs = vfx as unknown as { farSigns: { x: number; y: number; z: number; share: number }[] }, v = new T.Vector3(), q = new T.Vector3();
  camera.aspect = W / H; camera.updateProjectionMatrix();
  vfx.attach(sim.events, () => sim.time + FIXED_DT); vfx.setPhysics(physics);
  const sampler: GroundSampler = (x, z, nearY) => { const g = physics.groundHeight(x, z, nearY + 0.5); return { y: g.y, normal: g.solid ? { x: 0, y: 1, z: 0 } : physics.terrain.normal(x, z) }; }; vfx.setGroundSampler(sampler);
  const project: ScreenProjector = p => { v.set(p.x, p.y, p.z).project(camera); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, visible: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1.2 && Math.abs(v.y) <= 1.2 }; }; // (core/three.ts)
  const framed = (p: Vec3) => { v.set(p.x, p.y, p.z).project(camera); return v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; };
  const cam = new ThirdPersonCamera(); cam.snap(place, rng.range(-Math.PI, Math.PI));

  // What he does: two decks, his feet and his look, neither of which asks what she is about.
  const nextMove = deck(rng, ['stand', 'toward', 'across', 'away', 'jump'] as const), nextLook = deck(rng, ['still', 'slow', 'quick', 'away'] as const);
  let move: ReturnType<typeof nextMove> = 'stand', moveLeft = 0, dir: Vec3 | null = null, sprint = false, look: ReturnType<typeof nextLook> = 'still', lookLeft = 0, rate = 0, pitchTo = cam.pitch, idle = 1, grounded = true, stray = 0, returns = 0, back = false;
  const unit = (a: Vec3, b: Vec3): Vec3 => { const l = Math.max(1e-6, distXZ(a, b)); return { x: (b.x - a.x) / l, y: 0, z: (b.z - a.z) / l }; };
  /** Ground he would run on: no drop, no water, nothing deadly 1.6 m ahead. */
  const safe = (d: Vec3): boolean => {
    const x = player.pos.x + 1.6 * d.x, z = player.pos.z + 1.6 * d.z, y = physics.groundHeight(x, z, player.pos.y + 1.5).y, water = physics.waterAt(x, z), b = body({ x, y, z });
    return player.pos.y - y < 2.5 && (water === null || water.surfaceY - y < 0.5) && !physics.inZone(b, 'killVolume') && !physics.inZone(b, 'deepWater');
  };
  const steer = (): void => {
    if ((moveLeft -= FIXED_DT) <= 0) {
      move = nextMove(); moveLeft = move === 'stand' ? rng.range(1.5, 3.5) : rng.range(0.8, 2.2); sprint = rng.chance(0.3);
      const to = unit(player.pos, her.pos), side = rng.chance(0.5) ? 1 : -1, across = { x: side * to.z, y: 0, z: -side * to.x };
      dir = move === 'toward' ? to : move === 'away' ? { x: -to.x, y: 0, z: -to.z } : move === 'across' || (move === 'jump' && rng.chance(0.5)) ? across : null;
    }
    if (!dir || !grounded) return;
    const home = unit(player.pos, place); if (distXZ(player.pos, place) > LEASH && dir.x * home.x + dir.z * home.z < 0.2) dir = home;
    if (!safe(dir)) dir = [{ x: -dir.x, y: 0, z: -dir.z }, home].find(safe) ?? null;
  };
  const held = new Map<Action, number>();
  const input = (): InputState => {
    const i = emptyInput(), want = new Set<Action>();
    if (dir) {
      const f = forwardFromYaw(cam.yaw), r = rightFromYaw(cam.yaw); i.move = { x: dir.x * r.x + dir.z * r.z, y: dir.x * f.x + dir.z * f.z };
      if (i.move.y > 0.38) want.add('forward'); if (i.move.y < -0.38) want.add('back'); if (i.move.x > 0.38) want.add('right'); if (i.move.x < -0.38) want.add('left'); if (sprint) want.add('sprint');
    }
    if (move === 'jump' && moveLeft % 0.7 > 0.45) want.add('jump');
    for (const a of ACTIONS) { const was = held.get(a) ?? 0, on = want.has(a), now = on ? was + FIXED_DT : 0; i.down[a] = on; i.pressed[a] = on && was === 0; i.released[a] = !on && was > 0; i.held[a] = now; held.set(a, now); }
    i.cameraPitch = cam.pitch; i.cameraPos = { ...cam.position }; i.aimDir = cam.forward(); i.fovY = camera.fov * Math.PI / 180; i.aspect = camera.aspect;
    w.setCamera(cam.yaw); return i; // (the arena writes the yaw into the input itself)
  };
  /** His hand on the camera in this frame. */
  const turn = (): void => {
    if ((lookLeft -= FIXED_DT) <= 0) {
      look = nextLook(); const side = rng.chance(0.5) ? 1 : -1;
      lookLeft = look === 'quick' ? rng.range(0.25, 0.7) : look === 'slow' ? rng.range(1, 2.5) : rng.range(1.5, 3); rate = side * (look === 'quick' ? rng.range(3.5, 7) : rng.range(0.4, 1.1)); pitchTo = rng.range(-0.5, 0.12);
    }
    if (look === 'still') { idle += FIXED_DT; return; }
    const yaw = look === 'away' ? clamp(angleDiff(cam.yaw, yawOf(unit(her.pos, player.pos))), -4.5 * FIXED_DT, 4.5 * FIXED_DT) : rate * FIXED_DT, pitch = clamp(pitchTo - cam.pitch, -0.8 * FIXED_DT, 0.8 * FIXED_DT);
    cam.look(-yaw / cam.sensitivity, -pitch / cam.sensitivity); idle = 0;
  };
  /** The camera swings in behind a runner whose hand is off it (src/game/main.ts followYaw, with the mouse caught or a finger on the glass). */
  const behind = (): { yaw: number; weight: number } | null => {
    const speed = Math.hypot(player.vel.x, player.vel.z); if (speed < 2 || idle < 0.7) return null;
    const heading = yawOf({ x: player.vel.x, y: 0, z: player.vel.z }); return Math.abs(angleDiff(cam.yaw, heading)) > 1.3 ? null : { yaw: heading, weight: 1.6 * Math.min(1, speed / 8) };
  };
  const doing = (): string => {
    const speed = Math.hypot(player.vel.x, player.vel.z), to = unit(player.pos, her.pos), along = (player.vel.x * to.x + player.vel.z * to.z) / Math.max(speed, 1e-6), eyes = { still: 'camera left alone', slow: 'camera turning slowly', quick: 'camera turning quickly', away: 'camera turned away from her' }[look];
    return `${grounded ? '' : 'in the air, '}${speed < 1 ? 'stands' : `${speed > 10 ? 'sprints' : 'runs'} ${along > 0.7 ? 'at her' : along < -0.7 ? 'away from her' : 'across her line'}`}, ${eyes}`;
  };

  // Her arrows: a draw is open from its telegraph until the arrow leaves (it is that arrow's) or she calls it off.
  const arrows: Arrow[] = [], flying = new Map<number, Arrow>(); let open: Arrow | null = null, loosedAt = -Infinity;
  sim.events.on('enemyTelegraph', e => { if (e.enemyId === her.id && e.kind === 'shoot') open = { archer: her.id, place, screen: screen.name, at: 0, dist: 0, began: doing(), doing: '', frames: 0, signed: 0, stretch: 0, longest: 0, glint: 0, mark: 0, herself: 0, blind: '', hit: false }; });
  sim.events.on('throw', e => {
    if (e.ownerId !== her.id || e.kind !== 'arrow') return;
    const a = open; open = null; loosedAt = sim.time; if (!a) throw new Error(`archer ${her.id} loosed an arrow without a 'shoot' telegraph`);
    a.at = sim.time; a.dist = dist3(her.pos, player.pos); a.doing = doing(); arrows.push(a); flying.set(e.projectileId, a);
  });
  sim.events.on('projectileImpact', e => { const a = flying.get(e.projectileId); if (!a) return; a.hit = e.onEntity; flying.delete(e.projectileId); }); // (there is nobody else it could strike; a dodged arrow flies on)
  sim.events.on('playerRespawn', () => { back = true; });

  /** This frame's signs, counted for the draw under way. */
  const watch = (a: Arrow): void => {
    const view = her.view(), bow = bowOf(view, { x: 0, y: 0, z: 0 }), chest = { x: view.pos.x, y: view.pos.y + 1.02, z: view.pos.z }, eye = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
    const depth = -q.set(bow.x, bow.y, bow.z).applyMatrix4(camera.matrixWorldInverse).z;
    const glint = signs.farSigns.some(s => framed(s) && s.share > 0.45 * OPEN), mark = vfx.offscreen.marks.slice(0, vfx.offscreen.shown).some(m => m.alpha > 0.1 && m.x > 0 && m.x < W && m.y > 0 && m.y < H), herself = depth <= NEAR_HER && [bow, chest].some(o => framed(o) && physics.lineOfSight(eye, o));
    a.frames++; if (glint) a.glint++; if (mark) a.mark++; if (herself) a.herself++;
    if (glint || mark || herself) { a.signed++; a.longest = Math.max(a.longest, ++a.stretch); } else {
      a.stretch = 0;
      const between = (to: Vec3): string => {
        const h = physics.raycast(bow, to);
        return h ? `${h.solid ? `${h.solid.material ?? 'solid'}${h.solid.tag ? ` '${h.solid.tag}'` : ''}` : 'terrain'} ${dist3(bow, h.point).toFixed(1)} m from her` : 'nothing';
      };
      const at = q.set(bow.x, bow.y, bow.z).project(camera);
      a.blind = `without a sign at frame ${a.frames}: she (${xyz(view.pos)}), he (${xyz(player.pos)}), camera (${xyz(eye)}) yaw ${(cam.yaw * 180 / Math.PI).toFixed(0)}° pitch ${(cam.pitch * 180 / Math.PI).toFixed(0)}°, her bow ${depth.toFixed(1)} m deep at screen ${at.x.toFixed(2)}, ${at.y.toFixed(2)} (-1..1); between bow and camera: ${between(eye)}; between bow and him: ${between({ x: player.pos.x, y: player.pos.y + 1.02, z: player.pos.z })}`;
    }
  };

  for (let n = 0; n < Math.round(SECONDS / FIXED_DT); n++) {
    if (n % 30 === 0) w.alertAll();
    // Off for good (down a bank, over a wall): the game's own return, to the place he started from, never while a shot is under way.
    stray = distXZ(player.pos, place) > LEASH + 6 || Math.abs(player.pos.y - place.y) > 5 ? stray + FIXED_DT : 0;
    if (stray > 4 && !open && sim.time > loosedAt + ARCHER.arrowLife) { stray = 0; returns++; player.respawn({ ...place }, w.ctx()); }
    // THE GAME'S ORDER (src/game/main.ts): the step, on the camera of the last frame…
    steer(); w.step(input()); w.log.length = 0; player.heal?.(99);
    // …then the frame: his look, the shake, the camera after him, the views, the effects, the layer over the picture.
    turn(); if (back) { back = false; cam.snap(player.pos, cam.yaw); }
    const views = sim.actors.map(a => a.view()), him = views.find(a => a.id === player.id)!; grounded = him.grounded;
    cam.shake = vfx.shakeOffset(); cam.follow(him.pos, FIXED_DT, physics, { autoYaw: behind(), passes: fx.passes, headroom: fx.headroom });
    camera.position.set(cam.position.x + cam.shake.x, cam.position.y + cam.shake.y, cam.position.z + cam.shake.z); camera.lookAt(cam.target.x + cam.shake.x, cam.target.y + cam.shake.y, cam.target.z + cam.shake.z);
    vfx.update(FIXED_DT, views, sim.time, sim.projectiles.map(p => p.view()), []); vfx.drawScreen(paper, W, H, sim.time, project);
    const draw = open as Arrow | null; // (set by the events of the step)
    if (draw) { if (views.some(a => a.id === her.id && a.telegraph === 'shoot')) watch(draw); else open = null; }
  }
  return { arrows, returns };
}

it('no arrow hits a player who had no sign of it in his picture during its whole draw', () => {
  const level = buildJourney(1), fx = effects(level), all: Arrow[] = [], rows: string[] = []; let returns = 0, played = 0;
  const archers = level.spawns.enemies.filter(e => e.class === 'archer');
  expect(archers.length).toBeGreaterThan(8);
  for (const spawn of archers) {
    if (!LONG && played === 2) break;
    const places = placesOf(level, spawn);
    if (!places.length || (!LONG && places.length < FROM.length)) { rows.push(`archer ${spawn.id}: not played, ${places.length} places in her line where she may draw`); continue; }
    played++; const mine: Arrow[] = [];
    SCREENS.forEach((screen, s) => places.forEach((place, k) => { const r = play(level, spawn, place, screen, fx, spawn.id * 1009 + k * 31 + s * 7 + 1); mine.push(...r.arrows); returns += r.returns; }));
    all.push(...mine);
    const hits = mine.filter(a => a.hit), least = hits.length ? hits.reduce((a, b) => b.signed < a.signed ? b : a) : null;
    rows.push(`archer ${spawn.id}: ${places.length} places (${places.map(p => dist3(p, spawn.pos).toFixed(0)).join(', ')} m), ${mine.length} arrows, ${hits.length} hits, ${hits.filter(a => a.dist > 30).length} from beyond 30 m; least sign before a hit ${least ? `${secs(least.signed)} s of ${secs(least.frames)} s (longest stretch ${secs(least.longest)} s)` : 'none (no hit)'}`);
  }
  for (const r of rows) console.log(`[sign] ${r}`);

  const hits = all.filter(a => a.hit), far = hits.filter(a => a.dist > 30), blind = hits.filter(a => a.signed === 0), short = hits.filter(a => a.signed < LEAST);
  const say = (a: Arrow) => `archer ${a.archer}, he from ${xyz(a.place)}, ${a.dist.toFixed(1)} m, ${a.screen}, at ${a.at.toFixed(1)} s: ${secs(a.signed)} s of sign in ${secs(a.frames)} s (longest ${secs(a.longest)}; glint ${secs(a.glint)}, mark ${secs(a.mark)}, herself ${secs(a.herself)}); as she drew: ${a.began}; as it left: ${a.doing}`;
  for (const s of SCREENS) {
    const on = hits.filter(a => a.screen === s.name), sum = (k: 'glint' | 'mark' | 'herself' | 'frames' | 'signed') => on.reduce((t, a) => t + a[k], 0), part = (k: 'glint' | 'mark' | 'herself' | 'signed') => `${(100 * sum(k) / Math.max(1, sum('frames'))).toFixed(1)} %`;
    console.log(`[sign] ${s.name}: ${all.filter(a => a.screen === s.name).length} arrows, ${on.length} hits; of the draws that hit, the frames with a sign ${part('signed')} (glint ${part('glint')}, mark ${part('mark')}, she herself ${part('herself')})`);
  }
  console.log(`[sign] in all: ${played} archers of ${archers.length}, ${all.length} arrows, ${hits.length} hits, ${far.length} from beyond 30 m; hits with no sign ${blind.length}, with less than 0.5 s of it ${short.length}; he was put back ${returns} times`);
  for (const a of short) console.log(`[sign] SHORT ${say(a)}; ${a.blind}`);

  // (after everything is printed)
  expect(blind.map(say), '1. arrows that hit him with no sign at any step of the draw').toEqual([]);
  expect(short.map(say), '2. arrows that hit him with less than 0.5 s of sign').toEqual([]);
  if (LONG) {
    expect(hits.length, '3. this proves nothing: too few arrows hit him').toBeGreaterThanOrEqual(100);
    expect(far.length, '3. this proves nothing for the 40 m bow: no hit from beyond 30 m').toBeGreaterThan(0);
  } else expect(all.length, 'the short form saw no arrow at all: it proves nothing').toBeGreaterThan(0);
}, 3_600_000);
