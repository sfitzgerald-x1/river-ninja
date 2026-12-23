// THE LEVEL'S WHOLE RULE LIST ON THE FINISHED JOURNEY: a report. It prints what `validateLevel` (src/world/validate.ts) says about
// `buildJourney(seed)` on seeds 1, 2 and 3, grouped by rule. No rule is held here; only a list that did not come back fails.
//
// HOW TO READ THE PRINT
//  - `validateLevel` runs with its DEFAULT options, and those are the older map's: valley tree trunks, squads of 3 to 5, courts of 30 m,
//    climbable walls all round, one gate per fort. `validateAscent` (../ascent/validate.ts row 1792) switches these off for today's ascent.
//  - A count is a count of messages, and some rules stop early. All tree rules TOGETHER print 12 messages and then "… N more tree problems".
//    With the default options the trunk sizes will probably use up those 12, so a tree rule that is not printed has NOT been shown to hold.
//    Each bamboo density rule prints 4, decor rocks 6, slope decor 6. The rest is only counted in a "… N more" message.
//  - A rule's name here is its message with the numbers taken out, so one rule shows once per tag, kind or side it names.
//  - The body-scale water rules (row 368) run only with the option `fine`. They are off here.
//  - After an empty solid box (row 124) or broken terrain or bounds (rows 95 to 104) the list ends early.
//
// WHAT ALREADY RUNS THE LIST NEAR THE JOURNEY (each keeps only part of it)
//  - ../ascent/journeyGaps.test.ts row 159: the finished journey, long form only; keeps the gap messages, to drop a body in each gap.
//  - ../pursuitValidate.test.ts row 16: the finished journey, seed 1; keeps the pursuit messages.
//  - ../relief.journey.test.ts row 88: the default list, but on the terrain PREVIEW, before arenas, legs, palace and stretch. It leaves out
//    slope decor, the paddies' reeds and three trunk messages. Called "preview" below. It does not count as asking the finished level.
//
// THE TABLE. Judged from reading alone; nothing was run.
//  Row     = where validate.ts reports it (roofs.ts, slideTop.ts and phantom.ts where named).
//  Asked   = a test that asks the FINISHED journey; "part" = only some places, or a similar rule; "no" = none found.
//            J = ../ascent/journey.test.ts, P = ./palace/, A = ../ascent/.
//  Verdict = HOLDS: holds for the journey. OLDER: only meant for the older map. UNCLEAR: reading does not settle it.
//
// Row       | What it asks                                                     | Asked                               | Verdict
// ----------|------------------------------------------------------------------|-------------------------------------|--------
// TERRAIN AND BOUNDS
// 95-99     | The height grid has a valid size and only finite heights.        | no (preview)                        | HOLDS
// 96        | The grid is at most 4096 by 4096.                                | no (preview)                        | HOLDS
// 100       | The paint list is as long as the height list.                    | no (preview)                        | HOLDS
// 104       | The level's bounds are a real box.                               | no (preview)                        | HOLDS
// 105       | The bounds lie inside the terrain.                               | no (preview)                        | HOLDS
// 216       | A terrain cell is at least 0.5 m.                                | no (preview)                        | HOLDS
// 223       | The bounds reach 3 m or more below the lowest ground and top.    | no (preview)                        | HOLDS
// IDS, BOXES AND THE FALL-OUT ZONE
// 110       | No two records of a kind share an id.                            | yes: J 49                           | HOLDS
// 113, 114  | Every solid and zone is a real, finite box.                      | no (preview)                        | HOLDS
// 116       | No solid lies wholly outside the bounds.                         | no (preview)                        | UNCLEAR: the palace is placed after the stretch
// 120, 122  | A kill zone spans the bounds below the lowest ground.            | no (preview)                        | HOLDS: the stretch lengthens both
// SOLIDS
// 136       | Walls, posts, trunks and steps are sunk 0.5 m into the ground.   | part: ../lateEdits.test.ts 152      | UNCLEAR: ./cemetery.ts sinks its three trunks only 0.2 m; that should be told
// 138 (445) | No empty gap under 0.8 m between two solids.                     | part: A journeyGaps.test.ts 159-171 | UNCLEAR if meant: broken; that file notes 64 hits on seed 1, one of which held a body
// 152       | A fort's climbable faces are stone or vine.                      | no                                  | OLDER: the arenas' solids carry groups 101-104, not fort ids, so it sees none
// 153       | Vine solids are climbable and tagged vine.                       | no                                  | HOLDS
// 154       | A vine is one thin strand, flush on a sheer host, to its top     | no                                  | UNCLEAR: few vines, cut into the
//  1077-1138|   (nine messages).                                               |                                     |   gatehouse and the temple cliff
// 252       | No walkable top is thinner than 0.12 m.                          | no (preview)                        | UNCLEAR: rails, posts and copings came later
// TREES AND ROCKS
// 676       | Bamboo is never a solid.                                         | no (preview)                        | HOLDS
// 685       | Slope decor stands on 40 degrees or more, outside thickets.      | no (the preview leaves it out)      | UNCLEAR: ground was levelled after planting
// 697, 716  | Each tree has exactly one trunk solid, and each trunk one tree.  | part: ./gatesWood.test.ts 169       | UNCLEAR: trees and trunks are added and cleared late
// 707       | A trunk has the width of the valley's formula.                   | no                                  | OLDER: the journey uses World Art's trunk base
// 708       | A trunk is a cylinder.                                           | part: ./campWoods.test.ts 78        | HOLDS
// 709       | A trunk is wood.                                                 | part: ./campWoods.test.ts 78        | HOLDS
// 711       | A tree of 6 m or more can be climbed.                            | no (tests ask the opposite)         | OLDER: tree climbing was dropped
// 714       | A trunk's top follows the valley's height formula.               | no                                  | OLDER: every journey column is 1.8 m
// 742       | A trunk keeps 1.2 m from every other solid.                      | part: ./campWoods.test.ts 81,       | UNCLEAR
//           |                                                                  |   ./gatesWood.test.ts 205           |
// 753       | A trunk keeps 1 m from posts, patrols, checkpoints, the start.   | part: ./gatesWood.test.ts 217       | UNCLEAR
// 146 (1020)| A decor rock with no solid is at most 0.5 m tall.                | no (preview)                        | UNCLEAR: the legs and the palace add rocks
// ROOFS (roofs.ts; the table names its rows)
// 223-232   | The valley's named roof rows are whole and linked.               | no                                  | OLDER: runs only on the valley's name
// 238-265   | House roofs: reachable, 4 by 4 m, clear edges, no tight alleys.  | part: J 55-58 (legs' own roof rules)| OLDER: needs solids tagged house; the journey's houses have other tags
// 288-292   | A fort's upper parts form one circuit with two ways up.          | no                                  | OLDER: looks for fort ids as groups, as row 152
// THICKETS AND BAMBOO
// 802       | A thicket has one cane per 16 square metres.                     | part: ./campWoods.test.ts 127       | UNCLEAR
// 803       | A thicket is at least 3 m tall.                                  | no (preview)                        | HOLDS
// 805       | A thicket ends about 5 m over its lowest ground.                 | no (preview)                        | OLDER: the camp's dense growth is over 8 m on purpose
// 806       | A thicket keeps 1 m from patrols.                                | part: ./campWoods.test.ts 116       | UNCLEAR
// 807       | A thicket keeps 1.5 m from the main route.                       | no                                  | OLDER: the valley only
// 809       | No solid stands in, over or under a thicket.                     | no (preview)                        | UNCLEAR: the camp's growth is laid over its own trunks
// 811       | No thicket lies over water.                                      | no (preview)                        | UNCLEAR
// 815       | No grass zone lies mostly inside a thicket.                      | no (preview)                        | UNCLEAR
// 824       | Thickets cover 75 % of a grove's canes.                          | part: ./campWoods.test.ts 127 (60 %)| UNCLEAR
// 827       | A 1.6 m way runs through every grove, along x and along z.       | no (preview)                        | UNCLEAR: the camp's wood is meant to be pushed through
// 834       | No cane stands on a valley building site.                        | no                                  | OLDER: the valley only
// 877-910   | Canes: clump spacing, 1-3 to a clump, 0.7 per square metre.      | no (preview)                        | UNCLEAR: later plantings follow their own spacing
// 918, 921  | A grove's footpaths are free of canes, and it has a clearing.    | no                                  | UNCLEAR: canes planted later could stand on them
// PLACES A BODY STANDS (player start 225, checkpoints 226, debug starts 233, enemies 284, patrol points 288)
// 168, 169  | The place is finite and inside the bounds.                       | part: P shrines.test.ts 89,         | HOLDS
//           |                                                                  |   ./journeyWalk.test.ts 321         |
// 172, 173  | The feet rest on the ground under the centre, within 5 cm.       | part: P garrison.test.ts 88,        | UNCLEAR for enemies: the legs' rule
//           |                                                                  |   J 55-58 (within 0.3 m)            |   is looser, and ground moved late
// 177       | There is 1.9 m of free height.                                   | part: P garrison.test.ts 90,        | UNCLEAR
//           |                                                                  |   P shrines.test.ts 89 (1.7 m)      |
// 180       | Nobody stands in water deeper than he can wade.                  | part: J 55-58 (legs' squads)        | HOLDS
// 181       | Nobody stands in a deep-water or kill zone.                      | part: P shrines.test.ts 89          | UNCLEAR: return zones were added round the palace
// 197-212   | Start, checkpoints and debug starts are safe places to be put    | part: P shrines.test.ts 89 (four    | UNCLEAR for the plain checkpoints
//           |   back: level, dry, on firm support, away from hazards.          |   shrines), A shrineResume 26       |   and the debug starts
// 230       | No two debug starts share an id.                                 | no                                  | HOLDS
// 232       | A debug start's yaw is finite.                                   | no                                  | HOLDS
// SLIDE-OFF TOPS (slideTop.ts) AND DRAWN PIECES
// 238       | A slide-off top is 1.5 m wide or named; nobody is posted on one. | yes: P forecourt.test.ts 42         | HOLDS
// 239       | A drawn roof is empty and out of reach; paving lies flush.       | yes: P forecourt.test.ts 61         | HOLDS
// 240       | Every slide-off top has a clear way off.                         | yes: P forecourt.test.ts 44         | HOLDS
// SEALS, GATES AND ENEMIES
// 272       | No body starts inside a fort's seal.                             | no                                  | HOLDS
// 274       | No outsider starts inside a fort's gate.                         | no                                  | HOLDS
// 281       | An enemy id is a whole number from 2 to 9999.                    | part: P garrison.test.ts 66         | HOLDS
// 287       | A patrol has two points or more.                                 | no                                  | HOLDS
// 292       | A patrol leg can be walked: no step, drop, steep ground, solid   | no                                  | UNCLEAR
//           |   or deep water on it.                                           |                                     |
// 297       | A ninja group has 3 to 5 members.                                | no                                  | OLDER: lone and paired posts are intended
// 145       | Pursuing ambush groups are written correctly (phantom.ts).       | yes: ../pursuitValidate.test.ts 16  | HOLDS (asked on seed 1 only)
// FORTS
// 303-310   | Fort and boss name each other, and the boss is kind shogun.      | part: J 42, 60                      | HOLDS
// 312       | The court lies inside the fort's bounds.                         | part: A journeyA2.test.ts 154-155   | HOLDS
// 314       | The court is at least 30 by 30 m.                                | no                                  | OLDER: the King's is 28.8 m, the Shogun's 36 by 24
// 323       | The court's terrain is flat within 0.6 m.                        | part: A arenaRecords.test.ts 82     | UNCLEAR
//           |                                                                  |   (the floor at the centre only)    |
// 330       | A fort-interior zone covers the court.                           | no                                  | HOLDS: made from the same box
// 331 (501) | Climbable walls or entrances stand all round the court.          | no                                  | OLDER: the arenas are closed by rock and seals
// 332       | The boss stands inside his court.                                | no                                  | HOLDS
// 333       | A fort has an entrance.                                          | no                                  | HOLDS
// 334       | One ground opening, and the gate fills it exactly.               | part: ../gateJoints.test.ts 26      | OLDER: the King's fort is open; arenas have an entry and an exit
//  (604-652)|                                                                  |   (joints, by another rule)         |
// 336, 338  | No entrance is empty or blocked by a solid.                      | part: ./journeyWalk.test.ts 92      | HOLDS
// WATER
// 346, 347  | A river's lists have the same length, two points or more.        | no (preview)                        | HOLDS
// 344       | Rivers never rise and are never steeper than 10 degrees; each    | no (preview)                        | UNCLEAR: the stretch moves water
// 1158-1190 |   step between two reaches has exactly one fall.                 |                                     |   and falls after the preview
// 362       | The river bed lies below the water along its middle.             | no (preview)                        | UNCLEAR: ground was edited after the preview
// 368       | Deep-water zones fit a standing body's real depth (`fine` only). | no; not run here                    | UNCLEAR: ground and zones changed later
//  (553,554)|                                                                  |                                     |
// OTHER DECOR
// 375       | Decor stands inside the bounds.                                  | no (preview)                        | HOLDS
// 378       | Decor has a scale above zero.                                    | no (preview)                        | HOLDS
// 381       | A boat floats on a river.                                        | no (preview)                        | UNCLEAR
// 388       | A route marker's height is inside the bounds.                    | part: J 55-58 (flags and banners)   | HOLDS
// 394       | A brazier's fire sits on its stand.                              | no                                  | HOLDS
// 399       | All other decor stands on the ground.                            | part: P shrines.test.ts 116         | UNCLEAR: the paddies' reeds stand on the water on purpose
import { expect, it } from 'vitest';
import { buildJourney } from '../ascent/journey';
import { validateLevel } from '../validate';

