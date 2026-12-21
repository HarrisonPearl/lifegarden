// usage: node tools/chain-check.js [dishRadius] [coralStarve] [sparkStarve] [levels] [mossGrowth] [eatChance]
// Quick feasibility check of a food chain on the existing engine: Moss grows alone, Coral spreads only by eating Moss,
// Spark spreads only by burning Coral; predators starve at a steady rate.
const { World, RULES } = require('./world.js');
const T = RULES.table, M = 1, C = 2, S = 3, ALL = 511;
const [R, cStarve, sStarve, levels] = [+process.argv[2] || 110, +process.argv[3] || 0.02, +process.argv[4] || 0.04, +process.argv[5] || 3];
for (const k of [M, C, S]) { T.birth[k] = 0; T.survive[k] = ALL; T.states[k] = 2; T.fade[k] = 0; T.feedBy[k] = 0; T.sustainBy[k] = 0; T.ageP[k] = 1; for (let a = 0; a < T.n; a++) T.take[k][a] = null; }
T.birth[M] = 510; T.birthP[M] = +process.argv[6] || 0.08;                                   // Moss creeps into any empty cell beside it
T.take[M][C] = { at: 1, p: +process.argv[7] || 0.35, into: C, alt: 0, altShare: 0, minAge: 0, ev: 0, evAlt: 0 }; T.fade[C] = cStarve;
T.take[C][S] = { at: 1, p: +process.argv[7] || 0.35, into: S, alt: 0, altShare: 0, minAge: 0, ev: 0, evAlt: 0 }; T.fade[S] = sStarve;
const w = new World(256, R, 5), n = () => w.census().slice(1, 4).map(c => c.n), area = Math.PI * R * R;
const drop = k => { const [x, y] = w.randomSpot(); w.blob(x, y, k, 5); };
for (let i = 0; i < 6; i++) drop(M);
let line = [], extinct = {};
for (let g = 1; g <= 6000; g++) {
  if (g === 300) for (let i = 0; i < 3; i++) drop(C);
  if (g === 1500 && levels >= 3) for (let i = 0; i < 3; i++) drop(S);
  w.step();
  if (g % 500 === 0) { const c = n(); line.push(`g${g}: moss ${(c[0] / area * 100).toFixed(0)}% coral ${(c[1] / area * 100).toFixed(0)}% spark ${(c[2] / area * 100).toFixed(0)}%`); }
}
console.log(`dish ${R * 2}, starve ${cStarve}/${sStarve}, levels ${levels}, moss growth ${process.argv[6]}, eat ${process.argv[7]}\n  ` + line.join('\n  '));
