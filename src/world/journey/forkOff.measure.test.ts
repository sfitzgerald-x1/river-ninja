// MEASURE ONLY: the journey's level without the fork, the gate tops and the knight's posts, field by field. The same file on main and on the fork.
import { it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { KING_ROCK_ON } from '../kingRock';
import { PALACE_GROUND_ON } from '../relief';
import { JOURNEY_STRETCH } from '../stretch';
import { BOSS_EXITS_ON } from './bossExits';
import { EMPRESS_WOODS_ON } from './empressWoods';
import { FAR_BANK_ON } from './farBank';
import { LESSON_GONE } from './lesson';
import { PALACE_STAGES } from './palace/palace';
import { POND_CROSSING_ON } from './pondCrossing';
type Sw = { on: boolean };
const mine = Object.values(import.meta.glob(['./gatesFork.ts', './gateTops.ts', './leg3.ts'], { eager: true }) as Record<string, Record<string, Sw>>).flatMap((m) => [m.GATES_FORK_ON, m.GATE_TOPS_ON, m.KNIGHT_POSTS_ON].filter(Boolean));
const f = (v: number) => v.toFixed(5);
/** SHA-256 of the parts one after another, its first 16 hex digits */
const short = async (parts: string[]): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parts.join(''))))].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
/** the Gate Runner's digest (its numbers are compared across threads), but for one field: see the enemies' line */
function digest(l: Level): Promise<string> {
  const h: string[] = [];
  for (const s of l.solids) h.push(JSON.stringify(s, (_k, v) => (typeof v === 'number' ? f(v) : v)));
  for (const d of l.decor) h.push(JSON.stringify(d));
  for (const z of l.zones) h.push(JSON.stringify(z));
  // (since the pins the stair-foot watch, group 13, belongs to the King's fort: that one field, which has no switch, is left out; fort.test.ts holds it)
  for (const e of l.spawns.enemies) h.push(JSON.stringify(e.groupId === 13 && e.fortId === 1 ? { ...e, fortId: undefined } : e));
  for (const c of l.checkpoints) h.push(JSON.stringify(c));
  // (since the pins the King's fort says that its archers keep the old bow, `shortBows` (ascent/arena1.ts, with the 40 m bows): one more field without a
  //  switch, left out. The exception goes when the field does: when the King's archers get their 40 m)
  for (const x of l.forts ?? []) h.push(JSON.stringify({ ...x, shortBows: undefined }));
  h.push(Array.from(l.terrain.heights, f).join(','));
  return short(h);
}
/** every field the digest leaves out: keys sorted, numbers to 5 decimals, absent fields dropped */
function rest(l: Level): Promise<string> {
  const { solids: _s, decor: _d, zones: _z, checkpoints: _c, forts: _f, ...o } = l;
  const canon = (v: unknown): unknown =>
    typeof v === 'number' ? f(v)
    : ArrayBuffer.isView(v) ? Array.from(v as unknown as number[], f)
    : Array.isArray(v) ? v.map(canon)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, q]) => q !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, q]) => [k, canon(q)]))
    : v;
  return short([JSON.stringify(canon({ ...o, terrain: { ...l.terrain, heights: undefined }, spawns: { ...l.spawns, enemies: undefined } }))]);
}
const both = async (l: Level) => `${await digest(l)} ${await rest(l)}`;
const canon = (v: unknown): unknown =>
    typeof v === 'number' ? f(v)
    : ArrayBuffer.isView(v) ? Array.from(v as unknown as number[], f)
    : Array.isArray(v) ? v.map(canon)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, q]) => q !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, q]) => [k, canon(q)]))
    : v;
const fields = async (l: Level) => { const out: string[] = []; for (const k of Object.keys(l).sort()) { const v = l[k as keyof Level]; if (v !== undefined) out.push(`${k}=${await short([JSON.stringify(canon(v))])}`); } return out.join(' '); };
it('measure', async () => {
  console.log(`FORKOFF switches of the fork found: ${mine.length}`);
  const stages = PALACE_STAGES as Record<string, boolean>, later: Sw[] = [BOSS_EXITS_ON, EMPRESS_WOODS_ON, KING_ROCK_ON, LESSON_GONE, POND_CROSSING_ON];
  for (const s of mine) s.on = false;
  for (const seed of [1, 2, 3]) {
    const l = buildJourney(seed);
    console.log(`FORKOFF seed ${seed} whole: ${await fields(l)}`);
    for (const s of later) s.on = false;
    PALACE_GROUND_ON.on = false; for (const k of Object.keys(stages)) stages[k] = false;
    JOURNEY_STRETCH.on = true;
    FAR_BANK_ON.on = true;
    const b = buildJourney(seed);
    console.log(`FORKOFF seed ${seed} BANK ${await both(b)} | ${await fields(b)}`);
    for (const s of later) s.on = true;
    PALACE_GROUND_ON.on = true; for (const k of Object.keys(stages)) stages[k] = true;
  }
}, 1_800_000);
