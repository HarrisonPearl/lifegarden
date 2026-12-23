// Coral dish with Vents, hands off for 30 minutes.  node tools/vent-check.js <dishLevel> <vents> [k=v ...]   env REPLACE=<seconds>: add a Vent that often
const { Game } = require('./playtest.js');
const { RULES } = require('./world.js');
const { idOf, table: T } = RULES, C = idOf('coral'), S = idOf('spark'), V = idOf('vent');
const lvl = +process.argv[2], vents = +process.argv[3], replace = +process.env.REPLACE || 0;
for (const kv of process.argv.slice(4)) { const [path, v] = kv.split('='), k = path.split('.'); if (k[0] === 'take') T.take[idOf(k[1])][idOf(k[2])][k[3]] = +v; else T[k[1]][idOf(k[0])] = +v; }
console.log(`dish level ${lvl}, ${vents} Vents${replace ? ', another every ' + replace + ' s' : ''} ${process.argv.slice(4).join(' ')}`);
for (let seed = 1; seed <= 4; seed++) {
  const g = new Game({ size: 256, dishLevel: lvl, joules: 1e9, unlockUpTo: 4, upgrades: false, seed }), w = g.world, area = Math.PI * w.R ** 2;
  const tap = (k, cell) => { const at = cell || w.randomSpot(); return g.plant(k, at[0], at[1]); };
  for (let t = 0; t < 60; t++) { if (t < 4) tap(C); g.second(); }
  for (let i = 0; i < vents; i++) tap(V);
  for (let t = 0; t < 3; t++) g.second();
  const vent0 = g.census[V].n;
  let sum = 0, coralSum = 0, minCoral = 1e9, fire = 0, burns = 0, low = false, dead = -1, ventGone = -1, erupt = 0, was = 0; const T_ = 1800, snap = [];
  for (let t = 1; t <= T_; t++) {
    if (replace && t % replace === 0) tap(V);
    g.second(); const c = g.census; sum += g.inc.total / g.inc.harmony; coralSum += c[C].n; minCoral = Math.min(minCoral, c[C].n);
    if (c[S].n) fire++; if (c[S].n >= 4 && !was) erupt++; was = c[S].n >= 4;
    const frac = c[C].n / area; if (frac < .3 && !low) { burns++; low = true; } if (frac > .6) low = false;
    if (!c[C].n && dead < 0) dead = t; if (!c[V].n && ventGone < 0) ventGone = t;
    if (t % 600 === 0) snap.push(`${t / 60}min coral ${(frac * 100).toFixed(0)}% vent ${c[V].n}`);
  }
  console.log(`  game ${seed}: income ${(sum / T_).toFixed(0)}/s; Coral avg ${(coralSum / T_ / area * 100).toFixed(0)}% (lowest ${(minCoral / area * 100).toFixed(1)}%${dead > 0 ? ', DIED OUT at ' + dead + ' s' : ''}); ${burns} big burns, ${erupt} eruptions, fire ${(fire / T_ * 100).toFixed(0)}% of the time; Vent ${vent0} cells, ${ventGone > 0 ? 'gone at ' + (ventGone / 60).toFixed(1) + ' min' : 'still there'} | ${snap.join(' | ')}`);
}
