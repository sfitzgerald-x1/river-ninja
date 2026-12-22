import * as T from 'three';
import { expect, it } from 'vitest';
import { BODY_SIZE } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world';
import type { Vec3 } from '../../core/math';
import { Waymarks } from './waymarks';

// From unweathered main (69a8a152): SHA-256 of each emitted position and
// index buffer, bottom to top. Only the footing follows seed-specific soil.
const protectedMeshes = [
  ['brim 1', 'YMknnJHwdXd/6hkZ4MHECmdl4JnJ6PVb3hYDF2soRco=', 'TDjW6ief8N/i178HMsL10SGTH1UqLYhucbhOB67sDG4='],
  ['brim 2', 'sGLKv21pObk1nfVywJtIm18mIQothfa8Br2ucnIn1hA=', 'b2eJhgkBGgiq3Z0Woc/oDZ2ytfoQ9aDLuoQIjs/saXo='],
  ['brim 3', 'pmrnffcSM0OVBxn6ylkn7zdK5ydvd33lU4PiFiYdxms=', 'UniIVUmHOoipsdH/tNDD5nHG72eInKi7GIg/jlsRe3k='],
  ['brim 4', '6hii6IKutJ+hZWb9KZ0IqzunnosQNcA1Hhd57+vy1bY=', 'XGmTGAA8HQ83lgcRw5wKyyVlpPlmZtHNBlQh2m9p4zg='],
  ['brim 5', 'jdundWl7j+aAzcx1KKiuw7SbWFHx/E5nrUbC+2qA+A0=', 't0pJotdsU0CykI0Gnk58AfurRpba0cHQmukKoOwShgw='],
  ['cap', 'tLV93UddKM/9K8+fAnPSk2OXw41nNQyHGja/r/UWQ0Y=', 'WzfwIZTMeaxPMTXXO5uqEh+umlNksHUmA2wwHQA5mVs='],
];

