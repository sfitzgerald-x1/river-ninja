// The known list of the shimmer guard (shimmer.known.json), shared by its two test files: reading and writing it, comparing
// what is found with it, and the message. What the check is about and how to update the list: see shimmerScene.test.ts.
import { LIES_ON, sumKinds, type Kind, type Place } from './shimmerScene';

export const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
export const UPDATE_COMMAND = 'RN_SHIMMER_UPDATE=1 npx vitest run src/perf/shimmerScene.test.ts';
export const KNOWN_FILE = new URL('./shimmer.known.json', import.meta.url);

/** m²: a kind with less than this under 15 mm apart, over the whole journey, is not worth anyone's time. */
export const MIN_AREA = 0.05;
/** Either area of a known kind may grow by this factor plus this many m² before it counts: other work moves things a little.
 *  (Not the `tight` of a kind that flickers: see ROUNDING.) */
const GROWTH = 1.1;
const GROWTH_M2 = 0.1;
/** m²: `tight` of a kind that flickers may be above its entry by this much only. The file rounds to 0.01 m², so an entry can
 *  be half a cent below what was measured; the hair on top is for floating point (0.125 is stored as 0.13, 1.005 as 1). */
const ROUNDING = 0.005 + 1e-9;

/** An accepted kind, as shimmer.known.json lists it. */
interface KnownKind {
  /** those larger than a speck; at least 1 while the kind is there */
  places: number;
  /** m² under 15 mm apart */
  area: number;
  /** m² under 1 mm apart */
  tight: number;
  /** seen flickering in pictures of a moving camera: more of it than `tight` fails the test; 0 once it is repaired */
  flickers?: true;
}
export type KnownKinds = Record<string, KnownKind>;

interface Failure {
  name: string;
  now: Kind;
  /** absent when the kind is new */
  before?: KnownKind;
}

const outgrew = (now: number, before: number): boolean => now > before * GROWTH + GROWTH_M2;

/** Is there more of it under 1 mm apart than its entry allows? A kind that flickers has no slack. */
const isTighter = (now: Kind, before: KnownKind): boolean =>
  before.flickers ? now.tight > before.tight + ROUNDING : outgrew(now.tight, before.tight);

/** The kinds to compare with the list: those worth anyone's time, and what is known to flicker however little there is. */
export function kindsToJudge(places: readonly Place[], known: KnownKinds): Map<string, Kind> {
  return new Map([...sumKinds(places, 0)].filter(([name, { area }]) => area >= MIN_AREA || known[name]?.flickers));
}

/** The kinds that are not on the list, or have outgrown their entry in either area; the largest first. Vanished kinds
 *  are fine. */
export function newShimmer(kinds: ReadonlyMap<string, Kind>, known: KnownKinds): Failure[] {
  const failures: Failure[] = [];
  for (const [name, now] of kinds) {
    const before: KnownKind | undefined = known[name];
    if (!before || isTighter(now, before) || outgrew(now.area, before.area)) failures.push({ name, now, before });
  }
  return failures.sort((p, q) => q.now.tight - p.now.tight || q.now.area - p.now.area);
}

/** Is it a kind known to flicker, with more of it under 1 mm apart? (More between 1 and 15 mm was not what flickered.) */
export const flickersMore = ({ now, before }: Failure): boolean => before?.flickers === true && isTighter(now, before);

/** Only more of what is known to flicker fails the test; the rest is reported. */
export const mustFail = (failure: Failure): boolean => flickersMore(failure) || env.RN_SHIMMER_STRICT === '1';

