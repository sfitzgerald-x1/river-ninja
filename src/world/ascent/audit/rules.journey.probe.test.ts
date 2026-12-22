// PROBE (arena audit; NOT a gate, skipped unless AUDIT_RULES=1): every `validateAscent` rule on the JOURNEY, one by one, with the
// journey's layout passed in — each prints its own finding count, what it had to look at, and which of today's-layout data it
// reads (a finding of such a rule is a FALSE-ALARM CANDIDATE until read by hand).
// The rules run from a COPY of ascent/validate.ts made when this runs (never committed, never stale): its private rules exported,
// `VL` settable, and `beyondSeal` re-made on the layout being validated (main's always walks today's path).
// AUDIT_RULES=1 SEEDS=1 [STRETCH=1] [ONLY=arenaProblems,ascentClosure] AUDIT_OUT=<dir> npx vitest run --maxWorkers=1 <this file>
import { afterAll, describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { ascentJourneyDraft } from '../../relief.draft';
import { chainOf, shrineProblems } from '../../shrines';
import { validateLevel } from '../../validate';
import { curtainProblems, validateWater, withFalls } from '../../water';
import { validateRocks } from '../../landforms';
import { legBudgetProblems } from '../../relief';
import { arenasOf, classOfSpawn, OPEN_FORTS } from '../arenas';
import { ascentShrineApproaches, GROVES, RELIEF_OF } from '../build';
import { pathChain } from '../closure';
import { buildJourney } from '../journey';
import { JOURNEY_STRETCH } from '../../stretch';
import { lineProblems } from '../lines';
import { env, files, HERE } from './node';
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const GEN = `${HERE}/.gen`;
const SRC = files.readFileSync(`${HERE}/../validate.ts`, 'utf8');
const PRIVATE = ['arenaProblems', 'heavyProblems', 'watchProblems', 'spawnProblems'];
async function copyOfRules(): Promise<B> {
  let s = SRC.replace(/from '(\.\.?)\//g, (_, d: string) => (d === '.' ? "from '../../" : "from '../../../"));
  // (from rn/world-stretch-pins on, `beyondSeal(seal, level)` walks the level's own chain: nothing to re-make there)
  const ownChain = SRC.includes('probesAtSeal');
  if (!ownChain) s = s.replace('beyondSeal, edgeSlack, pathChain,', 'chainArc, edgeSlack, pathChain,');
  if (!ownChain) s += `
function beyondSeal(seal: Box3): { x: number; y: number; z: number }[] {
  const chain = pathChain(VL);
  const s0 = chainArc(chain, (seal.min.x + seal.max.x) / 2, (seal.min.z + seal.max.z) / 2).s;
  const out: { x: number; y: number; z: number }[] = [];
  for (let s = s0 + 2; s <= s0 + 40; s += 2)
    for (let i = 1; i < chain.length; i++)
      if (chain[i].s >= s) { const a = chain[i - 1], b = chain[i], t = (s - a.s) / Math.max(1e-6, b.s - a.s); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }); break; }
  return out;
}
`;
  const priv = PRIVATE.filter((n) => !new RegExp(`^export function ${n}\\(`, 'm').test(SRC));
  s += `\nexport const setLayout = (l: AscentLayout): void => { VL = l; };\n${priv.length ? `export { ${priv.join(', ')} };\n` : ''}`;
  files.mkdirSync(GEN, { recursive: true });
  files.writeFileSync(`${GEN}/validate.copy.ts`, s);
  return import(/* @vite-ignore */ `${GEN}/validate.copy.ts`);
}
/** which of today's-layout data a rule's own source reads (its body, to the next top-level declaration) */
function todayData(fn: string): string[] {
  const i = SRC.search(new RegExp(`^(export )?function ${fn}\\(`, 'm'));
  if (i < 0) return [];
  const rest = SRC.slice(i + 10);
  const j = rest.search(/^(export |function |const |let |\/\*\*)/m);
  const body = rest.slice(0, j < 0 ? undefined : j);
  return ['ASCENT', 'LEGS', 'legAt(', 'PATH_BASE', 'STRUCTURE_SITES', 'SPAWN_GATE', 'inCorridor(', 'GROVES', 'pathChain('].filter((t) => body.includes(t));
}

describe.skipIf(!env.AUDIT_RULES)('PROBE: the validateAscent rules on the journey, one by one', () => {
  afterAll(() => files.rmSync(GEN, { recursive: true, force: true }));
  for (const seed of (env.SEEDS ?? '1').split(',').map(Number))
    it(`seed ${seed}`, { timeout: 7_200_000 }, async () => {
      const V = await copyOfRules();
      const OUT = env.AUDIT_OUT ?? '/tmp';
      files.mkdirSync(OUT, { recursive: true });
      const t0 = performance.now();
      // STRETCH=0 (the default here): the journey as main has it, whose layout is `ascentJourneyDraft()`; STRETCH=1: + 100 m (the
      // rules that read the LAYOUT then read the unstretched one: more false alarms)
      JOURNEY_STRETCH.on = env.STRETCH === '1';
      const L: Level = buildJourney(seed);
      JOURNEY_STRETCH.on = true;
      const layout = ascentJourneyDraft();
      V.setLayout(layout);
      const phys = new PhysicsWorld({ ...L, solids: L.solids.slice() });
      console.log(`RULES s${seed} built in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
      const cls = (c: string) => L.spawns.enemies.filter((e) => classOfSpawn(e) === c).length;
      const seals = L.forts.filter((f) => f.seal?.length).length;
      const shrines = L.checkpoints.filter((c) => c.shrine).length;
      const falls = (withFalls(L) as B).falls ?? [];
      // [rule, what it had to look at, run]
      const rules: [string, string, () => string[]][] = [
        ['arenaProblems', `${arenasOf(L).length} arenas`, () => V.arenaProblems(L, phys)],
        ['ascentClosure', `${arenasOf(L).filter((a) => !a.roofed && L.forts.find((f) => f.id === a.fortId)?.seal?.length).length} sealed arenas`, () => V.ascentClosure(L).problems],
        ['sectionQuietProblems', `${(L.sections ?? []).length} debug starts`, () => V.sectionQuietProblems(L, phys)],
        ['heavyProblems', `${cls('heavy')} heavies`, () => V.heavyProblems(L, phys)],
        ['watchProblems', `${cls('archer')} archers, ${L.spawns.enemies.filter((e) => e.watch).length} with watch points`, () => V.watchProblems(L, phys)],
        ['gateLeafProblems', `${L.forts.filter((f) => f.gate).length} gates`, () => V.gateLeafProblems(L, phys)],
        ['roofProblems', `${L.solids.filter((s) => (V.ROOFED_TAGS as string[]).includes(s.tag ?? '')).length} roofed solids`, () => V.roofProblems(L)],
        ['coplanarProblems', `${L.solids.length} solids`, () => V.coplanarProblems(L)],
        ['validateLevel', `${L.solids.length} solids, ${L.spawns.enemies.length} enemies, ${L.checkpoints.length} checkpoints`, () => validateLevel(L, { squadMin: 1, minCourtyard: 24, enclosure: false, gateRules: false, trunks: 'plain' })],
        ['ascentSealProblems', `${L.forts.filter((f) => f.gate && f.seal?.length).length} of ${seals} seals (it skips a fort with no gate)`, () => V.ascentSealProblems(L)],
        ['shrineProblems', `${shrines} shrines, ${ascentShrineApproaches(L).length} approaches`, () => shrineProblems(L, phys, chainOf(pathChain(layout)), ascentShrineApproaches(L), V.SHRINE_PENDING_FORTS, OPEN_FORTS)],
        ['shrineResumeProblems', `${shrines} shrines`, () => V.shrineResumeProblems(L)],
        ['lineProblems', `${(L.routes ?? []).length} routes`, () => lineProblems(L, phys, layout)],
        ['spawnProblems', '1 spawn', () => V.spawnProblems(L, phys)],
        ['grovePathProblems', `${(GROVES.get(L) ?? []).length} groves`, () => V.grovePathProblems(L)],
        ['campfireProblems', `${L.decor.filter((d) => d.kind === 'campfire').length} campfires`, () => V.campfireProblems(L, phys)],
        ['restingProblems', `${L.decor.length} decor`, () => V.restingProblems(L, phys)],
        ['validateWater', `${L.rivers.length} rivers, ${falls.length} falls`, () => validateWater(L, falls)],
        ['validateRocks', `${L.decor.filter((d) => d.kind === 'rock').length} rocks`, () => validateRocks(L)],
        ['reliefShapeProblems', `relief info ${RELIEF_OF.has(L)}`, () => V.reliefShapeProblems(L)],
        ['legProblems', `${L.decor.length} decor`, () => V.legProblems(L).problems],
        ['pathShapeProblems', "today's paths only (takes no level)", () => V.pathShapeProblems()],
        ['sectionProblems', `${(L.sections ?? []).length} sections`, () => V.sectionProblems(L)],
        ['pathWaterProblems', `${(L.paths ?? []).length} paths`, () => V.pathWaterProblems(L, phys)],
        ['bridgeProblems', `${V.bridgeDecks(L).length} bridge decks`, () => V.bridgeProblems(L, phys)],
        ['crossingProblems', `${(L.paths ?? []).length} paths`, () => V.crossingProblems(L, phys)],
        ['waterZoneProblems', `${L.zones.length} zones`, () => V.waterZoneProblems(L, phys)],
        ['pathCoverProblems', `${(L.paths ?? []).length} paths`, () => V.pathCoverProblems(L)],
        ['structureProblems', `${L.solids.length} solids`, () => V.structureProblems(L, phys).problems],
        ['boundaryZoneProblems', `${L.zones.length} zones`, () => V.boundaryZoneProblems(L, phys)],
        ['ascentWaterRunProblems', `${L.rivers.length} rivers`, () => V.ascentWaterRunProblems(L, phys)],
        ['pondMouthProblems', 'the pond', () => V.pondMouthProblems(L)],
        ['wetRockProblems', `${L.solids.length} solids`, () => V.wetRockProblems(L, phys)],
        ['curtainThrough', `${falls.length} falls`, () => V.curtainThrough(L, phys)],
        ['teachingHeavyProblems', '1 lone heavy', () => V.teachingHeavyProblems(L, phys)],
        ['fortProblems', `${L.forts.length} forts`, () => V.fortProblems(L, phys)],
        ['legBudgetProblems', `${L.solids.length} solids`, () => legBudgetProblems(L)],
        ['stairWedgeProblems', `${L.solids.filter((s) => s.tag === 'temple-step').length} treads`, () => V.stairWedgeProblems(L)],
      ];
      void curtainProblems;
      // (`ascentOrder` is order.journey.probe.test.ts)
      const only = env.ONLY?.split(',');
      const rows: B[] = [];
      for (const [name, visits, run] of rules) {
        if (only && !only.includes(name)) continue;
        const t = performance.now();
        let found: string[] = [], threw = '';
        try { found = run(); } catch (e) { threw = String((e as Error).message).slice(0, 200); }
        const today = todayData(name);
        const row = { seed, rule: name, visits, found: found.length, today, threw, seconds: +((performance.now() - t) / 1000).toFixed(1), findings: found };
        rows.push(row);
        files.writeFileSync(`${OUT}/rules-s${seed}.json`, JSON.stringify(rows, null, 1));
        console.log(`RULES s${seed} ${name}: ${threw ? `THREW ${threw}` : `${found.length} finding(s)`}; looked at ${visits}; ${today.length ? `false-alarm candidate (reads ${today.join(', ')})` : "reads no today's-layout data itself"}; ${row.seconds} s${found.slice(0, 3).map((q) => `\n      ${q.slice(0, 220)}`).join('')}`);
      }
      console.log(`RULES s${seed} total ${((performance.now() - t0) / 1000).toFixed(0)} s`);
      expect(rows.length).toBeGreaterThan(0);
    });
});
