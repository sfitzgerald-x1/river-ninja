import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type CharacterView, type GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { InkCharacterRenderer } from './index';
import { model, joints } from './model';
import { smoothstep } from '../../core/math';
import type { Rig } from './pose';
import { Robe } from './robe';

const scene = new T.Scene();
const renderer = new InkCharacterRenderer();
const actors = (renderer as unknown as { actors: Map<number, { rig: Rig; root: T.Group }> }).actors;
const mage = (): CharacterView => ({
  id: 81,
  kind: 'ninja',
  ninjaClass: 'sorcerer',
  pos: { x: 0, y: 0, z: 0 },
  vel: { x: 0, y: 0, z: 0 },
  yaw: 0,
  anim: 'idle',
  animTime: 0,
  animProgress: 0,
  comboIndex: 0,
  charge: 0,
  grounded: true,
  wallNormal: null,
  climbDir: null,
  height: 1.7,
  hp: 4,
  maxHp: 4,
  invulnerable: false,
  hitFlash: 0,
  awareness: 'unaware',
  hidden: false,
  aim: null,
  targetId: null,
});
const point = (joint: T.Object3D) => new T.Vector3().setFromMatrixPosition(joint.matrixWorld);
// Sample exactly the bind weights and offsets sent to both ink passes, not
// just the simulated guide seams. The outer panel corners overhang the lining.
function clothPoint(g: T.BufferGeometry, rig: Rig, index: number, out: T.Vector3, scratch: T.Vector3, torso?: T.Line3) {
  const { position, swatch, weave } = g.attributes;
  const offsets = rig.sorcerer!.robe.offsets;
  const depth = weave.getW(index),
    row = Math.min(3, Math.floor(depth));
  const a = weave.getX(index) + row,
    b = weave.getY(index) + row,
    u = weave.getZ(index),
    t = depth - row;
  out.fromBufferAttribute(position, index);
  const belt = smoothstep(0.08, 0.69, -out.y);
  if (depth)
    out
      .addScaledVector(offsets[a], (1 - u) * (1 - t))
      .addScaledVector(offsets[a + 1], (1 - u) * t)
      .addScaledVector(offsets[b], u * (1 - t))
      .addScaledVector(offsets[b + 1], u * t);
  const joint = joints[swatch.getX(index)];
  const socket = rig.parts[joint].matrixWorld;
  if (joint !== 'topString') {
    out.applyMatrix4(socket);
    if (depth && torso) {
      torso.closestPointToPoint(out, true, scratch);
      scratch.subVectors(out, scratch);
      out.addScaledVector(scratch, Math.max(0, 0.155 / Math.max(0.001, scratch.length()) - 1));
    }
    return out;
  }
  scratch.copy(out).applyMatrix4(socket);
  out.applyMatrix4(rig.parts.hips.matrixWorld).lerp(scratch, belt);
  const plane = rig.sorcerer!.robe.staffPlane;
  scratch.set(plane.x, plane.y, plane.z);
  return out.addScaledVector(scratch, -Math.min(0, out.dot(scratch) + plane.w));
}
let time = 0;
function settle(v: CharacterView) {
  for (let i = 0; i < 30; i++) {
    v.animTime = (i + 1) * FIXED_DT;
    v.animProgress = (i + 1) / 60;
    renderer.sync([v], FIXED_DT, (time += FIXED_DT));
  }
  return actors.get(v.id)!.rig;
}
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  renderer.init(scene);
  await renderer.ready;
});
afterAll(() => {
  renderer.dispose();
  vi.restoreAllMocks();
});