/** The failure message, for someone who has never heard of this test. */
export function explain(failures: readonly Failure[]): string {
  const lines = failures.map(({ name, now, before }, i) => {
    const [a, b] = name.split(LIES_ON);
    const where = `(${[now.at.x, now.at.y, now.at.z].map((v) => v.toFixed(1)).join(', ')})`;
    const was = before ? `, was ${areasOf(before)}` : '';
    return [
      `${i + 1}. ${before ? 'GROWN' : 'NEW'}${before?.flickers ? ', KNOWN TO FLICKER' : ''}: ${a}`,
      `   lies on ${b}`,
      `   at x, y, z = ${where}${now.places > 1 ? ' (the largest place)' : ''}: ${areasOf(now)}${was}`,
    ].join('\n');
  });
  return [
    `Surfaces that newly lie in the same plane on the journey: ${failures.length}. They may flicker in the game.`,
    '',
    ...lines,
    '',
    'Reading the names: "forms:solid(dock)>landing>box" is a box drawn by landing(), called by solid() for the solid',
    'tagged "dock", in the mesh "forms". The routines are in src/render/world (forms.ts, architecture.ts, toll.ts,',
    'waymarks.ts, hamlet.ts). Both names can be the same: two parts of one kind then lie on each other.',
    '',
    'Why it flickers: both surfaces are drawn at (almost) the same distance from the camera, so rounding decides pixel by',
    'pixel which one is in front, and decides differently each time the camera moves. Under 1 mm apart it flickers from',
    'close by, between 1 and 15 mm only from far away (about 40 m for 1 mm, 100 m for 6 mm).',
    '',
    'How to repair it, best first:',
    '  1. Leave out the hidden face: do not draw the part that is covered anyway.',
    '  2. Give one side a real gap of 12 mm or more. (12 mm ended the flicker of the platform that led to this test. A gap',
    '     under 15 mm is still counted here: take it in as below once it is repaired.)',
    '  A polygonOffset is not enough, and it cannot work at all between two parts of one merged mesh (one material).',
    '',
    'If the pair is meant to be there, accept it and give the reason in the PR:',
    `  ${UPDATE_COMMAND}`,
  ].join('\n');
}

const areasOf = ({ tight, area, places }: Pick<KnownKind, 'tight' | 'area' | 'places'>): string =>
  `${tight.toFixed(2)} m2 under 1 mm and ${area.toFixed(2)} m2 under 15 mm apart, in ${places} ${places === 1 ? 'place' : 'places'}`;

/** Read the list. Entries written before `area` was counted have none: they get 0, so the kind is reported once. */
export function parseKnown(text: string): KnownKinds {
  const entries = JSON.parse(text) as Record<string, Omit<KnownKind, 'area'> & { area?: number }>;
  return Object.fromEntries(Object.entries(entries).map(([name, entry]) => [name, { ...entry, area: entry.area ?? 0 }]));
}

const toCents = (m2: number): number => Math.round(m2 * 100) / 100;

/** The list as it should be for `kinds`: sorted, areas to 0.01 m². A kind that flickers keeps its mark, also when it has
 *  vanished, and its `tight` only ever goes down; `area` and `places` do not make it fail and take the present value. */
export function listOf(kinds: ReadonlyMap<string, Kind>, before: KnownKinds = {}): KnownKinds {
  const flickering = Object.keys(before).filter((name) => before[name].flickers);
  const names = [...new Set([...kinds.keys(), ...flickering])].sort();
  const entries = names.map((name): [string, KnownKind] => {
    const now = kinds.get(name) ?? { places: 0, area: 0, tight: 0 };
    const entry = { places: now.places, area: toCents(now.area), tight: toCents(now.tight) };
    if (!before[name]?.flickers) return [name, entry];
    return [name, { ...entry, tight: Math.min(entry.tight, before[name].tight), flickers: true }];
  });
  return Object.fromEntries(entries);
}

/** One kind per line, so that a diff shows which ones changed. */
export function fileText(list: KnownKinds): string {
  const lines = Object.entries(list).map(([name, { places, area, tight, flickers }]) => {
    const mark = flickers ? ', "flickers": true' : '';
    return `  ${JSON.stringify(name)}: { "places": ${places}, "area": ${area}, "tight": ${tight}${mark} }`;
  });
  return lines.length ? `{\n${lines.join(',\n')}\n}\n` : '{}\n';
}

export function changesBetween(before: KnownKinds, after: KnownKinds): string {
  const added = Object.keys(after).filter((name) => !(name in before)).length;
  const removed = Object.keys(before).filter((name) => !(name in after)).length;
  const changed = Object.entries(after).filter(([name, now]) => {
    const old: KnownKind | undefined = before[name];
    return old && (old.places !== now.places || old.area !== now.area || old.tight !== now.tight);
  }).length;
  return `${added} added, ${removed} removed, ${changed} changed`;
}
