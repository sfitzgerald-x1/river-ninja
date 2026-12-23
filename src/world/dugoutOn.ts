// THE DUGOUT's ONE SWITCH, in a file that imports nothing: the ground (`valleyDugout.ts`), the knight, the find and the forest's design (which
// keeps bamboo and hunters out of the bay) all follow it, and none of them has to import another for it. Every reader reads it AT THE CALL,
// never once at load time: a test may turn it on for one build only.
// OFF: the cliff is whole.
export const DUGOUT = { on: false };