describe('Sorcerer', () => {
  it('releases the right palm for the fan and raises the left crook for the ring, without doubling altitude', () => {
    const v: CharacterView = {
      ...mage(),
      anim: 'cast',
      grounded: false,
      castPhase: 'release',
      castPattern: 'fan',
      castT: 0.9,
      pos: { x: 18, y: 2.5, z: -36 },
      yaw: 1.45,
    };
    const rig = settle(v);
    const palm = scene.userData.sorcererPalms.get(v.id);
    const expected = new T.Vector3(0, 0.032, 0.067)
      .applyMatrix4(rig.parts.sword.matrixWorld)
      .applyAxisAngle(new T.Vector3(0, 1, 0), v.yaw)
      .add(v.pos);
    expect(palm.distanceTo(expected)).toBeLessThan(0.0001);
    expect(point(rig.parts.sword).y - point(rig.parts.offhand).y).toBeGreaterThan(0.12);
    expect(point(rig.parts.hood).y).toBeLessThan(1.85);
    renderer.sync([v], 0, time);
    expect(palm.distanceTo(expected)).toBeLessThan(0.0001);
    v.castPattern = 'ring';
    settle(v);
    expect(point(rig.parts.offhand).y - point(rig.parts.sword).y).toBeGreaterThan(0.22);
    expect(point(rig.parts.bow).distanceTo(point(rig.parts.offhand))).toBeLessThan(0.0001);
  });
  it.each(['fan', 'ring'] as const)('plants and raises the %s with both hands, including a held glide and a hit', (castPattern) => {
    const v: CharacterView = {
      ...mage(), anim: 'levitate', grounded: false, castPhase: 'charge', castPattern, castT: 0,
      pos: { x: 18, y: 3, z: -36 }, yaw: 1.45,
    };
    const rig = settle(v);
    const { hood, hips, offhand, sword, bow } = rig.parts;
    const { root } = actors.get(v.id)!;
    const glow = (root.children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms.charge;
    const socket = () => new T.Vector3(0.03, 0.62, 0).applyMatrix4(bow.matrixWorld);
    const sample = (t: number, dt = FIXED_DT) => {
      v.castT = t;
      v.telegraph = t > 0.56 ? 'fire' : undefined;
      v.animTime += dt;
      renderer.sync([v], dt, (time += dt));
      const tip = socket();
      const published = scene.userData.sorcererTips.get(v.id);
      expect(tip.clone().applyQuaternion(root.quaternion).add(v.pos).distanceTo(published)).toBeLessThan(1e-5);
      expect(point(bow).distanceTo(point(offhand))).toBeLessThan(1e-5);
      const lower = point(sword).applyMatrix4(bow.matrixWorld.clone().invert());
      expect(Math.hypot(lower.x, lower.z)).toBeLessThan(1e-5);
      expect(lower.y).toBeLessThan(-0.24);
      expect(lower.y).toBeGreaterThan(-1.1);
      expect(root.position.y).toBe(3);
      expect(point(hood).y - point(hips).y).toBeGreaterThan(0.52);
      return tip;
    };
    const planted = sample(0);
    for (let i = 1; i < 75; i++) sample(i / 150);
    const half = sample(0.5);
    // Keep the two distinct lifts above the wrist's natural breathing arc.
    expect(half.y).toBeGreaterThan(planted.y + 0.07);
    v.vel.x = 3;
    for (let i = 0; i < 35; i++) {
      v.pos.x += v.vel.x * FIXED_DT;
      sample(0.5);
      expect(glow.value).toBe(0.5);
    }
    v.vel.x = 0;
    for (let i = 76; i < 138; i++) sample(i / 150);
    const ready = sample(0.92);
    const brow = point(hood).y;
    for (let i = 139; i < 150; i++) sample(i / 150);
    const full = sample(1);
    expect(point(hood).y).toBeGreaterThan(brow + 0.1);
    expect(full.y).toBeGreaterThan(ready.y + 0.095);
    expect(full.y).toBeGreaterThan(half.y + 0.14);
    expect(full.y).toBeGreaterThan(planted.y + 0.25);
    expect(glow.value).toBe(1);
    expect(sample(1, 0).distanceTo(full)).toBeLessThan(1e-5);
    v.anim = 'hurt';
    v.animProgress = 0;
    expect(sample(0.84).distanceTo(full)).toBeLessThan(0.1);
    for (let i = 1; i <= 4; i++) {
      v.animProgress = i / 16;
      sample(0.84);
    }
    const hit = sample(0.84);
    expect(hit.y).toBeLessThan(full.y - 0.18);
    for (let i = 5; i <= 16; i++) {
      v.animProgress = i / 16;
      sample(0.84);
    }
    expect(sample(0.84).y).toBeGreaterThan(hit.y + 0.12);
    v.anim = 'stagger';
    v.castPhase = v.castT = v.telegraph = undefined;
    settle(v);
    expect(glow.value).toBe(0);
    expect(point(sword).distanceTo(point(offhand))).toBeGreaterThan(0.85);
  });
  it('leaves a clear flame pocket above a continuous two-hand grip', () => {
    const g = model('ninja', 'sorcerer');
    const { position, swatch } = g.attributes;
    const index = g.index!, bow = joints.indexOf('bow');
    const face = new T.Triangle(), closest = new T.Vector3();
    const clearance = (p: T.Vector3) => {
      let distance = Infinity;
      for (let i = 0; i < index.count; i += 3) {
        if (swatch.getX(index.getX(i)) !== bow) continue;
        face.a.fromBufferAttribute(position, index.getX(i));
        face.b.fromBufferAttribute(position, index.getX(i + 1));
        face.c.fromBufferAttribute(position, index.getX(i + 2));
        distance = Math.min(distance, face.closestPointToPoint(p, closest).distanceTo(p));
      }
      return distance;
    };
    // Check the faces, not just the vertices: a blade could span the socket.
    const fire = clearance(new T.Vector3(0.03, 0.62, 0));
    expect(fire).toBeGreaterThan(0.06);
    expect(fire).toBeLessThan(0.12);
    for (let i = 0; i <= 18; i++) {
      const radius = clearance(new T.Vector3(0, -0.05 * i, 0));
      expect(radius).toBeGreaterThan(0.02);
      expect(radius).toBeLessThan(0.03);
    }
    g.dispose();
  });
  it('banks away, reels further on a hard hit, then falls from flight without resurrecting', () => {
    const v = mage();
    v.anim = 'levitate';
    v.grounded = false;
    v.pos.y = 6.3;
    const rig = settle(v),
      hood = rig.parts.hood;
    const atRest = point(hood);
    v.vel.z = -5;
    settle(v);
    const retreat = point(hood);
    expect(retreat.z).toBeLessThan(atRest.z - 0.06);
    v.anim = 'hurt';
    settle(v);
    const hit = point(hood);
    expect(hit.distanceTo(retreat)).toBeGreaterThan(0.25);
    v.anim = 'stagger';
    settle(v);
    expect(point(hood).distanceTo(retreat)).toBeGreaterThan(hit.distanceTo(retreat) + 0.12);
    v.anim = 'dead';
    v.hp = 0;
    settle(v);
    expect(point(hood).y).toBeLessThan(point(rig.parts.hips).y);
    expect(actors.get(v.id)!.root.position.y).toBe(6.3);
    v.pos.y = 0;
    v.grounded = true;
    renderer.sync([v], FIXED_DT, (time += FIXED_DT));
    expect(point(hood).y).toBeLessThan(0.4);
  });
  it('keeps the shaft clear of the open coat through stride, rise, release and shuriken hits', () => {
    const v = mage(),
      rig = settle(v);
    const geometry = (actors.get(v.id)!.root.children[0] as T.Mesh).geometry;
    const { position, swatch } = geometry.attributes;
    const hem = joints.indexOf('topString'),
      corners = [];
    for (let i = 0; i < position.count; i++) if (swatch.getX(i) === hem) corners.push(i);
    const { bow } = rig.parts;
    const p = new T.Vector3(),
      q = new T.Vector3(),
      inv = new T.Matrix4();
    let clearance = Infinity,
      low = Infinity,
      wave = 0;
    for (const anim of ['walk', 'levitate', 'cast', 'hurt', 'stagger'] as const) {
      v.anim = anim;
      v.grounded = anim === 'walk';
      v.vel.z = anim === 'walk' ? 1.8 : 0;
      v.castPattern = 'ring';
      v.castT = 1;
      v.castPhase = anim === 'levitate' ? 'charge' : anim === 'cast' ? 'release' : undefined;
      for (let i = 1; i <= 30; i++) {
        v.animProgress = i / 30;
        v.animTime = i * FIXED_DT;
        renderer.sync([v], FIXED_DT, (time += FIXED_DT));
        expect(point(bow).distanceTo(point(rig.parts.offhand))).toBeLessThan(0.0001);
        inv.copy(bow.matrixWorld).invert();
        for (const index of corners) {
          clothPoint(geometry, rig, index, p, q);
          if (anim === 'walk') low = Math.min(low, p.y);
          if (anim === 'levitate') wave = Math.max(wave, Math.abs(p.x));
          p.applyMatrix4(inv);
          if (p.y >= -1.13 && p.y <= 0) clearance = Math.min(clearance, Math.hypot(p.x, p.z));
        }
      }
    }
    expect(low).toBeGreaterThan(0);
    expect(low).toBeLessThan(0.14);
    expect(wave).toBeGreaterThan(0.45);
    expect(clearance).toBeGreaterThan(0.065); // shaft radius + crooked centreline + ink
  });
  it('unfolds behind a glide, hangs heavily at rest and keeps both charge patterns clear', () => {
    const v = mage();
    v.grounded = false;
    v.anim = 'levitate';
    const rig = settle(v);
    const { hips, bow, thighL, thighR, shinL, shinR, bootL, bootR } = rig.parts;
    const g = (actors.get(v.id)!.root.children[0] as T.Mesh).geometry;
    const { swatch, position } = g.attributes;
    const hem = joints.indexOf('topString');
    const cloth = Array.from({ length: position.count }, (_, i) => i).filter((i) => swatch.getX(i) === hem);
    const p = new T.Vector3(), q = new T.Vector3(), near = new T.Vector3();
    let thigh = Infinity, shin = Infinity, tip = Infinity;
    const sample = () => {
      const centre = point(hips), flame = new T.Vector3(0.03, 0.62, 0).applyMatrix4(bow.matrixWorld);
      const legs = [
        new T.Line3(point(thighL), point(shinL)),
        new T.Line3(point(thighR), point(shinR)),
        new T.Line3(point(shinL), point(bootL)),
        new T.Line3(point(shinR), point(bootR)),
      ];
      let trail = 0, drop = 0;
      for (const i of cloth) {
        clothPoint(g, rig, i, p, q);
        trail = Math.max(trail, centre.z - p.z);
        drop = Math.max(drop, centre.y - p.y);
        tip = Math.min(tip, p.distanceTo(flame));
        if (v.castPhase && position.getY(i) < -0.1) {
          for (let j = 0; j < legs.length; j++) {
            const d = legs[j].closestPointToPoint(p, true, near).distanceTo(p);
            if (j < 2) thigh = Math.min(thigh, d);
            else shin = Math.min(shin, d);
          }
        }
      }
      return { trail, drop };
    };
    const rest = sample();
    v.vel.z = 6;
    settle(v);
    const glide = sample();
    for (const pattern of ['fan', 'ring'] as const) {
      v.castPattern = pattern;
      v.castPhase = 'charge';
      for (let i = 0; i <= 90; i++) {
        v.castT = i / 90;
        v.telegraph = i > 50 ? 'fire' : undefined;
        v.vel.z = i < 30 ? 6 : i < 60 ? -8 : 0;
        v.vel.x = i < 60 ? (pattern === 'fan' ? 3 : -3) : 0;
        v.animTime += FIXED_DT;
        renderer.sync([v], FIXED_DT, (time += FIXED_DT));
        sample();
      }
    }
    const measurements = JSON.stringify({ rest, glide, tip, thigh, shin });
    expect(glide.trail, measurements).toBeGreaterThan(1.1);
    expect(rest.trail, measurements).toBeLessThan(0.65);
    expect(rest.drop, measurements).toBeGreaterThan(glide.drop + 0.08);
    expect(tip, measurements).toBeGreaterThan(0.45);
    expect(thigh, measurements).toBeGreaterThan(0.125);
    expect(shin, measurements).toBeGreaterThan(0.083);
  });
  it('keeps all seam links inextensible and clear of the legs and spell hand through flight and death', () => {
    const v = mage();
    v.anim = 'levitate';
    v.grounded = false;
    v.pos.y = 4.7;
    const rig = settle(v),
      { robe } = rig.sorcerer!;
    const [fill, line] = actors.get(v.id)!.root.children as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[];
    expect(fill.material.uniforms.pleat.value).toBe(robe.offsets);
    expect(line.material.uniforms.pleat.value).toBe(robe.offsets);
    const { weave } = fill.geometry.attributes;
    const cloth = Array.from({ length: weave.count }, (_, i) => i).filter((i) => weave.getW(i) > 0);
    const p = new T.Vector3(),
      other = new T.Vector3(),
      near = new T.Vector3();
    const torso = new T.Line3();
    const legs = [new T.Line3(), new T.Line3(), new T.Line3(), new T.Line3()];
    let error = 0,
      ribs = Infinity,
      clearance = Infinity,
      closest = Infinity;
    for (let n = 0; n < 240; n++) {
      const dt = n % 4 ? FIXED_DT : 1 / 25;
      v.vel.x = n < 30 ? 2.4 : n < 55 ? 11 : n < 70 ? -18 : 0;
      v.vel.z = n < 45 ? 3 : n < 70 ? -5 : 0;
      v.vel.y = n < 15 ? 7 : n < 30 ? -5 : n >= 215 ? -8 : 0;
      v.pos.x += dt * v.vel.x;
      v.pos.y += dt * v.vel.y;
      v.pos.z += dt * v.vel.z;
      if (n >= 32 && n < 60) v.yaw += dt * 6;
      if (n >= 90 && n < 210) {
        v.castPattern = n < 150 ? 'fan' : 'ring';
        const f = (n - 90) % 60;
        v.anim = f >= 45 ? 'cast' : 'levitate';
        v.castPhase = f >= 45 ? 'release' : 'charge';
        v.castT = v.animProgress = f >= 45 ? (f - 45) / 15 : f / 45;
      } else v.castPhase = undefined;
      if (n === 215) {
        v.anim = 'dead';
        v.animTime = 0;
        v.hp = 0;
      }
      v.animTime += dt;
      renderer.sync([v], dt, (time += dt));
      for (const seam of robe.seams) {
        for (let i = 1; i < seam.points.length; i++) {
          const l = seam.points[i].distanceTo(seam.points[i - 1]);
          error = Math.max(error, Math.abs(l - seam.length / 4));
        }
      }
      legs[0].set(point(rig.parts.shinR), point(rig.parts.bootR));
      legs[1].set(point(rig.parts.shinL), point(rig.parts.bootL));
      legs[2].set(point(rig.parts.thighR), legs[0].start);
      legs[3].set(point(rig.parts.thighL), legs[1].start);
      torso.set(point(rig.parts.hips), point(rig.parts.neck));
      const palm = point(rig.parts.sword);
      const flame = new T.Vector3(0, 0.032, 0.067).applyMatrix4(rig.parts.sword.matrixWorld);
      for (const index of cloth) {
        clothPoint(fill.geometry, rig, index, p, other, torso);
        if (v.castPhase) clearance = Math.min(clearance, p.distanceTo(palm), p.distanceTo(flame));
        let distance = Infinity;
        for (const leg of legs) distance = Math.min(distance, leg.closestPointToPoint(p, true, near).distanceTo(p));
        closest = Math.min(closest, distance);
        ribs = Math.min(ribs, torso.closestPointToPoint(p, true, near).distanceTo(p));
      }
    }
    expect(closest).toBeGreaterThan(0.045);
    expect(error).toBeLessThan(1e-6);
    expect(clearance).toBeGreaterThan(0.08);
    expect(ribs).toBeGreaterThan(0.1);
  });
  it.each([25, 60, 144])('trails travel, swings on braking and catches the air in a descent at %i Hz', (hz) => {
    const dt = 1 / hz,
      v = mage(),
      still = new Robe(),
      moving = new Robe();
    v.grounded = false;
    const tip = (r: Robe, i: number) => r.seams[i].points[4];
    const back = (r: Robe) => tip(r, 6);
    const sleeve = (r: Robe) => tip(r, 12);
    const frame = (i: number, z: number, y: number) => {
      still.advance(v, dt, i * dt, 1, 0);
      v.vel.z = z;
      v.vel.y = y;
      moving.advance(v, dt, i * dt, 1, 0);
      v.vel.z = v.vel.y = 0;
    };
    for (let i = 0; i < hz; i++) frame(i, i < hz / 4 ? 0 : 6, 0);
    expect(back(moving).z).toBeLessThan(back(still).z - 0.18);
    expect(sleeve(moving).z).toBeLessThan(sleeve(still).z - 0.04);
    frame(hz, 0, 0);
    expect(back(moving).z).toBeLessThan(back(still).z - 0.1);
    for (let i = hz + 1; i < 2 * hz; i++) frame(i, 0, 0);
    expect(back(moving).distanceTo(back(still))).toBeLessThan(0.02);
    for (let i = 2 * hz; i < 3 * hz; i++) frame(i, 0, -5);
    expect(back(moving).y).toBeGreaterThan(back(still).y + 0.09);
  });
  it('keeps the hovering train alive but drops old momentum after a time jump or death', () => {
    const v = mage();
    v.grounded = false;
    v.anim = 'levitate';
    const { robe } = settle(v).sorcerer!;
    const sample = () => robe.offsets.flatMap((o) => o.toArray());
    const rest = sample();
    settle(v);
    expect(sample()).not.toEqual(rest);
    const resetPose = () => robe.advance(v, 0.5, 2, 0.8, 0);
    resetPose();
    const onReturn = sample();
    v.vel.z = 18;
    settle(v);
    expect(sample()).not.toEqual(onReturn);
    v.vel.z = 0;
    resetPose();
    expect(sample()).toEqual(onReturn);
    v.anim = 'dead';
    v.hp = 0;
    settle(v);
    v.hp = 4;
    v.anim = 'levitate';
    robe.advance(v, FIXED_DT, 2, 0.8, 0);
    expect(sample()).toEqual(onReturn);
  });
  it('rests out of range, wakes with fresh seams and drops an old run on respawn', () => {
    const bus = new EventBus<GameEvents>();
    renderer.attach(bus);
    const v = mage(),
      player = { ...mage(), kind: 'player' as const, id: 1, ninjaClass: undefined };
    v.grounded = false;
    v.anim = 'levitate';
    const sync = (range: number, dt = FIXED_DT) => {
      player.pos.z = range;
      renderer.sync([player, v], dt, (time += dt));
    };
    sync(10);
    const { rig, root } = actors.get(v.id)!,
      robe = rig.sorcerer!.robe;
    const sample = () => robe.offsets.flatMap((o) => o.toArray());
    const first = sample();
    v.vel.x = 18;
    for (let i = 0; i < 20; i++) sync(340);
    expect(root.visible).toBe(false);
    expect(sample()).toEqual(first);
    sync(310);
    expect(root.visible).toBe(false);
    expect(sample()).not.toEqual(first);
    sync(299);
    expect(root.visible).toBe(true);
    const a = sample();
    sync(299, 0);
    expect(sample()).toEqual(a);
    v.castPhase = 'charge';
    sync(340);
    expect(root.visible).toBe(true);
    v.castPhase = undefined;
    player.targetId = v.id;
    sync(340);
    expect(root.visible).toBe(true);
    const hero = actors.get(player.id);
    bus.emit('playerRespawn', { pos: player.pos });
    expect(actors.get(player.id)).toBe(hero);
    expect(root.parent).toBeNull();
    expect(scene.userData.sorcererPalms.size).toBe(0);
    expect(scene.userData.sorcererTips.size).toBe(0);
    sync(10);
    expect(actors.get(v.id)!.rig).not.toBe(rig);
  });
  it('retires effect sockets on hiding, death and despawn; no orphan staff on execution', () => {
    const v = mage(),
      rig = settle(v);
    const palms = scene.userData.sorcererPalms;
    const tips = scene.userData.sorcererTips;
    expect(tips.size).toBe(1);
    v.anim = 'sit';
    settle(v);
    expect(tips.size).toBe(0);
    v.anim = 'idle';
    v.hidden = true;
    renderer.sync([v], 0, time);
    expect(palms.size).toBe(0);
    expect(tips.size).toBe(0);
    v.hidden = false;
    v.hp = 0;
    v.anim = 'assassinated';
    settle(v);
    expect(palms.size).toBe(0);
    expect(tips.size).toBe(0);
    expect(rig.parts.bow.matrixWorld.determinant()).toBe(0);
    v.anim = 'dead';
    settle(v);
    expect(palms.size).toBe(0);
    expect(tips.size).toBe(0);
    settle(mage());
    expect(palms.size).toBe(1);
    renderer.sync([], 0, time);
    expect(palms.size).toBe(0);
    expect(tips.size).toBe(0);
  });
  it('keeps the collar, coat and staff in the same two passes at 25 and 40 m', () => {
    const player: CharacterView = { ...mage(), id: 1, kind: 'player', ninjaClass: undefined };
    const casters = [25, 40, -25, -40].map((z, i) => ({ ...mage(), id: 81 + i, pos: { x: 0, y: 0, z } }));
    renderer.sync([player, ...casters], FIXED_DT, (time += FIXED_DT));
    const shared = (actors.get(81)!.root.children[0] as T.Mesh).geometry;
    for (const caster of casters) {
      const { root } = actors.get(caster.id)!;
      expect(root.visible).toBe(true);
      expect(root.children).toHaveLength(2);
      for (const mesh of root.children as T.Mesh[]) {
        expect(mesh.visible).toBe(true);
        expect(mesh).not.toBeInstanceOf(T.SkinnedMesh);
        expect(mesh.geometry).toBe(shared);
      }
      expect(scene.userData.sorcererTips.has(caster.id)).toBe(true);
    }
    const { swatch } = shared.attributes;
    const violet = new Set<number>();
    for (let i = 0; i < swatch.count; ++i) {
      if (swatch.getY(i) === 61) violet.add(swatch.getX(i));
    }
    expect(violet.has(joints.indexOf('chest'))).toBe(true);
    expect(violet.has(joints.indexOf('topString'))).toBe(true);
    // The previous ochre figure used 7,420 triangles per pass at this range.
    expect(shared.index!.count / 3).toBeLessThanOrEqual(7420);
  });
});
