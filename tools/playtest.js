// Playtest bots: they play the real rules and economy (rules.js) on a CPU copy of the simulation, far faster than real time.
//
//   node tools/playtest.js ladder [minutes=10] [dishLevel=2] [games=3]   income each particle set can sustain on a fixed dish, no upgrades
//   add  name.field=value  (e.g. coral.earn.rate=0.01, take.ash.moss.at=1) to try numbers without editing rules.js
//   node tools/playtest.js burst [dishLevel=1] [seed]            Moss and Spark alone: one Spark dropped on a charged Moss map
//   node tools/playtest.js sustain [dishLevel=1] [games=5]       all three particles set up, then hands off: how long do they last?
//   node tools/playtest.js dew [dishLevel=1] [games=3] [secondsBetweenSparks]           Dew: the Moss burst with and without puddles, and a Coral dish split by a Dew cross
//   node tools/playtest.js run <bot> [minutes=60] [seed]        a full game: unlocks, upgrades, dish growth
//   bots: player (plays the three phases: Moss, then Coral cleared with Moss, then keeps a fire lit with Spark),
//         casual (a random tap every five seconds), mossonly (never unlocks anything: the baseline)
const { World, RULES } = require('./world.js');
const { PARTICLES, EVENTS, ECON, idOf } = RULES;
const fmt = n => n < 1000 ? n.toFixed(n < 10 ? 1 : 0) : n < 1e6 ? (n / 1e3).toFixed(1) + 'K' : (n / 1e6).toFixed(2) + 'M';

class Game {
  constructor({ size = 512, seed = 1, dishLevel = 0, joules = ECON.start, unlockUpTo = 1, upgrades = true, maxUnlock = PARTICLES.length - 1 } = {}) {
    this.radii = ECON.radii(size / 2 - 4);
    this.lv = { dish: dishLevel, yield: 0, seed: 0 };
    this.world = new World(size, this.radii[dishLevel], seed);
    this.J = joules; this.unlocked = PARTICLES.map((p, i) => i >= 1 && i <= unlockUpTo);
    this.allowUpgrades = upgrades; this.maxUnlock = maxUnlock;
    this.rate = 0; this.sec = 0; this.harmonyT = ECON.harmonyTimes(); this.inc = { parts: PARTICLES.map(() => 0), syn: EVENTS.map(() => 0), harmony: 1, total: 0 }; this.census = this.world.census(); this.crowd = 0;
    this.spent = { taps: 0, shop: 0 }; this.earned = 0; this.taps = PARTICLES.map(() => 0); this.milestones = [];
  }
  second() {                                        // one second of play: 10 generations, then income as the game computes it
    this.world.ev.fill(0);
    for (let i = 0; i < 10; i++) this.world.step();
    const c = this.census = this.world.census();
    this.inc = ECON.income(c, Array.from(this.world.ev, v => v / 10), this.unlocked, this.lv.yield, ECON.harmonyStep(this.harmonyT, c, 1));
    this.rate += (this.inc.total - this.rate) * 0.35;
    this.J += this.rate; this.earned += this.rate; this.sec++;
    this.crowd = PARTICLES.reduce((a, p, i) => a + (p && p.living ? c[i].n : 0), 0) / (Math.PI * this.world.R ** 2);
  }
  plant(k, x, y) {
    if (!this.unlocked[k] || !this.world.inDish(x | 0, y | 0)) return false;
    let cost = PARTICLES[k].cost;
    if (this.J < cost) { if (k === 1 && this.rate < 0.05) cost = 0; else return false; }
    this.J -= cost; this.spent.taps += cost; this.taps[k]++;
    this.harmonyT.fill(0);                          // seeding resets Harmony
    return this.world.plant(x, y, k, ECON.seedEnergy(this.lv.seed));
  }
  unlock(k) {
    const p = PARTICLES[k];
    if (!p || this.unlocked[k] || this.J < p.unlock) return false;
    this.J -= p.unlock; this.spent.shop += p.unlock; this.unlocked[k] = true;
    this.milestones.push({ sec: this.sec, what: 'unlock ' + p.name, rate: this.rate }); return true;
  }
  upgrade(id) {
    if (!this.allowUpgrades) return false;
    const u = ECON.upgrades[id], l = this.lv[id], max = id === 'dish' ? this.radii.length - 1 : u.max, cost = u.cost(l);
    if (l >= max || this.J < cost) return false;
    this.J -= cost; this.spent.shop += cost; this.lv[id]++;
    if (id === 'dish') { this.world.setRadius(this.radii[this.lv.dish]); this.milestones.push({ sec: this.sec, what: 'dish ' + this.radii[this.lv.dish] * 2 + ' wide', rate: this.rate }); }
    return true;
  }
}

