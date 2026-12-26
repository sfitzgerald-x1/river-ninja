// THE PALACE OFF IS THE LEVEL WITHOUT IT (the lead's merge condition): the nine stages (`PALACE_STAGES`) and the ground's one switch
// (`PALACE_GROUND_ON`: the post-stretch edit, K9's cleared rocks, the frozen lake's square island with its tree and its ice paint)
// take every palace change with them. In two states, seeds 1 – 3, every field of the level:
//   (1) THE STRETCH OFF TOO: the ascent and the journey equal main's (d97e5409, the thousand gates' wood in);
//   (2) THE STRETCH ON: the journey equals the stretch's own (rn/stretch d8e8cf6f with main d97e5409) — the state that shows K9's rocks and the
//       ground edit, which never run with the stretch off.
// Each pin is two hashes of the level's records, numbers to 5 decimals, in their order: the Gate Runner's digest (solids, decor, zones,
// enemies, checkpoints, forts, terrain heights), then ALL THE REST (terrain paint and its other fields, paths, rivers, falls, far
// terrain, routes, sections, pickups, bounds, backdrop, the player's spawn, any field added later).
// The pins are taken from builds of main and of the stretch that hold NO palace code, never from this branch's own output. A
// deliberate change to either re-pins its row here the same way, with the reason in the commit.
// (Taken again on main f6dff2e6, 2026-12-22: the woods behind the bandit camp, #502, are in; the ascent and all THE REST are unchanged. The same build of
// main b01a8fc0 gave the pins that stood here before, all nine.)
// (And on main 7f753d90, 2026-12-22: two stones cope the Hollow Ronin's gatehouse roof, #523; only the journey's and the stretch's digests moved,
// THE REST did not. The same build of f6dff2e6 gave the pins that stood here before.)
// (And on main b7a0fd4a, 2026-12-22: the level deck at the thousand gates, #528; the ascent is unchanged. The same build of 7f753d90 gave the
// pins that stood here before.)
// (And on main 55da4db8, 2026-12-22: the ledge outside the Hollow Ronin's fort is closed, #503; the ascent is unchanged. The same build of b7a0fd4a
// gave the pins that stood here before.)
// THE NEW VALLEY (the forest's ground, the lift, the hunters, the graveyard, the stables' grove) is off with the palace, so the pins stay those of main without
// either: they hold only if the valley's own switches take all of it with them too.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { buildAscent } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { TOR_NO_CRAWL } from './ascent/validate';
import { AUTUMN_BANK_ON } from './autumnBank';
import { BANDIT_MOAT_ON } from './banditMoat';
import { FOREST_GROUND_ON, NEW_VALLEY } from './forestGround';
import { FOREST_HUNT_ON } from './journey/forestHunt';
import { GRAVEYARD } from './journey/mournersOn';
import { AUTUMN_PATCHES_ON } from './journey/autumnPatches';
import { AUTUMN_PATH_MAPLES_ON } from './journey/autumnPathMaples';
import { RONIN_WAY_WOODS_ON } from './journey/roninWayWoods';
import { TORII_SOLID_ON } from './journey/toriiSolid';
import { BOSS_EXITS_ON } from './journey/bossExits';
import { CAMPFIRE_GROUND_ON } from './campfireGround';
import { CAMPFIRE_ON } from './journey/campfire';
import { CAMPFIRES_OPEN } from './journey/campfiresOn';
import { DEN_WAY_ON, EMPRESS_WOODS_ON } from './journey/empressWoods';
import { FAR_BANK_ON } from './journey/farBank';
import { GATE_TOPS_ON } from './journey/gateTops';
import { GATES_FORK_ON } from './journey/gatesFork';
import { KNIGHT_POSTS_ON, WAYSTATION_SHRINE_GONE } from './journey/leg3';
import { LANTERN_BODIES_ON } from './journey/lanternBodies';
import { LESSON_GONE } from './journey/lesson';
import { PALACE_STAGES } from './journey/palace/palace';
import { WATCH_V2_ON } from './journey/watchV2On';
import { WAYSTATION_VILLAGE_ON } from './journey/waystationVillageOn';
import { YARD_GROVE_ON } from './journey/yardGrove';
import { NORTH_LIFT } from './northLift';
import { WOOD_BRIDGE_ON } from './journey/woodBridge';
import { WINTER_FIND_ON } from './journey/winterFind';
import { DEN_ON } from './journey/den';
import { EMPRESS_DEN_ON } from './empressDen';
import { POND_CROSSING_ON, POND_SOUTH_ON } from './journey/pondCrossing';
import { CLEAR_CROWNS_ON } from './journey/sakuraBlend';
import { SAKURA_MAZE_ON } from './journey/sakuraMaze';
import { FALLS_HILL_ON } from './fallsHill';
import { FORK_BANK_ON } from './forkBank';
import { COVE_RIM_ON } from './coveRim';
import { MAUSOLEUM_ON } from './journey/mausoleum';
import { KING_ROCK_ON } from './kingRock';
import { PALACE_GROUND_ON } from './relief';
import { RING_GROUND_ON } from './ringGround';
import { SUMMER_KEEPERS, SUMMER_WOOD_ON } from './journey/summerFights';
import { SUMMER_SIDE_ON } from './journey/summerSide';
import { SUMMER_TOWN_ON } from './journey/summerTown';
import { SUMMER_WOOD } from './journey/summerWood';
import { SAKURA_BANK_ON } from './sakuraBank';
import { SAKURA_GROUND_ON } from './sakuraGround';
import { JOURNEY_STRETCH, STRETCH_OF } from './stretch';
import { WATCH_CRAGS_ON } from './watchCrags';