async function digest(array: T.TypedArray) {
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  const hash = await crypto.subtle.digest('SHA-256', bytes.slice());
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

it.each([1, 42])('walks the player to every garden pagoda screen on Journey %i', async seed => {
  const level = buildJourney(seed), physics = new PhysicsWorld(level);
  const pieces = level.solids.filter(s => s.tag === 'pagoda');
  const walls = pieces.filter(s => s.material === 'wood').sort((a, b) => a.box.min.y - b.box.min.y);
  const tower = walls[0];
  // Torn paper and gaps must tile the four original planes exactly once.
  // A second layer of dark cards would double-count area and flicker.
  const screens = new Waymarks(true), triangle = new T.Triangle();
  let added = 0;
  for (const [tier, wall] of walls.entries()) {
    screens.solid(wall, physics.terrain);
    const g = screens.geometry(), index = g.index!, p = g.attributes.position;
    const { min, max } = wall.box;
    const w = max.x - min.x, h = max.y - min.y, d = max.z - min.z;
    let area = 0;
    for (let i = 0; i < index.count; i += 3) {
      triangle.setFromAttributeAndIndices(p, index.getX(i), index.getX(i + 1), index.getX(i + 2));
      area += triangle.getArea();
    }
    expect(area).toBeCloseTo(2 * (w + d) * h, 2);
    // Original: two bands per face and 14 panels per bay. The lowest
    // storey has six bays on its wide sides and four on its ends.
    const extra = index.count / 3 - 2 * (8 + 14 * (tier === 0 ? 20 : 16));
    if (tier === 0) expect(extra).toBe(0);
    else expect(extra).toBeGreaterThan(0);
    added += extra;
    g.dispose();
  }
  expect(added).toBeLessThanOrEqual(5500);
  const landmark = level.decor.find(d => d.kind === 'pagoda' && d.tag === 'landmark')!;
  // Rays test coverage but cannot rule out a widened overhang. Isolate each
  // piece so reindexing an upper screen cannot change a brim's fingerprint.
  // Place the landmark at a fixed Z before Float32 rounding: a longer Journey
  // can translate the whole garden without changing any local geometry.
  const local = (v: Vec3) => ({ ...v, z: v.z - landmark.pos.z + 20 });
  const roofs = pieces.filter(s => s.material === 'roof').sort((a, b) => a.box.min.y - b.box.min.y);
  const ground = ['ground floor', seed === 1 ? 'zymfFmcT/eXs0dvWNtgjfV+FF2IhC2E7dG50ngn5TGg=' :
    'VuQQd339MCfFEldlnQvnCz4hPXB2NB3/jzNd2iG7iIk=', 'iNnzulsnIP/exBSqMahnbkaOUME8zrGOZRK4EoSyxSU='];
  expect(roofs).toHaveLength(protectedMeshes.length);
  for (const [i, s] of [...roofs, tower].entries()) {
    const [name, positions, indices] = protectedMeshes[i] ?? ground;
    const piece = new Waymarks(true);
    piece.solid({ ...s, box: { min: local(s.box.min), max: local(s.box.max) } }, physics.terrain);
    const mesh = piece.geometry();
    try {
      expect(await digest(mesh.attributes.position.array), `${name} positions`).toBe(positions);
      expect(await digest(mesh.index!.array), `${name} indices`).toBe(indices);
    } finally {
      mesh.dispose();
    }
  }
  // Include both emitters: the old axis-aligned box was hidden inside a
  // second, rotated facade that the player could walk straight through.
  const forms = new Waymarks(true);
  for (const s of pieces) forms.solid(s, physics.terrain);
  forms.decor(landmark, physics.terrain);
  const facade = new T.Mesh(forms.geometry(), new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const { min, max } = tower.box;
  const bridge = level.solids.find(s => s.tag === 'bridge' && s.box.min.x < min.x &&
    s.box.max.x > min.x && s.box.min.z > max.z && s.box.min.z < max.z + 4);
  try {
    for (const axis of ['z', 'x'] as const) for (const sign of [1, -1]) {
      const along = axis === 'x' ? 'z' : 'x', face = sign > 0 ? min[axis] : max[axis];
      for (const f of [.5, .005, .15, .31, .46, .69, .85, .995]) {
        const pos = { x: 0, y: 0, z: 0 }, vel = { ...pos };
        // Start on the clear apron: seed 42 has a rock 6.3 m south of the screen.
        pos[axis] = face - sign * 4;
        pos[along] = min[along] + f * (max[along] - min[along]);
        pos.y = physics.terrainHeight(pos.x, pos.z);
        // The west face now overhangs the moat. Probe at garden height
        // on first contact, before the body falls below the screen.
        const west = bridge && axis === 'x' && sign === 1;
        if (west) {
          pos.x = face - .8;
          pos.y = bridge.box.max.y;
        } else if (bridge && axis === 'z' && f === .005) {
          // Keep off the stair and drawbridge at the two west corners.
          pos.x = bridge.box.max.x + BODY_SIZE.player.radius + .05;
          pos.y = physics.terrainHeight(pos.x, pos.z);
        }
        const body = { pos, vel, ...BODY_SIZE.player };
        const ray = new T.Raycaster();
        ray.ray.direction.set(0, 0, 0)[axis] = sign;
        ray.ray.origin.copy(pos);
        for (let tick = 0; tick < 120; tick++) {
          vel[axis] = sign * 4;
          vel.y = -1;
          const contact = physics.moveAndCollide(body, 1 / 60);
          if (west && contact.walls.some(w => w.solid === tower)) break;
        }
        const stop = pos[axis] + sign * body.radius;
        // Physics leaves a 1 mm skin between the body and its blocker.
        expect(Math.abs(stop - face)).toBeLessThan(.0011);
        for (let i = 1; i <= 34; i++) {
          ray.ray.origin.y = pos.y + body.height * i / 34;
          const hit = ray.intersectObject(facade, false)[0];
          expect(hit?.point[axis], `face ${axis}=${face}, ${along}=${pos[along]}, row ${i}`).toBeCloseTo(face, 4);
        }
      }
    }
    // The widened, axis-aligned world fixture must keep all five storeys
    // and all six landing planes (the previous rotated one had no ledges).
    expect(landmark.yaw).toBe(0);
    expect(pieces.filter(s => s.material === 'roof')).toHaveLength(6);
    expect(pieces.filter(s => s.material === 'wood')).toHaveLength(5);
    // Sample the outer tile ring and all four corners of every ledge,
    // including the cap. The upper storey's walls are inset from this ring.
    const ray = new T.Raycaster();
    ray.ray.direction.set(0, -1, 0);
    for (const { box: { min: a, max: b }, material } of pieces) {
      if (material !== 'roof') continue;
      for (const axis of ['x', 'z'] as const) for (const side of [a, b]) {
        const along = axis === 'x' ? 'z' : 'x';
        for (let i = 0; i <= 32; i++) {
          const pos = { x: 0, y: b.y + .18, z: 0 }, vel = {x: 0, y: -3, z: 0};
          pos[axis] = side[axis] + (side === a ? .001 : -.001);
          pos[along] = a[along] + .001 + (b[along] - a[along] - .002) * i / 32;
          ray.ray.origin.copy(pos);
          const tile = ray.intersectObject(facade, false)[0];
          const body = {pos, vel, ...BODY_SIZE.player};
          for (let tick = 0; tick < 6; tick++) physics.moveAndCollide(body, 1 / 60);
          expect(pos.y).toBeCloseTo(b.y, 2);
          expect(tile?.point.y).toBeCloseTo(b.y, 4);
        }
      }
    }
  } finally {
    facade.geometry.dispose();
    facade.material.dispose();
  }
}, 120_000);
