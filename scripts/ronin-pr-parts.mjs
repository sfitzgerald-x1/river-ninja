// Final #520 run (51377963196): divide the retained serial cases into ~625 s per worker.
// Keep the old-ridge controls with their searches: they reuse the seed's level and results.
export const roninProof = 'src/world/roninLedge.test.ts';
const seeds = (suite, ...ids) => ids.map((id) => `${suite} > seed ${id}`);
const ledge = (...ids) => seeds("the ledge outside the Ronin's fort is closed", ...ids);
const corners = (...ids) => seeds('the two corners only a placed body can stand in', ...ids);
export const roninFirst = [
  ...ledge(1, 100),
  ...seeds('the control: he can stand on the old ledge without the ridge, and not with it', 1, 100),
  ...corners(1),
  ...seeds("the Hollow Ronin's reference fights are identical with the ledge closed", 1),
];
export const roninRest = [
  ...ledge(2, 3),
  ...corners(2, 3, 100),
  ...seeds('the places the reach pins gained: he rests there as before, and gets nowhere new from them', 1),
  'the stones as drawn > stay inside their solids; at the sides they end at most 2.5 m under the top (this ridge only)',
];

export function roninPartPolicy(part, { required = [], optional = {} } = {}) {
  const first = new Set(roninFirst);
  const exclude = (name) => first.has(name) !== (part === 1);
  return {
    required: [...new Set([...required, ...roninFirst, ...roninRest])].filter((name) => !exclude(name)),
    optional: Object.fromEntries(Object.entries(optional).filter(([name]) => !exclude(name))),
    exclude,
  };
}