const T = { timeout: 3_600_000 };
// (all nine recorded again, 2026-12-23, their first halves only: the two rails of the first bridge, `beam` in group 1320, reach down to the deck's underside, y 2.70 and not
//  3.05, so that nobody gets in under them from the stream bed (ascent/build.ts). A switch would have been the rule above; the captain wanted the new values. With
//  those two boxes as they were the old nine come out: proof run c11429f1)
// (journey and stretched recorded again, 2026-12-23, both halves: checkpoint 'the gorge deck' (18, 428) and debug start 'leg3-gorge' (16, 430)
//  moved onto switchback-3 at (21, 427.2), clear of the run-rock (src/world/journey/leg3.ts). Ascent is unchanged.)
// (and once more the same day, first halves again: the Bandit King's gate, `seal-post` twice, `seal-lintel` and the `seal` of fort 1, stands 0.5 m higher and sheds the player
//  (SEAL_RULE.king in ascent/build.ts; the captain wanted new values, no switch). With the old gate the nine before these come out: proof run a987dc96)
const MAIN = {
  ascent: ['1cfdff8fb2b53d35 ecee2ab21b36cd6e', 'ad5e308e747616ce 053f6c01813a5a95', 'd439ce126925d06e 16a81a29f5285cfb'],
  journey: ['10c9a693a774bf82 82402380843d60bf', '21dcc63b932b4139 b607e4c0cae6dd7c', 'b92fac41e0ad5016 6174c6cfa2d3050a'],
};
/** main's own level with the far bank and without anything later, on b4ff5d12 + #675 (7367d37e, moved gorge-deck checkpoint) + #668 (Bandit King's gate): what `GATES_FORK_ON` off gives back */
// Updated for #792 (df767acf3: autumn climb wide bend in farBank.ts; df767acf3^1 passed 3/3, hashes identical from df767acf3 through main)
const BANK = ['d0ba9ab2208a5bfd 2f6920ae050abbbf', 'efc0b8b405226662 6416e13619a55fe4', '583ecb2d3cd705e1 353be3700fe703a0'];
const STRETCHED = ['be93a794cceab5a6 24185c1c4149c8cd', 'a61765ec7ee4696a 5fc2ce7686b2ee41', 'f74f177f3bb0aefe 773067a9344ee7b5'];

/** WHAT CAME AFTER THESE PINS, each with a switch of its own (the captain, 2026-12-22: no new numbers for a new feature). It is off where a pin is
 *  compared, so a pin still says what it said; a feature without such a switch re-pins. The last row holds that each of them changes the level */
