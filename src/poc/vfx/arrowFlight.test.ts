// Every arrow that hits him from beyond 20 m was told of without a break, from the start of her draw to the hit (the Lead): the glint on her bow, she
// herself near by, the mark, or the arrow itself in the picture. Real archers of the user's own map, their own shots, a real player, the game's chase
// camera (standing, looking away, turning while it flies). And it is a sign alone: the same fights without any drawing go the same, step for step.
import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { cameraPasses, ThirdPersonCamera } from '../../core/camera';
import type { GameEvents, GroundSampler } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { arena } from '../../mechanics/archer/testkit';
import { bowOf, OPEN } from '../../render/vfx/farSign';
import { InkVfx } from '../../render/vfx/index';
import { buildJourney } from '../../world/ascent/journey';

afterEach(() => vi.unstubAllGlobals());
const body = (p: Vec3) => box3(p.x - 0.3, p.y + 0.02, p.z - 0.3, p.x + 0.3, p.y + 1.7, p.z + 0.3);
it('from the first frame of her draw until the arrow is in him there is always a sign of it, on a wide screen and on an upright phone', { timeout: 900_000 }, () => {
  const paper = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => paper }) });
  const level = buildJourney(1), archers = level.spawns.enemies.filter(e => e.class === 'archer'), q = new T.Vector3(), v = new T.Vector3(); expect(archers.length).toBeGreaterThan(8);
  const n = { fights: 0, hits: 0, far: 0, frames: 0, byArrow: 0 }, bad: string[] = [], places: { e: (typeof archers)[number]; p: Vec3; d: number }[] = [];
  const ph = arena([], archers[0].pos, { level }).sim.physics;
  for (const e of archers) { let some = 0; for (let d = 41; d >= 21 && some < 3; d -= 6) for (let k = 0; k < 16; k++) { const a = (k + d / 9) * Math.PI / 8, x = e.pos.x + d * Math.sin(a), z = e.pos.z + d * Math.cos(a), y = ph.groundHeight(x, z, e.pos.y + 2).y, p = { x, y, z }; if (!Number.isFinite(y) || !ph.isFree(body(p)) || !ph.lineOfSight(bowOf({ pos: e.pos, height: 1.7, yaw: Math.atan2(x - e.pos.x, z - e.pos.z) } as never, { x: 0, y: 0, z: 0 }), { x, y: y + 1.1, z })) continue; places.push({ e, p, d }); some++; break; } }
  expect(places.length).toBeGreaterThan(20);
  for (const [w, h] of [[1280, 720], [390, 844]]) for (const [i, { e, p, d }] of places.entries()) {
    const play = (drawn: boolean) => {
      const toHer = Math.atan2(e.pos.x - p.x, e.pos.z - p.z), a = arena([{ ...e, pos: { ...e.pos }, yaw: toHer + Math.PI }], { ...p }, { level, playerYaw: toHer }), bus = a.sim.events, sums: number[] = [], turn = [Math.PI, 2.2, -2.2, Math.PI][i % 4], spin = i % 4 === 3 ? 1.6 : 0;
      const camera = new T.PerspectiveCamera(60, w / h, 0.1, 400), vfx = new InkVfx(), cam = new ThirdPersonCamera(); if (drawn) { vfx.attach(bus); vfx.init(new T.Scene(), camera); vfx.setLevel(level); vfx.setPhysics(a.sim.physics); vfx.setGroundSampler((() => ({ y: 0, normal: { x: 0, y: 1, z: 0 } })) as unknown as GroundSampler); }
      cam.snap(p, toHer + turn); a.alertAll(); let drawing = -1, silent = 0, frames = 0, from = 0, flying = -1, arrowOnly = 0;
      const signs = vfx as unknown as { farSigns: { x: number; y: number; z: number; share: number }[] }, project = (o: Vec3) => { q.set(o.x, o.y, o.z).project(camera); return { x: (q.x + 1) / 2 * w, y: (1 - q.y) / 2 * h, visible: q.z < 1, scale: 1 }; };
      if (drawn) { bus.on('enemyTelegraph', (t: GameEvents['enemyTelegraph']) => { if (t.kind === 'shoot' && flying < 0) { drawing = 1; silent = frames = arrowOnly = 0; } }); bus.on('throw', t => { if (t.kind === 'arrow') { flying = t.projectileId; from = Math.hypot(t.pos.x - a.player.pos.x, t.pos.y - a.player.pos.y - 1, t.pos.z - a.player.pos.z); } });
        bus.on('hit', t => { if (t.targetId !== a.player.id || t.kind !== 'enemyArrow') return; n.hits++; if (from > 20 && drawing > 0) { n.far++; n.frames += frames; n.byArrow += arrowOnly; if (silent) bad.push(`${w}x${h}, archer ${e.id}, he ${d} m off, turned ${turn.toFixed(1)}${spin ? ' and turning' : ''}: ${silent} of ${frames} frames silent, shot from ${from.toFixed(1)} m`); } }); }
      let yaw = toHer + turn; a.setCamera(yaw); a.run(7, undefined, () => { a.setCamera(yaw += spin * FIXED_DT);
        let s = 2166136261; for (const o of a.sim.actors) for (const c of [o.pos.x, o.pos.y, o.pos.z]) s = Math.imul(s ^ (Math.round(c * 1e4) | 0), 16777619) >>> 0; sums.push(s); if (!a.player.alive()) return true; if (!drawn) return;
        cam.yaw = yaw; cam.follow(a.player.pos, FIXED_DT, a.sim.physics, { passes: cameraPasses }); camera.position.set(cam.position.x, cam.position.y, cam.position.z); camera.lookAt(cam.target.x, cam.target.y, cam.target.z); camera.updateMatrixWorld(true);
        const views = a.sim.actors.map(o => o.view()), shots = a.sim.projectiles.map(o => o.view()); vfx.update(FIXED_DT, views, a.sim.time, shots); vfx.drawScreen(paper as unknown as CanvasRenderingContext2D, w, h, a.sim.time, project as never);
        const arrow = shots.find(o => o.id === flying && !o.stuck); if (flying >= 0 && !arrow) { flying = -1; drawing = -1; } const her = views.find(o => o.id === e.id); if (drawing < 0 || !her) return; if (flying < 0 && !her.telegraph) { drawing = -1; return; }
        const framed = (o: Vec3) => { v.set(o.x, o.y, o.z).project(camera); return v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; }, sees = (o: Vec3) => framed(o) && a.sim.physics.lineOfSight(cam.position, o), bow = bowOf(her, { x: 0, y: 0, z: 0 }), depth = -q.set(bow.x, bow.y, bow.z).applyMatrix4(camera.matrixWorldInverse).z;
        const glint = signs.farSigns.some(o => framed(o) && o.share > 0.45 * OPEN), herself = depth <= 18 && [bow, { ...her.pos, y: her.pos.y + 1.02 }].some(sees), mark = vfx.offscreen.marks.slice(0, vfx.offscreen.shown).some(m => m.alpha > 0.1 && m.x > 0 && m.x < w && m.y > 0 && m.y < h), itself = !!arrow && sees(arrow.pos); frames++;
        if (!glint && !herself && !mark && !itself) silent++; else if (flying >= 0 && !glint && !herself) arrowOnly++;
      }); return sums;
    };
    const seen = play(true); n.fights++; if (w > h) expect(seen, `archer ${e.id}, ${d} m: drawing changes nothing in the fight`).toEqual(play(false));
  }
  console.log(`arrows' flight: ${n.fights} fights at ${places.length} places round ${archers.length} archers, ${n.hits} hits, ${n.far} of them from beyond 20 m; ${n.frames} frames from draw to hit, in ${n.byArrow} of them the arrow or its mark alone told of it; hits with a silent frame ${bad.length}`);
  expect(n.far).toBeGreaterThan(30); expect(n.byArrow).toBeGreaterThan(300); expect(bad.slice(0, 8), `${bad.length} of ${n.far} hits`).toEqual([]);
});