// ---- bots ------------------------------------------------------------------------------------------------------
function shop(g) {                                  // every bot shops the same way
  const next = PARTICLES.map((p, i) => i).filter(i => i && !PARTICLES[i].hidden && !g.unlocked[i] && i <= g.maxUnlock).sort((a, b) => PARTICLES[a].unlock - PARTICLES[b].unlock)[0];   // cheapest locked particle
  if (next) g.unlock(next);
  if (g.crowd > 0.5) g.upgrade('dish');
  if (ECON.upgrades.yield.cost(g.lv.yield) < g.rate * 60) g.upgrade('yield');      // pays for itself within five minutes
  if (ECON.upgrades.seed.cost(g.lv.seed) < g.rate * 30) g.upgrade('seed');
}
const M_ = idOf('moss'), C_ = idOf('coral'), S_ = idOf('spark');
const BOTS = {
  player(g) {                                       // plays the three phases as designed
    shop(g);
    const w = g.world, c = g.census, area = Math.PI * w.R ** 2, tap = (k, at) => { at = at || w.randomSpot(); return g.plant(k, at[0], at[1]); };
    if (!g.unlocked[C_]) { if (g.sec % 2 === 0) tap(M_); return; }                 // phase 1: Moss
    if (c[C_].n < 0.3 * area) { if (g.sec % 2 === 0) tap(C_); return; }           // get Coral established, or reseed it after a burn
    if (g.unlocked[S_]) {                                                          // phase 3: burn Coral once it has died
      if (g.sec % 5 === 0) { const dead = w.randomCell(C_, 200); if (dead) tap(S_, dead); }
      return;
    }
    if (g.sec % 3 === 0) { const dead = w.randomCell(C_, 200); if (dead) tap(M_, dead); }   // phase 2: clear dead Coral with Moss
  },
  casual(g) {                                       // one random tap every five seconds, anywhere
    shop(g);
    if (g.sec % 5) return;
    const list = PARTICLES.map((p, i) => i).filter(i => g.unlocked[i]), k = list[g.world.rnd() * list.length | 0], at = g.world.randomSpot();
    g.plant(k, at[0], at[1]) || g.plant(1, at[0], at[1]);
  },
  mossonly(g) { g.maxUnlock = 0; BOTS.player(g); },
};

