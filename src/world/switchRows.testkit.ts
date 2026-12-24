// THE ROWS OF THE SWITCH TESTS, ONE FILE EACH: `./later/` (palaceOff.test.ts) and `./lateHooks/` (lateHooks.test.ts). A new switch adds a file, and
// no line that another change adds to as well. `node scripts/split-switches.mjs` raises the tests' least counts.

/** `./later/<NAME>.ts`: a switch that is off where palaceOff.test compares its pins */
export interface LaterEntry {
  name: string;
  sw: { on: boolean };
}

/** `./lateHooks/<slug>.ts`: a ground edit's switch; `points`: the least that must change, `by`: the least of the largest change, m */
export interface LateHookEntry {
  name: string;
  on: { on: boolean };
  points: number;
  by: number;
  [k: string]: unknown;
}

/** what `import.meta.glob(…, { eager: true })` found, by name; two entries of one name are a fault */
export function collectEntries<T extends { name: string }>(mods: Record<string, { default: T }>): T[] {
  const files = new Map<string, string>();
  const entries: T[] = [];
  for (const [file, { default: entry }] of Object.entries(mods)) {
    const first = files.get(entry.name);
    if (first !== undefined) throw new Error(`${first} and ${file} have the same name: ${entry.name}`);
    files.set(entry.name, file);
    entries.push(entry);
  }
  return entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
