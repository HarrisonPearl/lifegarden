// Food-chain check: releases each wild particle from rules.js in unlock order, on top of its prey, and prints how the
// dish settles after each release. A healthy chain keeps every link alive, with the newest the most common.
//   node tools/chain-check.js [dishRadius=68] [gensPerStage=2500] [name.field=value ...]
const { World, RULES } = require('./world.js');
const { PARTICLES, table: T, idOf } = RULES;
const args = process.argv.slice(2), pos = args.filter(a => !a.includes('='));
for (const kv of args.filter(a => a.includes('='))) {          // e.g. coral.fade=0.02  take.moss.coral.p=0.05
  const [path, v] = kv.split('='), k = path.split('.');
  if (k[0] === 'take') T.take[idOf(k[1])][idOf(k[2])][k[3]] = +v; else T[k[1]][idOf(k[0])] = +v;
}
const R = +pos[0] || 68, STAGE = +pos[1] || 2500, w = new World(256, R, 5), area = Math.PI * R * R;
const chain = PARTICLES.map((p, i) => i).filter(i => i && PARTICLES[i].wild).sort((a, b) => PARTICLES[a].unlock - PARTICLES[b].unlock);
const shares = () => { const c = w.census(); return chain.map(k => `${PARTICLES[k].id} ${(c[k].n / area * 100).toFixed(0)}%`).join('  '); };
console.log(`dish ${R * 2} wide, ${STAGE} generations per stage`);
chain.forEach((k, stage) => {
  for (let i = 0; i < 3; i++) { const at = (stage && w.randomCell(chain[stage - 1])) || w.randomSpot(); w.blob(at[0], at[1], k, 5); }
  const acc = chain.map(() => 0); let lows = chain.map(() => 1e9);
  for (let g = 1; g <= STAGE; g++) {
    w.step();
    if (g > STAGE / 2 && g % 10 === 0) { const c = w.census(); chain.forEach((q, j) => { acc[j] += c[q].n; lows[j] = Math.min(lows[j], c[q].n); }); }
  }
  const n = STAGE / 20;
  console.log(`+${PARTICLES[k].name.padEnd(6)} settles at  ` + chain.slice(0, stage + 1).map((q, j) => `${PARTICLES[q].id} ${(acc[j] / n / area * 100).toFixed(0)}% (low ${(lows[j] / area * 100).toFixed(0)}%)`).join('   '));
});
