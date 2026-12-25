// LEDGE CATCH RULES (Mechanics Lead, 24 Dec):
// 1. No hang through an overhead floor/deck (`ledgeAhead` rejects any candidate whose XZ footprint already covers the player).
// 2. No catch where a railing or obstacle on the rim blocks the pull-up across the edge into `dest`.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

describe('ledge catch: no floor-underside hangs and no railed-rim dead hangs', () => {
  it('spot 1 (pier flush under 0.35 m closed deck): jumping beside the pier from all 8 bearings never hangs under the boards', () => {
    const deck: Solid = { id: 1, box: box3(0.0, 3.25, -8.0, 4.0, 3.60, 13.0), material: 'wood', tag: 'cherry-walk' };
    const pier: Solid = { id: 2, box: box3(0.0, -0.60, -3.1, 0.8, 3.25, -1.7), material: 'stone', tag: 'cherry-walk-pier' };
    for (let deg = 0; deg < 360; deg += 45) {
      const yaw = (deg * Math.PI) / 180;
      const r = rig({ x: 1.2, y: 0.0, z: -2.5 }, { yaw, level: flatLevel([deck, pier]) });
      let hung = false;
      for (let k = 0; k < 60; k++) {
        const down: ('forward' | 'jump')[] = ['forward'];
        const pressed: ('jump')[] = [];
        if (k === 2) pressed.push('jump');
        if (k >= 2 && k < 20) down.push('jump');
        r.step(inp({ yaw, down, pressed }));
        if (r.p.motor.mode === 'ledgeHang') hung = true;
      }
      expect(hung, `deg=${deg} under closed deck must never hang`).toBe(false);
    }
  });

  it('spot 2 (deck rim with 0.20 m rail on edge + open gap + neighbouring garden ledge): refuses railed rim, catches open gap and garden ledge', () => {
    const deck: Solid = { id: 1, box: box3(0.0, 3.25, -8.0, 4.0, 3.60, 13.0), material: 'wood', tag: 'cherry-walk' };
    const rail: Solid = { id: 2, box: box3(0.0, 3.60, 4.0, 0.2, 4.30, 7.65), material: 'wood', slideTop: true, tag: 'cherry-walk-rail' };
    const ledge: Solid = { id: 3, box: box3(-0.8, 2.40, 7.8, 0.0, 2.70, 9.0), material: 'stone', tag: 'garden-ledge' };
    const solids = [deck, rail, ledge];

    // 1. Facing east (+X, yaw = PI/2) into the railed rim at z = 6.3: never hangs on the railed deck (#1)
    for (const deg of [45, 90, 135]) {
      const yaw = (deg * Math.PI) / 180;
      const r = rig({ x: -0.8, y: 0.0, z: 6.3 }, { yaw, level: flatLevel(solids) });
      let hungOnDeck = false;
      for (let k = 0; k < 60; k++) {
        const down: ('forward' | 'jump')[] = ['forward'];
        const pressed: ('jump')[] = [];
        if (k === 2) pressed.push('jump');
        if (k >= 2 && k < 20) down.push('jump');
        r.step(inp({ yaw, down, pressed }));
        if (r.p.motor.mode === 'ledgeHang') {
          const m = r.p.motor as unknown as { attachSolid: { id: number } | null };
          if (m.attachSolid?.id === 1) hungOnDeck = true;
        }
      }
      expect(hungOnDeck, `deg=${deg} facing railed rim must not hang on railed deck #1`).toBe(false);
    }

    // 2. Facing north (+Z, yaw = 0) toward the neighbouring garden-ledge at z = 7.8: catches and mantles cleanly
    {
      const r = rig({ x: -0.4, y: 0.0, z: 6.3 }, { yaw: 0, level: flatLevel(solids) });
      let hung = false, landed = false;
      for (let k = 0; k < 120; k++) {
        const down: ('forward' | 'jump')[] = ['forward'];
        const pressed: ('jump')[] = [];
        if (k === 2) pressed.push('jump');
        if (k >= 2 && k < 20) down.push('jump');
        if (hung && r.p.motor.mode === 'ledgeHang' && k % 6 === 0) pressed.push('jump');
        r.step(inp({ yaw: 0, down, pressed }));
        if (r.p.motor.mode === 'ledgeHang') hung = true;
        if (r.p.pos.y >= 2.65 && r.p.motor.mode === 'ground') { landed = true; break; }
      }
      expect(landed, 'neighbouring garden-ledge facing north still catches and mantles').toBe(true);
    }

    // 3. Facing east (+X) at an open gap in the rail (z = 2.5, south of rail z = 4.0): catches and mantles onto deck
    {
      const r = rig({ x: -1.2, y: 0.0, z: 2.5 }, { yaw: Math.PI / 2, level: flatLevel(solids) });
      let landed = false;
      for (let k = 0; k < 120; k++) {
        const down: ('forward' | 'sprint' | 'jump')[] = ['forward', 'sprint'];
        const pressed: ('jump')[] = [];
        if (k === 6) pressed.push('jump');
        if (k >= 6 && k < 24) down.push('jump');
        r.step(inp({ yaw: Math.PI / 2, down, pressed }));
        if (r.p.pos.y >= 3.55 && r.p.motor.mode === 'ground') { landed = true; break; }
      }
      expect(landed, 'open gap in rail catches and mantles onto deck').toBe(true);
    }
  });

  it('plain rim without a rail and pier under a thick slab (0.8 m) catch and mantle as before', () => {
    const plain: Solid = { id: 1, box: box3(-4, 0, 4, 4, 2.8, 10), material: 'stone' };
    const r = rig({ x: 0, y: 0, z: 2.8 }, { yaw: 0, level: flatLevel([plain]) });
    let landed = false;
    for (let k = 0; k < 120; k++) {
      const down: ('forward' | 'sprint' | 'jump')[] = ['forward', 'sprint'];
      const pressed: ('jump')[] = [];
      if (k === 6) pressed.push('jump');
      if (k >= 6 && k < 22) down.push('jump');
      r.step(inp({ yaw: 0, down, pressed }));
      if (r.p.pos.y >= 2.75 && r.p.motor.mode === 'ground') { landed = true; break; }
    }
    expect(landed, 'plain rim mantles').toBe(true);
  });

  it('round platform at 45° diagonals (inside AABB corners, outside real disc): catches and mantles cleanly', () => {
    const rad = 9.0, topY = 2.8;
    const cyl: Solid = { id: 1, box: box3(-rad, -1, -rad, rad, topY, rad), material: 'stone', shape: 'cylinder' };
    for (const deg of [45, 135, 225, 315]) {
      const th = (deg * Math.PI) / 180;
      const sx = Math.cos(th) * (rad + 1.2), sz = Math.sin(th) * (rad + 1.2);
      const yaw = Math.atan2(-sx, -sz);
      const r = rig({ x: sx, y: 0, z: sz }, { yaw, level: flatLevel([cyl]) });
      let landed = false;
      for (let k = 0; k < 180; k++) {
        const down: ('forward' | 'sprint' | 'jump')[] = ['forward', 'sprint'];
        const pressed: ('jump')[] = [];
        if (k === 6) pressed.push('jump');
        if (k >= 6 && k < 22) down.push('jump');
        r.step(inp({ yaw, down, pressed }));
        if (r.p.pos.y >= topY - 0.05 && r.p.motor.mode === 'ground') { landed = true; break; }
      }
      expect(landed, `45° diagonal bearing ${deg}° on r=9m cylinder must catch and mantle`).toBe(true);
    }
  });

  it('climbing up a climbable wall under a 1.05 m overhanging roof eave (Heron Gate shape) still mantles cleanly', () => {
    const wall: Solid = { id: 1, box: box3(-4, 0, 4, 4, 5.0, 6), material: 'stone', climbable: true };
    const eave: Solid = { id: 2, box: box3(-4.5, 5.0, 2.95, 4.5, 5.5, 7.0), material: 'wood', tag: 'roof' };
    const r = rig({ x: 0, y: 0, z: 2.2 }, { yaw: 0, level: flatLevel([wall, eave]) });
    let climbed = false, mantled = false;
    for (let k = 0; k < 220; k++) {
      const down: ('forward' | 'jump')[] = ['forward'];
      const pressed: ('jump')[] = [];
      if (k === 2 || k === 18) pressed.push('jump');
      if (k >= 2 && k < 180) down.push('jump');
      r.step(inp({ yaw: 0, down, pressed }));
      if (r.p.motor.mode === 'climb') climbed = true;
      if (r.p.motor.mode === 'mantle' || (r.p.pos.y >= 5.45 && r.p.motor.mode === 'ground')) { mantled = true; break; }
    }
    expect(climbed, 'climbs the wall').toBe(true);
    expect(mantled, 'mantles over the 1.05 m overhanging roof eave').toBe(true);
  });

  it('seed 1 pier-or-wall-under-thin-slab pairs: jumping beside every pier never ends in an un-mantleable hang', () => {
    const L = buildJourney(1);
    const pairs: { pier: Solid; deck: Solid }[] = [];
    for (const pier of L.solids) {
      if (pier.slideTop || pier.tag === 'trunk' || pier.tag === 'ward') continue;
      const pt = pier.box.max.y;
      if (pt - pier.box.min.y < 1.5) continue;
      for (const deck of L.solids) {
        if (deck.id === pier.id || deck.slideTop) continue;
        const thick = deck.box.max.y - deck.box.min.y;
        if (thick <= 0.02 || thick > 0.50 || Math.abs(deck.box.min.y - pt) > 0.15) continue;
        if (deck.box.max.x <= pier.box.min.x || deck.box.min.x >= pier.box.max.x) continue;
        if (deck.box.max.z <= pier.box.min.z || deck.box.min.z >= pier.box.max.z) continue;
        const ext = Math.max(
          deck.box.max.x - pier.box.max.x,
          pier.box.min.x - deck.box.min.x,
          deck.box.max.z - pier.box.max.z,
          pier.box.min.z - deck.box.min.z,
        );
        if (ext >= 0.5) { pairs.push({ pier, deck }); break; }
      }
    }
    let tested = 0, stuckHangs = 0;
    const hungLog: string[] = [];
    for (const { pier, deck } of pairs) {
      const cx = (pier.box.min.x + pier.box.max.x) / 2;
      const cz = (pier.box.min.z + pier.box.max.z) / 2;
      // Pick the face of `pier` where `deck` overhangs furthest (inside the deck's footprint)
      const faces: [number, number, number, number][] = [
        [deck.box.max.x - pier.box.max.x, pier.box.max.x + 0.55, cz, -Math.PI / 2],
        [pier.box.min.x - deck.box.min.x, pier.box.min.x - 0.55, cz, Math.PI / 2],
        [deck.box.max.z - pier.box.max.z, cx, pier.box.max.z + 0.55, Math.PI],
        [pier.box.min.z - deck.box.min.z, cx, pier.box.min.z - 0.55, 0],
      ];
      faces.sort((a, b) => b[0] - a[0]);
      const [, sx, sz, yaw] = faces[0];
      const r = rig({ x: sx, y: pier.box.max.y - 2.0, z: sz }, { yaw, level: (lvl) => { Object.assign(lvl, L); } });
      for (let k = 0; k < 15; k++) r.step(inp({ yaw }));
      if (r.p.pos.y > pier.box.max.y - 0.5) continue; // stood on top of deck/pier already
      tested++;
      for (let k = 0; k < 55; k++) {
        const down: ('forward' | 'jump')[] = ['forward'];
        const pressed: ('jump')[] = [];
        if (k === 1) pressed.push('jump');
        if (k >= 1 && k < 20) down.push('jump');
        r.step(inp({ yaw, down, pressed }));
        if (r.p.motor.mode === 'ledgeHang') {
          const m = r.p.motor as unknown as { attachSolid: { id: number; tag?: string } | null };
          // Try pulling up for 40 ticks
          let escaped = false;
          for (let j = 0; j < 40; j++) {
            r.step(inp({ yaw, down: ['forward'], pressed: j === 0 ? ['jump'] : [] }));
            if (r.p.motor.mode !== 'ledgeHang') { escaped = true; break; }
          }
          hungLog.push(`pier=#${pier.id}(${pier.tag}) under deck=#${deck.id}(${deck.tag}) -> held=#${m.attachSolid?.id}(${m.attachSolid?.tag}) escaped=${escaped}`);
          if (!escaped) stuckHangs++;
          break;
        }
      }
    }
    console.log(`LEDGE_CATCH_SEED1: pairs=${pairs.length}, tested=${tested}, hangs=${hungLog.length}, stuckHangs=${stuckHangs}`);
    for (const line of hungLog) console.log(`  HANG: ${line}`);
    expect(pairs.length, 'seed 1 has pier-under-thin-slab pairs').toBeGreaterThan(20);
    expect(stuckHangs, 'no pier-under-thin-slab pair ends in an un-mantleable hang').toBe(0);
  }, 120_000);
});