const SEEDS = [1, 2, 3];
const SHOWN = 5;
/** a message with its numbers taken out: the rule it belongs to */
const ruleOf = (message: string): string => message.replace(/-?(?:\d+(?:\.\d+)?|\bInfinity\b)|\bNaN\b/g, '#');
const say = (line: string): void => console.log(`WHOLE ${line}`);

it('the whole of validateLevel on the finished journey, seeds 1, 2 and 3: printed by rule', { timeout: 3_600_000 }, () => {
  const listed: number[] = [];
  for (const seed of SEEDS) {
    let messages: string[];
    try {
      messages = validateLevel(buildJourney(seed));
    } catch (e) {
      say(`seed ${seed}: THREW ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
      continue;
    }
    if (Array.isArray(messages)) listed.push(seed);
    const rules = new Map<string, string[]>();
    for (const m of messages) {
      const rule = ruleOf(m);
      const same = rules.get(rule);
      if (same) same.push(m);
      else rules.set(rule, [m]);
    }
    say(`seed ${seed}: ${messages.length} messages, ${rules.size} rules`);
    for (const [rule, all] of [...rules].sort((a, b) => b[1].length - a[1].length)) {
      say(`seed ${seed}: ${all.length} × ${rule}`);
      for (const m of all.slice(0, SHOWN)) say(`seed ${seed}:     ${m}`);
    }
  }
  expect(listed, 'the seeds validateLevel returned a list on').toEqual(SEEDS);
});
