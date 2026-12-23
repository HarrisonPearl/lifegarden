// Moss map with Geodes, a Spark tap on Moss every <every> s for 10 minutes.  node tools/geode-check.js <dishLevel> <geodes> <every> [k=v ...]
const { Game } = require('./playtest.js');
const { RULES } = require('./world.js');
const { idOf, table: T, EVENTS } = RULES, M = idOf('moss'), S = idOf('spark'), G = idOf('geode'), B = EVENTS.findIndex(e => e && e.name === 'Burst');
const [lvl, geodes, every] = [+process.argv[2], +process.argv[3], +process.argv[4]];
for (const kv of process.argv.slice(5)) { const [path, v] = kv.split('='), k = path.split('.'); if (k[0] === 'take') T.take[idOf(k[1])][idOf(k[2])][k[3]] = +v; else if (k[0] === 'pay') EVENTS[B].pay = +v; else T[k[1]][idOf(k[0])] = +v; }
console.log(`dish level ${lvl}, ${geodes} Geodes, a Spark tap every ${every} s ${process.argv.slice(5).join(' ')}`);
for (let seed = 1; seed <= 3; seed++) {
  const g = new Game({ size: 256, dishLevel: lvl, joules: 1e9, unlockUpTo: 4, upgrades: false, seed }), w = g.world;
  const tap = (k, cell) => { const at = cell || w.randomSpot(); return g.plant(k, at[0], at[1]); };
  for (let t = 0; t < 150; t++) { if (t < 110 && t % 2 === 0) tap(M); g.second(); }
  for (let i = 0; i < geodes; i++) { const m = w.randomCell(M); tap(G, m && [m[0] + (w.rnd() * 2 - 1) * 8, m[1] + (w.rnd() * 2 - 1) * 8]); }
  for (let t = 0; t < 5; t++) g.second();
  const g0 = g.census[G].n; let rate = 0, lump = 0, bursts = 0, burstCells = 0, first = -1, lastN = g0; const T_ = 600, log = [];
  for (let t = 1; t <= T_; t++) {
    if (t % every === 1) tap(S, w.randomCell(M));
    g.second(); rate += (g.inc.total - g.lump) / g.inc.harmony; lump += g.lump / g.inc.harmony;
    if (w.ev[B]) { bursts++; burstCells += w.ev[B]; if (first < 0) first = t; }
    if (t % 150 === 0) { let full = 0, part = 0; for (const [y, x0, x1] of w.spans) for (let x = x0, i = y * w.N + x0; x <= x1; x++, i++) if (w.sp[i] === G && !w.st[i]) { if (w.age[i] >= 60) full++; else if (w.age[i] > 3) part++; } log.push(`${t / 60}min geode ${g.census[G].n} (${part} charging, ${full} full)`); }
  }
  console.log(`  game ${seed}: Geode cells ${g0} -> ${g.census[G].n}; ${bursts} bursts (${burstCells} cells), first at ${first} s; lump sums ${Math.round(lump)} J, steady income ${Math.round(rate)} J, total ${(Math.round((rate + lump) / T_ * 60))} J a minute | ${log.join(' | ')}`);
}
