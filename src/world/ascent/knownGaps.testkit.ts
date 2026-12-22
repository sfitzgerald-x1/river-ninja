// WHAT THE VALIDATOR IS KNOWN TO SAY ABOUT TODAY'S OLD LAYOUT (`?level=ascent`; not the journey, which nobody but a test leaves for it): ONE gap, told
// twice. The Hollow Ronin's door has no ground under it there, so its floor is open over the whole width, and it meets the step behind it along a
// level edge only (`gateJoints.ts`). Named here ONCE for every test that expects that layout clean; the captain: no level fix.
const RONINS_DOOR = [
  /^fort 3's door: its floor is open over 4\.00 m, at \(4[0-3]\.\d\d, 46\.00, 117\.30\)/,
  /^fort 3's door and solid \d+ \(temple-step\) meet only at a level edge, at \(\d\d\.\d\d, 46\.0, 117\.00\)/,
];
/** the problems without those two, each taken away once. Anything else stays, a second one of the kind too; and if one of the two is missing, that is
 *  said, so that this exception does not outlive the gap */
export function exceptRoninsDoor(problems: readonly string[]): string[] {
  const rest = [...problems];
  for (const known of RONINS_DOOR) {
    const i = rest.findIndex((p) => known.test(p));
    if (i >= 0) rest.splice(i, 1);
    else rest.push(`the known gap under the Ronin's door on the old layout is no longer told (${known.source}): take its exception out`);
  }
  return rest;
}
