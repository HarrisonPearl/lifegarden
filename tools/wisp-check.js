// Coral dish with Moss, Dew on the Moss and a first fire, then hands off for 20 minutes.  node tools/wisp-check.js <dishLevel> [k=v ...]
const { Game } = require('./playtest.js');
const { RULES } = require('./world.js');
const { idOf, table: T } = RULES, M = idOf('moss'), C = idOf('coral'), S = idOf('spark'), D = idOf('dew'), W = idOf('wisp'), L = idOf('litwisp');
const lvl = +process.argv[2];
for (const kv of process.argv.slice(3)) { const [path, v] = kv.split('='), k = path.split('.'); if (k[0] === 'take') T.take[idOf(k[1])][idOf(k[2])][k[3]] = +v; else T[k[1]][idOf(k[0])] = +v; }
console.log(`dish level ${lvl} ${process.argv.slice(3).join(' ')}`);
for (let seed = 1; seed <= 4; seed++) {
  const g = new Game({ size: 256, dishLevel: lvl, joules: 1e9, unlockUpTo: 6, upgrades: false, seed }), w = g.world, area = Math.PI * w.R ** 2;
  const tap = (k, cell) => { const at = cell || w.randomSpot(); return g.plant(k, at[0], at[1]); };
  for (let t = 0; t < 60; t++) { if (t < 30 && t % 2 === 0) tap(M); g.second(); }               // Moss first
  for (let t = 0; t < 40; t++) { if (t < 3) tap(C); g.second(); }                                // then Coral
  for (let i = 0; i < 6; i++) { const m = w.randomCell(M); if (m) tap(D, m); }                   // Dew on Moss
  if (!process.env.NOFIRE) for (let i = 0; i < 2; i++) tap(S, w.randomCell(C) || undefined);       // one fire to start
  const relight = +process.env.RELIGHT || 0;
  let sum = 0, coralSum = 0, minCoral = 1e9, fire = 0, wispSum = 0, dead = -1, wispGone = -1, litSum = 0; const T_ = 1200, snap = [];
  for (let t = 1; t <= T_; t++) {
    if (relight && t % relight === 0) for (let i = 0; i < 2; i++) { const d = w.randomCell(C, 200); if (d) tap(S, d); }   // optional: the player lights dead Coral now and then
    g.second(); const c = g.census; sum += g.inc.total / g.inc.harmony; coralSum += c[C].n; minCoral = Math.min(minCoral, c[C].n);
    if (c[S].n) fire++; wispSum += c[W].n + c[L].n; litSum += c[L].n;
    if (!c[C].n && dead < 0) dead = t; if (!(c[W].n + c[L].n + c[D].n) && wispGone < 0) wispGone = t;
    if (t % 300 === 0) snap.push(`${t / 60}min coral ${(c[C].n / area * 100).toFixed(0)}% moss ${c[M].n} wisps ${c[W].n}+${c[L].n}lit dew ${c[D].n}`);
  }
  console.log(`  game ${seed}: income ${(sum / T_).toFixed(0)}/s; Coral avg ${(coralSum / T_ / area * 100).toFixed(0)}% (lowest ${(minCoral / area * 100).toFixed(1)}%${dead > 0 ? ', DIED OUT at ' + dead + ' s' : ''}); fire ${(fire / T_ * 100).toFixed(0)}% of the time; Wisps avg ${(wispSum / T_).toFixed(0)} (${wispGone > 0 ? 'all gone at ' + wispGone + ' s' : 'still there'}) | ${snap.join(' | ')}`);
}