// (the fork in the thousand gates, GATES_FORK_ON, is built only with the far bank: off with it; its own row is below. The sakura maze's hidden path and its second
//  flight of steps are built only with the maze: off with it)
// (one switch to a line, in alphabetical order, so that two level changes do not meet here)
const LATER: Record<string, { on: boolean }> = {
  AUTUMN_BANK_ON,
  AUTUMN_PATCHES_ON,
  AUTUMN_PATH_MAPLES_ON,
  RONIN_WAY_WOODS_ON,
  TORII_SOLID_ON,
  BANDIT_MOAT_ON,
  BOSS_EXITS_ON,
  CLEAR_CROWNS_ON,
  CAMPFIRE_GROUND_ON,
  CAMPFIRE_ON,
  CAMPFIRES_OPEN,
  DEN_ON,
  DEN_WAY_ON,
  EMPRESS_DEN_ON,
  COVE_RIM_ON,
  MAUSOLEUM_ON,
  EMPRESS_WOODS_ON,
  FALLS_HILL_ON,
  FAR_BANK_ON,
  FORK_BANK_ON,
  GATE_TOPS_ON,
  KING_ROCK_ON,
  KNIGHT_POSTS_ON,
  LANTERN_BODIES_ON,
  LESSON_GONE,
  POND_CROSSING_ON,
  POND_SOUTH_ON,
  RING_GROUND_ON,
  SAKURA_BANK_ON,
  SAKURA_GROUND_ON,
  SAKURA_MAZE_ON,
  WATCH_CRAGS_ON,
  WATCH_V2_ON,
  TOR_NO_CRAWL,
  WAYSTATION_SHRINE_GONE,
  WAYSTATION_VILLAGE_ON,
  WINTER_FIND_ON,
  WOOD_BRIDGE_ON,
};
/** each with what it is as played: one that is off by default stays off in the played level */
const LATER_PLAYED = Object.values(LATER).map((q) => ({ q, played: q.on }));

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

const stages = PALACE_STAGES as Record<string, boolean>;
/** the valley's switches, each with what it is as played: off with what came later */
const VALLEY = [FOREST_GROUND_ON, NEW_VALLEY, NORTH_LIFT, FOREST_HUNT_ON, YARD_GROVE_ON, GRAVEYARD, SUMMER_TOWN_ON, SUMMER_SIDE_ON, SUMMER_WOOD_ON, SUMMER_KEEPERS, SUMMER_WOOD.quiet].map((q: { on: boolean }) => ({ q, played: q.on }));
function set(stretch: boolean, palace: boolean, later = true): void {
  for (const { q, played } of VALLEY) q.on = later && played;
  for (const { q, played } of LATER_PLAYED) q.on = later && played;
  JOURNEY_STRETCH.on = stretch;
  PALACE_GROUND_ON.on = palace;
  POND_CROSSING_ON.on = palace;
  POND_SOUTH_ON.on = palace; // (the pond's stone bridge is newer than the pins too)
  for (const k of Object.keys(stages)) stages[k] = palace;
}

describe('with every palace switch off, nothing of the palace is left', () => {
  afterEach(() => set(true, true));
  for (const seed of [1, 2, 3]) {
    it(`seed ${seed}: the stretch off too — the ascent and the journey are main's, every field`, T, async () => {
      set(false, false, false);
      expect(await both(buildAscent(seed)), 'the ascent').toBe(MAIN.ascent[seed - 1]);
      expect(await both(buildJourney(seed)), 'the journey').toBe(MAIN.journey[seed - 1]);
    });
    it(`seed ${seed}: the stretch on — the journey is the stretch's own, every field, and no record names the palace`, T, async () => {
      set(true, false, false);
      const l = buildJourney(seed);
      expect((STRETCH_OF.get(l)?.replaced ?? []).filter((r) => /palace/.test(r.by))).toEqual([]);
      expect(await both(l)).toBe(STRETCHED[seed - 1]);
    });
  }
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: the far bank on, the fork in the thousand gates off — the journey is main's from before the fork, every field`, T, async () => {
      set(true, false, false);
      GATES_FORK_ON.on = false;
      FAR_BANK_ON.on = true;
      try {
        expect(await both(buildJourney(seed))).toBe(BANK[seed - 1]);
      } finally {
        GATES_FORK_ON.on = true;
      }
    });
  it('seed 1: the switches are read at build time — off and on again in one process gives the palace back unchanged', T, async () => {
    set(true, true);
    const first = await both(buildJourney(1));
    set(true, false, true); // (the palace alone: the valley stays)
    expect(await both(buildJourney(1))).not.toBe(first);
    set(true, true);
    expect(await both(buildJourney(1))).toBe(first);
  });
  for (const name of Object.keys(LATER))
    it(`seed 1: ${name} alone changes the level — its switch hides nothing else`, T, async () => {
      set(true, false, false);
      if (name === 'DEN_WAY_ON') {
        DEN_ON.on = EMPRESS_WOODS_ON.on = true;
        const base = await both(buildJourney(1));
        DEN_WAY_ON.on = true;
        expect(await both(buildJourney(1))).not.toBe(base);
        return;
      }
      LATER[name].on = true;
      expect(await both(buildJourney(1))).not.toBe(STRETCHED[0]);
    });
});
