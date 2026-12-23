// What `vite build` runs to make the prebuilt levels (vite.config.ts prebuiltLevels). ONE entry, on purpose: each
// `runnerImport` call loads its own copy of every module, and a level's stretch record lives in a module-level WeakMap
// (`STRETCH_OF`), so the code that builds a level and the code that writes it must share one module graph.
// (The ground its barred gates search needs no care here: `prebuiltJson` has it searched itself.)
export { buildAscent, buildJourney } from '../world';
export { prebuiltJson } from './prebuiltLevel';
