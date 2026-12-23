// Pathfinding audit (owner, 2026-12-23: "a final test, tweaking and polish of the pathfinding … many different tests for
// all kinds of aspects and for any hidden bugs … monitor many different values"). Runs many scenarios and watches every
// Pokémon each tick with bug detectors, and measures values per scenario.
//
// Families:
//   A  every LAB scene × squad sets × nudged starts (the movement lab's own scenes)
//   B  random scenarios on generated maps: random Pokémon, sides and orders (move, move only, attack-move, attack,
//      box attack, patrol, hold, stop, Shift-queued chains), re-orders mid-walk, order spam, awkward points (cliffs,
//      water, trees, map edge, off the playable area, inside crowds), real fights (fainting, revives, recalls)
//   C  the normal game map with 100+ squads (the stress spawn), moving and then fighting
//   D  hand-made edge cases on the Lab map
//
// (detectors, values and scenarios: scripts/lab/auditCore.ts)
//
// Run: npx vite-node scripts/lab/audit.ts [families=A,B,C,D] [version=3] [quick=1] [det=1] [only=<id substring>]
//      [out=<file.json>] [samples=<n>] [trace=<member id> from=<tick> to=<tick> [dump=<tick>]]
import { writeFileSync } from 'node:fs';
import { configure, familyA, familyB, familyC, familyD, runScenario, type Hit, type Result, type Scenario } from './auditCore';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('='))) as Record<string, string>;
configure(args);
const FAMILIES = (args.families ?? 'A,B,C,D').split(',');
const VERSION = Number(args.version ?? 3);
const DET = !!args.det;

const results: Result[] = [];
const samples: Hit[] = [];
const list: Scenario[] = [
  ...(FAMILIES.includes('A') ? familyA() : []), ...(FAMILIES.includes('B') ? familyB() : []),
  ...(FAMILIES.includes('C') ? familyC() : []), ...(FAMILIES.includes('D') ? familyD() : []),
].filter((s) => !args.only || s.id.includes(args.only));

const t0 = Date.now();
for (const sc of list) {
  const { result: r, samples: got } = runScenario(sc, DET);
  results.push(r);
  samples.push(...got);
  const h = Object.entries(r.hits).map(([k, v]) => `${k}:${v}`).join(' ');
  const v = r.values, det = r.det;
  console.log(`${sc.id.padEnd(48)} ${h ? 'HITS ' + h.padEnd(30) : 'ok'.padEnd(35)} ms ${v.msAvg}/${v.msMax} walk ${v.lastWalk}s eff ${v.pathEff}/${v.pathEffMax} slow ${v.slow} flips/s ${v.flipsPerS} deep ${v.deep} fight ${v.fight} frozen ${v.frozen} recalls ${v.recalls} left ${v.walkersLeft}${det ? ' det ' + det : ''}`);
}

// summary
const byKind = new Map<string, number>();
for (const r of results) for (const [k, v] of Object.entries(r.hits)) byKind.set(k, (byKind.get(k) ?? 0) + v);
console.log(`\n${results.length} scenarios in ${((Date.now() - t0) / 1000).toFixed(0)} s, version ${VERSION}; hits by kind:`, Object.fromEntries(byKind));
for (const s of samples.slice(0, Number(args.samples ?? 40))) console.log(`  [${s.kind}] t${s.tick} ${s.what}`);
if (args.out) writeFileSync(args.out, JSON.stringify({ version: VERSION, results, samples }, null, 1));
