// COUNT PROBE: dumps every authored spawn of the built journey with its place on the route. Runs only with OUT_FILE=<path with SEED in it>.
import { it } from 'vitest';
import { PhysicsWorld } from '../../../core/physics';
import { ascentJourneyDraft } from '../../relief.draft';
import * as closure from '../closure';
import { buildJourney } from '../journey';
type B = any; // eslint-disable-line
const proc = (globalThis as B).process;
const fs = proc.getBuiltinModule('node:fs');
const VISION: Record<string, number> = { blade: 16, archer: 16, bandit: 16, heavy: 14, phantom: 18, boss: 22 };
for (const seed of [1, 2, 3])
  it.skipIf(!proc.env.OUT_FILE)(`seed ${seed}`, { timeout: 1_200_000 }, () => {
    const L = buildJourney(seed) as B;
    const phys = new PhysicsWorld(L);
    const chain = (closure as B).chainOfLevel ? (closure as B).chainOfLevel(L) : closure.pathChain(ascentJourneyDraft());
    const trails = new Set((L.hunts ?? []).flatMap((h: B) => h.trails ?? []));
    const road: B[] = [];
    const lay = (pts: B[], id: string) => { for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 2)); for (let k = 0; k <= n; k++) { const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n, y0 = a.y + ((b.y - a.y) * k) / n; road.push({ x, z, y: phys.groundHeight(x, z, y0 + 1.5).y, id }); } } };
    for (const p of L.paths ?? []) if (p.main && !trails.has(p.id)) lay(p.points, p.id);
    const nMain = road.length;
    lay(chain, 'chain'); // (the walked line, stairs included)
    const enemies = L.spawns.enemies.map((e: B) => {
      const cls = e.boss ? 'boss' : (e.class ?? 'blade');
      const V = VISION[cls] ?? 16;
      const at = closure.chainArc(chain, e.pos.x, e.pos.z);
      let dRoad = Infinity, roadId = '', sees = Infinity;
      for (const p of [e.pos, ...(e.patrol ?? [])])
        for (const r of road) {
          const d = Math.hypot(r.x - p.x, r.z - p.z);
          if (d < dRoad) (dRoad = d), (roadId = r.id);
          if (d <= V && d < sees && phys.lineOfSight({ x: p.x, y: p.y + 1.55, z: p.z }, { x: r.x, y: r.y + 1, z: r.z })) sees = d;
        }
      let watch = false;
      for (const w of e.watch ?? []) for (const r of road) if (!watch && Math.hypot(r.x - w.x, r.z - w.z) <= 6 && Math.hypot(r.x - e.pos.x, r.y - e.pos.y, r.z - e.pos.z) <= 32 && phys.lineOfSight({ x: e.pos.x, y: e.pos.y + 1.55, z: e.pos.z }, { x: r.x, y: r.y + 1, z: r.z })) watch = true;
      const trig = e.ambush ? Math.min(...road.map((r) => (Math.abs(r.y - e.ambush.at.y) < 3 ? Math.hypot(r.x - e.ambush.at.x, r.z - e.ambush.at.z) : Infinity))) : null;
      return { id: e.id, cls, boss: e.boss ?? null, kind: e.kind, group: e.groupId, fortId: e.fortId ?? null, leg: e.leg ?? null, pos: [e.pos.x, e.pos.y, e.pos.z].map((v: number) => Math.round(v * 10) / 10), arc: Math.round(at.s), dChain: Math.round(at.d * 10) / 10, dRoad: Math.round(dRoad * 10) / 10, roadId, sees: Number.isFinite(sees) ? Math.round(sees * 10) / 10 : null, watch, ambush: e.ambush ? { radius: e.ambush.radius, roadD: Number.isFinite(trig) ? Math.round((trig as number) * 10) / 10 : null, hunt: e.ambush.hunt ?? null, unseen: !!e.ambush.unseen, after: e.ambush.after ?? null, keys: Object.keys(e.ambush) } : null, patrol: e.patrol?.length ?? 0, rest: e.rest ?? null };
    });
    const zs = (f: B) => ({ id: f.id, name: f.name, bounds: f.bounds, boss: f.bossSpawnId, gate: f.gate ?? null, seal: f.seal ?? null, arcIn: Math.round(closure.chainArc(chain, (f.gate ? (f.gate.min.x + f.gate.max.x) / 2 : (f.entrances[0].min.x + f.entrances[0].max.x) / 2), (f.gate ? f.gate.min.z : f.entrances[0].min.z)).s), arcSeal: f.seal?.length ? Math.round(closure.chainArc(chain, (f.seal.at(-1).min.x + f.seal.at(-1).max.x) / 2, (f.seal.at(-1).min.z + f.seal.at(-1).max.z) / 2).s) : null });
    fs.writeFileSync(proc.env.OUT_FILE.replace('SEED', String(seed)), JSON.stringify({ seed, enemies, forts: L.forts.map(zs), chainEnd: Math.round(chain[chain.length - 1].s), roadPoints: [nMain, road.length], paths: (L.paths ?? []).map((p: B) => ({ id: p.id, leg: p.leg, main: !!p.main })), layout: ascentJourneyDraft().paths.map((p) => p.id), sections: (L.sections ?? []).map((q: B) => [q.id, Math.round(q.pos.x), Math.round(q.pos.z), Math.round(closure.chainArc(chain, q.pos.x, q.pos.z).s)]), shrines: L.checkpoints.filter((c: B) => c.shrine).map((c: B) => [c.name, Math.round(closure.chainArc(chain, c.pos.x, c.pos.z).s)]), barredGates: (L.barredGates ?? []).map((g: B) => ({ id: g.id, groups: g.groups, court: g.court, look: g.look, heal: !!g.heal })), hunts: L.hunts ?? [] }, null, 0));
  });
