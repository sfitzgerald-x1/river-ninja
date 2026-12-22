// STAND-IN, TEST LINK ONLY (the captain's request): draws a published 'rushLane' ground warning (the ronin's lunge) until
// VFX draws that kind; then delete this file and its lines in main.ts and src/poc/wanderer/main.ts. It reads the events
// only: warned (pale red) from `groundTell`, lit from `groundTellLit`, gone after `groundTellEnd` or `groundTellCancel`.
import * as THREE from 'three';
import type { EventBus } from '../core/events';
import type { GameEvents } from '../core/contract';

interface Lane {
  mesh: THREE.Mesh;
  over: boolean;
}
const SEGMENTS = 20;

export class RushLaneMark {
  private readonly lanes = new Map<string, Lane>();
  private readonly warned = new THREE.MeshBasicMaterial({ color: 0xc8231c, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
  private readonly lit = new THREE.MeshBasicMaterial({ color: 0xc8231c, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });

  constructor(
    private readonly scene: THREE.Scene,
    private readonly groundY: (x: number, z: number, nearY: number) => number,
  ) {}

  attach(events: EventBus<GameEvents>): void {
    for (const k of [...this.lanes.keys()]) this.drop(k);
    events.on('groundTell', (e) => {
      if (e.kind !== 'rushLane' || !e.b || e.tellId === undefined) return;
      this.drop(`${e.ownerId}:${e.tellId}`);
      const mesh = new THREE.Mesh(this.shape(e.a, e.b, e.halfWidth ?? 1), this.warned);
      mesh.renderOrder = 5;
      this.scene.add(mesh);
      this.lanes.set(`${e.ownerId}:${e.tellId}`, { mesh, over: false });
    });
    events.on('groundTellLit', (e) => {
      const l = this.lanes.get(`${e.ownerId}:${e.tellId}`);
      if (l) l.mesh.material = this.lit;
    });
    const end = (e: { ownerId: number; tellId: number }) => {
      const l = this.lanes.get(`${e.ownerId}:${e.tellId}`);
      if (l) l.over = true;
    };
    events.on('groundTellEnd', end);
    events.on('groundTellCancel', end);
  }

  /** Once per rendered frame, BEFORE the scene is drawn: an ended lane goes. */
  update(): void {
    for (const [k, l] of this.lanes) if (l.over) this.drop(k);
  }

  private drop(key: string): void {
    const l = this.lanes.get(key);
    if (!l) return;
    this.scene.remove(l.mesh);
    l.mesh.geometry.dispose();
    this.lanes.delete(key);
  }

  private shape(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, half: number): THREE.BufferGeometry {
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const s = { x: ((b.z - a.z) / len) * half, z: (-(b.x - a.x) / len) * half };
    const pos: number[] = [];
    const at = (k: number, side: number): number[] => {
      const t = k / SEGMENTS;
      const x = a.x + (b.x - a.x) * t + s.x * side;
      const z = a.z + (b.z - a.z) * t + s.z * side;
      return [x, this.groundY(x, z, a.y + (b.y - a.y) * t + 1) + 0.06, z];
    };
    for (let k = 0; k < SEGMENTS; k++) for (const [i, j] of [[-1, 0], [0, 1]] as const) pos.push(...at(k, i), ...at(k + 1, i), ...at(k + 1, j), ...at(k, i), ...at(k + 1, j), ...at(k, j));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }
}