// ---- reports ---------------------------------------------------------------------------------------------------
function ladder(minutes, dishLevel, seeds = 3) {
  console.log(`Ladder: player bot, dish level ${dishLevel}, no upgrades, ${minutes} game-minutes per stage, averaged over ${seeds} games. Income is the average over the second half.\n`);
  const order = PARTICLES.map((p, i) => i).filter(i => i && !PARTICLES[i].hidden).sort((a, b) => PARTICLES[a].unlock - PARTICLES[b].unlock);   // unlock order = price order
  let prev = 0;
  order.forEach((k, stage) => {
    let gross = 0, spend = 0, harmony = 0, area = 1; const raw = PARTICLES.map(() => 0), taps = PARTICLES.map(() => 0), cells = PARTICLES.map(() => 0), syn = EVENTS.map(() => 0);
    for (let seed = 1; seed <= seeds; seed++) {
      const g = new Game({ size: 256, dishLevel, joules: 300, unlockUpTo: 0, upgrades: false, maxUnlock: 0, seed: seed * 7 }), s = {};
      order.slice(0, stage + 1).forEach(i => g.unlocked[i] = true);
      let cnt = 0, spendStart = 0;
      for (let t = 0; t < minutes * 60; t++) {
        BOTS.player(g, s); g.second();
        if (t === minutes * 30) spendStart = g.spent.taps;
        if (t >= minutes * 30) { gross += g.rate; harmony += g.inc.harmony; cnt++; area = Math.PI * g.world.R ** 2; g.census.forEach((c, i) => cells[i] += c.n); g.inc.syn.forEach((v, i) => syn[i] += v); }
      }
      spend += g.spent.taps - spendStart; g.taps.forEach((v, i) => taps[i] += v);
    }
    const n = seeds * minutes * 30; gross /= n; spend /= n; harmony /= n;
    const net = gross - spend, p = PARTICLES[k];
    console.log(`+${p.name.padEnd(6)} gross ${gross.toFixed(0).padStart(5)}/s  taps cost ${spend.toFixed(0).padStart(4)}/s  net ${net.toFixed(0).padStart(5)}/s  ` +
      `${prev ? '×' + (net / prev).toFixed(2) : '     '}  harmony ×${harmony.toFixed(2)}  unlock (${fmt(p.unlock)}) pays back in ${p.unlock && net > prev ? (p.unlock / (net - prev) / 60).toFixed(1) + ' min' : '   -   '}  ` +
      `[cells: ${PARTICLES.map((q, i) => q && cells[i] > 0 ? `${q.id} ${(cells[i] / n / area * 100).toFixed(0)}%` : '').filter(Boolean).join(' ')}; synergies: ${EVENTS.map((e, i) => e && syn[i] > 0 ? `${e.name} ${(syn[i] / n).toFixed(0)}` : '').filter(Boolean).join(' ') || '-'}; taps/min: ${PARTICLES.map((q, i) => q && taps[i] ? `${q.id} ${(taps[i] / seeds / minutes).toFixed(0)}` : '').filter(Boolean).join(' ')}]`);
    prev = net;
  });
}
function run(botName, minutes, seed) {
  const g = new Game({ size: 512, seed }), s = {}, bot = BOTS[botName];
  console.log(`Full game: ${botName} bot, ${minutes} game-minutes, seed ${seed}\n`);
  for (let t = 1; t <= minutes * 60; t++) {
    bot(g, s); g.second();
    if (t % (minutes > 60 ? 900 : 300) === 0) console.log(`${String(t / 60).padStart(4)} min  ${fmt(g.J).padStart(7)} J  ${fmt(g.rate).padStart(7)}/s  harmony ×${g.inc.harmony.toFixed(2)}  dish ${g.world.R * 2} (${(g.crowd * 100).toFixed(0)}% full)  yield lv ${g.lv.yield} seed lv ${g.lv.seed}  ` +
      PARTICLES.map((p, i) => p && g.unlocked[i] && g.inc.parts[i] > 0 ? `${p.id} ${(g.inc.parts[i] / g.inc.total * 100).toFixed(0)}%` : '').filter(Boolean).join(' '));
  }
  console.log('\nMilestones:'); for (const m of g.milestones) console.log(`  ${(m.sec / 60).toFixed(1).padStart(6)} min  ${m.what}  (income then ${fmt(m.rate)}/s)`);
  console.log(`\nEarned ${fmt(g.earned)}, spent ${fmt(g.spent.taps)} on taps and ${fmt(g.spent.shop)} in the shop. Taps: ` + PARTICLES.map((p, i) => p && g.taps[i] ? `${p.id} ${g.taps[i]}` : '').filter(Boolean).join(', '));
}
// The early game as designed, played by script on a small dish with free unlocks and no upgrades:
//   Moss -> Coral boom and bust -> Moss clears the dead Coral -> Spark burns dead Coral and the player reseeds it.
function flow(dishLevel, seed) {
  const g = new Game({ size: 256, dishLevel, joules: 1e9, unlockUpTo: 1, upgrades: false, seed }), w = g.world;
  const M = idOf('moss'), C = idOf('coral'), S = idOf('spark');
  const tap = (k, cell) => { const at = cell || w.randomSpot(); g.plant(k, at[0], at[1]); };
  const phases = [
    [0,   'MOSS: a Moss tap every 2 s',                                     t => { if (t % 2 === 0) tap(M); }],
    [120, 'CORAL: six Coral taps, then hands off',                          t => { if (t === 120) g.unlocked[C] = true; if (t < 126) tap(C); }],
    [300, 'CLEARING: a Moss tap on dead Coral every 3 s',                   t => { if (t % 3 === 0) tap(M, w.randomCell(C, 200)); }],
    [480, 'SPARK: a Spark tap on dead Coral every 5 s, and a Coral tap every 2 s whenever Coral covers under a third of the dish', t => { g.unlocked[S] = true; const area = Math.PI * w.R ** 2; if (g.census[C].n < area * .3) { if (t % 2 === 0) tap(C); } else if (t % 5 === 0) { const dead = w.randomCell(C, 200); if (dead) tap(S, dead); } }],
    [1500, 'end', () => {}],
  ];
  console.log(`Flow test, dish ${w.R * 2} wide. Income is Joules per second before tap costs.\n`);
  let sum = 0, cnt = 0, phase = -1;
  for (let t = 0; t < 1500; t++) {
    if (phases[phase + 1][0] === t) { phase++; console.log('-- ' + phases[phase][1]); }
    phases[phase][2](t); g.second(); sum += g.inc.total; cnt++;
    if ((t + 1) % (t < 480 ? 60 : 60) === 0) {
      const c = g.census, avgAge = c[C].n ? c[C].age / c[C].n : 0;
      console.log(`${String(t + 1).padStart(4)} s  income ${(sum / cnt).toFixed(0).padStart(5)}  cells: moss ${String(c[M].n).padStart(4)} coral ${String(c[C].n).padStart(5)} (avg age ${avgAge.toFixed(0).padStart(3)}) spark ${String(c[S].n).padStart(4)}   from: ` +
        PARTICLES.map((p, i) => p && g.inc.parts[i] >= 0.5 ? `${p.id} ${g.inc.parts[i].toFixed(0)}` : '').concat(EVENTS.map((e, i) => e && g.inc.syn[i] >= 0.5 ? `${e.name} ${g.inc.syn[i].toFixed(0)}` : '')).filter(Boolean).join(', '));
      sum = 0; cnt = 0;
    }
  }
}
// Moss and Spark alone: grow a dotted map of Moss, let it settle and charge, then drop one Spark on it and watch second by second.
function burst(dishLevel, seed) {
  const g = new Game({ size: 256, dishLevel, joules: 1e9, unlockUpTo: 1, upgrades: false, seed }), w = g.world, M = idOf('moss'), S = idOf('spark');
  g.unlocked[S] = true;
  const charged = () => { let n = 0; for (const [y, x0, x1] of w.spans) for (let x = x0, i = y * w.N + x0; x <= x1; x++, i++) if (w.sp[i] === M && !w.st[i] && w.age[i] >= RULES.table.mature[M]) n++; return n; };
  for (let t = 0; t < 180; t++) { if (t < 110 && t % 2 === 0) { const at = w.randomSpot(); g.plant(M, at[0], at[1]); } g.second(); }
  console.log(`Burst test, dish ${w.R * 2} wide: ${g.census[M].n} Moss cells settled (${charged()} charged), income ${g.inc.total.toFixed(0)}/s. One Spark tap on Moss, then nothing.`);
  const K = EVENTS.findIndex(e => e && e.name === 'Kindling'), base = g.inc.total;
  for (let round = 1; round <= 6; round++) {
    const at = w.randomCell(M), mossBefore = g.census[M].n; g.plant(S, at[0], at[1]);
    let extra = 0, peak = 0, peakIncome = 0, last = 0, kindled = 0, line = [];
    for (let t = 1; t <= 70; t++) {
      g.second(); extra += g.inc.total - base; kindled += w.ev[K]; peak = Math.max(peak, g.census[S].n); peakIncome = Math.max(peakIncome, g.inc.total); if (g.census[S].n) last = t;
      if (round === 1 && (t <= 10 || t % 5 === 0)) line.push(`      +${String(t).padStart(2)} s  income ${g.inc.total.toFixed(0).padStart(5)}/s  sparks ${String(g.census[S].n).padStart(4)}  moss ${g.census[M].n} (${charged()} charged)`);
    }
    console.log(`  tap ${round}: burst earned ${extra.toFixed(0).padStart(5)} J, peak income ${peakIncome.toFixed(0).padStart(4)}/s, peak sparks ${String(peak).padStart(4)}, lasted ${String(last).padStart(2)} s, sparks thrown ${String(kindled).padStart(5)}, moss ${mossBefore} -> ${g.census[M].n}`);
    if (line.length) console.log(line.join('\n'));
  }
}
// Can a dish with all three particles keep itself going with no seeding? Sets one up by script, then goes hands off
// and reports how long all three stay alive and what Harmony reaches.
function sustain(dishLevel, games) {
  const M = idOf('moss'), C = idOf('coral'), S = idOf('spark');
  console.log(`Sustain test, dish level ${dishLevel}: Moss map, then Coral, then Sparks; hands off from then on (up to 10 minutes).`);
  for (let seed = 1; seed <= games; seed++) {
    const g = new Game({ size: 256, dishLevel, joules: 1e9, unlockUpTo: 3, upgrades: false, seed }), w = g.world;
    const tap = (k, cell) => { const at = cell || w.randomSpot(); g.plant(k, at[0], at[1]); };
    for (let t = 0; t < 100; t++) { if (t < 60 && t % 2 === 0) tap(M); g.second(); }
    for (let t = 0; t < 30; t++) { if (t < 3) tap(C); g.second(); }
    for (let i = 0; i < 3; i++) tap(S, w.randomCell(C) || w.randomCell(M));
    let all3 = 0, two = 0, peak = 1, first = '';
    for (let t = 1; t <= 600; t++) {
      g.second(); const c = g.census, present = [M, C, S].filter(k => c[k].n > 0).length;
      if (present === 3 && all3 === t - 1) all3 = t;
      if (present >= 2 && two === t - 1) two = t;
      if (!first && present < 3) first = [M, C, S].filter(k => !c[k].n).map(k => PARTICLES[k].name).join('+') + ' died out';
      peak = Math.max(peak, g.inc.harmony);
    }
    const c = g.census;
    console.log(`  game ${seed}: all three lasted ${String(all3).padStart(3)} s (${first || 'never broke'}), two or more lasted ${String(two).padStart(3)} s, peak Harmony ×${peak.toFixed(2)}, at the end: moss ${c[M].n} coral ${c[C].n} spark ${c[S].n}`);
  }
}
// Dew tests. A: the Moss-and-Spark burst with and without Dew puddles among the Moss. B: a Coral dish split into
// quarters by a cross of Dew, lit in one quarter, then hands off.
function dewTest(dishLevel, games, every = 70, partB = true) {
  const M = idOf('moss'), C = idOf('coral'), S = idOf('spark'), D = idOf('dew'), Q = EVENTS.findIndex(e => e && e.name === 'Quenching'), K = EVENTS.findIndex(e => e && e.name === 'Kindling');
  const setup = seed => { const g = new Game({ size: 256, dishLevel, joules: 1e9, unlockUpTo: 4, upgrades: false, seed }); return g; };
  const tap = (g, k, cell) => { const at = cell || g.world.randomSpot(); return g.plant(k, at[0], at[1]); };
  console.log(`A. Burst: Moss map, one Spark tap every ${every} s, six taps. Dish level ${dishLevel}.`);
  for (const dewTaps of [0, 10, 25]) {
    const syn = EVENTS.map(() => 0); let mossPeak = 0;
    let earned = 0, quench = 0, kindle = 0, dewLeft = 0, dewStart = 0, mossEnd = 0, duds = 0, n = 0;
    for (let seed = 1; seed <= games; seed++) {
      const g = setup(seed), w = g.world;
      for (let t = 0; t < 150; t++) { if (t < 110 && t % 2 === 0) tap(g, M); g.second(); }
      for (let i = 0; i < dewTaps; i++) { const m = w.randomCell(M); tap(g, D, m && [m[0] + (w.rnd() * 2 - 1) * 7, m[1] + (w.rnd() * 2 - 1) * 7]); }
      for (let t = 0; t < 45; t++) g.second();
      const base = g.inc.total / g.inc.harmony; dewStart += g.census[D].n;
      for (let round = 0; round < 6; round++) {
        tap(g, S, w.randomCell(M)); let e = 0;
        for (let t = 0; t < every; t++) { g.second(); e += g.inc.total / g.inc.harmony - base; quench += w.ev[Q] * EVENTS[Q].pay / 10; kindle += w.ev[K] * EVENTS[K].pay / 10; EVENTS.forEach((ev, id) => { if (ev) syn[id] += w.ev[id] * ev.pay / 10; }); mossPeak = Math.max(mossPeak, g.census[M].n); }
        earned += e; n++; if (e < 100) duds++;
      }
      dewLeft += g.census[D].n; mossEnd += g.census[M].n;
    }
    console.log(`  ${String(dewTaps).padStart(2)} Dew taps: ${(earned / n / every * 60).toFixed(0).padStart(5)} J a minute; average burst ${(earned / n).toFixed(0).padStart(5)} J before Harmony (${EVENTS.map((ev, id) => ev && syn[id] ? `${ev.name} ${(syn[id] / n).toFixed(0)}` : '').filter(Boolean).join(', ')}), duds ${duds}/${n}, Dew cells ${(dewStart / games).toFixed(0)} -> ${(dewLeft / games).toFixed(0)}, Moss at end ${(mossEnd / games).toFixed(0)} (peak ${mossPeak})`);
  }
  if (!partB) return;
  console.log(`B. Firebreak: Coral dish, then lit in one spot and left alone for 10 minutes.`);
  for (const cross of [false, true]) {
    for (let seed = 1; seed <= games; seed++) {
      const g = setup(seed), w = g.world, h = w.N / 2;
      for (let t = 0; t < 90; t++) { if (t < 4) tap(g, C); g.second(); }
      if (cross) for (let d = -w.R; d <= w.R; d++) for (let th = -1; th <= 0; th++) for (const [x, y] of [[h + d, h + th], [h + th, h + d]]) if (w.inDish(x | 0, y | 0)) { const i = (y | 0) * w.N + (x | 0); w.sp[i] = D; w.st[i] = 0; w.age[i] = 0; }
      for (let t = 0; t < 10; t++) g.second();
      const coralBefore = g.census[C].n;
      for (let i = 0; i < 2; i++) { const cell = w.randomCell(C); tap(g, S, cell); }
      let minCoral = coralBefore, sparkLast = 0, both = 0;
      for (let t = 1; t <= 600; t++) { g.second(); minCoral = Math.min(minCoral, g.census[C].n); if (g.census[S].n) sparkLast = t; if (g.census[S].n && g.census[C].n) both = t; }
      console.log(`  ${cross ? 'Dew cross' : 'no Dew   '} game ${seed}: Coral ${coralBefore} -> lowest ${minCoral} -> ${g.census[C].n} at the end; Sparks lasted ${sparkLast} s; Dew left ${g.census[D].n}`);
    }
  }
}
if (require.main === module) {
  // overrides for trying numbers without editing rules.js, e.g.  coral.earn.rate=0.01  spark.cost=60
  for (const kv of process.argv.slice(2).filter(x => x.includes('='))) {
    const [path, v] = kv.split('='), keys = path.split('.');
    if (keys[0] === 'take') { RULES.table.take[idOf(keys[1])][idOf(keys[2])][keys[3]] = +v; continue; }
    if (keys.length === 2 && Array.isArray(RULES.table[keys[1]])) RULES.table[keys[1]][idOf(keys[0])] = +v;
    if (keys[1] === 'density') RULES.table.sproutP[idOf(keys[0])] = +v;
    let o = PARTICLES[idOf(keys[0])];
    for (const k of keys.slice(1, -1)) o = o[k];
    o[keys[keys.length - 1]] = +v;
  }
  const [mode, a, b, c] = process.argv.slice(2).filter(x => !x.includes('='));
  if (mode === 'ladder') ladder(+a || 10, b === undefined ? 2 : +b, +c || 3);
  else if (mode === 'dew') dewTest(a === undefined ? 1 : +a, +b || 3, +c || 70, !c);
  else if (mode === 'sustain') sustain(a === undefined ? 1 : +a, +b || 5);
  else if (mode === 'burst') burst(a === undefined ? 1 : +a, +b || 1);
  else if (mode === 'flow') flow(a === undefined ? 1 : +a, +b || 1);
  else if (mode === 'run' && BOTS[a]) run(a, +b || 60, +c || 1);
  else console.log('usage: node tools/playtest.js ladder [minutes] [dishLevel]  |  run <' + Object.keys(BOTS).join('|') + '> [minutes] [seed]');
}
module.exports = { Game, BOTS };
