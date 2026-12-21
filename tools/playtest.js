// Playtest bots: they play the real rules and economy (rules.js) on a CPU copy of the simulation, far faster than real time.
//
//   node tools/playtest.js ladder [minutes=10] [dishLevel=2] [games=3]   income each particle set can sustain on a fixed dish, no upgrades
//   add  name.field=value  (e.g. coral.earn.rate=0.01, take.ash.moss.at=1) to try numbers without editing rules.js
//   node tools/playtest.js flow [dishLevel=1] [seed]             the designed early game by script: Moss, Coral boom and bust, clearing, Spark
//   node tools/playtest.js run <bot> [minutes=60] [seed]        a full game: unlocks, upgrades, dish growth
//   bots: balancer (spreads spending across particles, aims its taps), newest (only plants the latest unlock),
//         casual (a random tap every few seconds), mossonly (never unlocks anything: the baseline)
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
    this.rate = 0; this.sec = 0; this.inc = { parts: PARTICLES.map(() => 0), syn: EVENTS.map(() => 0), harmony: 1, total: 0 }; this.census = this.world.census(); this.crowd = 0;
    this.spent = { taps: 0, shop: 0 }; this.earned = 0; this.taps = PARTICLES.map(() => 0); this.milestones = [];
  }
  second() {                                        // one second of play: 10 generations, then income as the game computes it
    this.world.ev.fill(0);
    for (let i = 0; i < 10; i++) this.world.step();
    const c = this.census = this.world.census();
    this.inc = ECON.income(c, Array.from(this.world.ev, v => v / 10), this.unlocked, this.lv.yield);
    this.rate += (this.inc.total - this.rate) * 0.35;
    this.J += this.rate; this.earned += this.rate; this.sec++;
    this.crowd = PARTICLES.reduce((a, p, i) => a + (p && p.living ? c[i].n : 0), 0) / (Math.PI * this.world.R ** 2);
  }
  plant(k, x, y) {
    if (!this.unlocked[k] || !this.world.inDish(x | 0, y | 0)) return false;
    let cost = PARTICLES[k].cost;
    if (this.J < cost) { if (k === 1 && this.rate < 0.05) cost = 0; else return false; }
    this.J -= cost; this.spent.taps += cost; this.taps[k]++;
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
const earners = g => PARTICLES.map((p, i) => i).filter(i => g.unlocked[i] && PARTICLES[i].earn);
function shop(g) {                                  // every bot shops the same way, so runs differ only in how they plant
  const next = PARTICLES.map((p, i) => i).filter(i => i && !g.unlocked[i] && i <= g.maxUnlock).sort((a, b) => PARTICLES[a].unlock - PARTICLES[b].unlock)[0];   // cheapest locked particle
  if (next) g.unlock(next);
  if (g.crowd > 0.2) g.upgrade('dish');
  if (ECON.upgrades.yield.cost(g.lv.yield) < g.rate * 60) g.upgrade('yield');      // pays for itself within five minutes
  if (ECON.upgrades.seed.cost(g.lv.seed) < g.rate * 30) g.upgrade('seed');
}
function aim(g, k) {                                // where a sensible player would tap each particle
  const w = g.world, near = (cell, d = 3) => cell && [cell[0] + (w.rnd() * 2 - 1) * d, cell[1] + (w.rnd() * 2 - 1) * d];
  const id = PARTICLES[k].id;
  if (id === 'spark') return near(w.randomCell(idOf('coral'), 200), 1) || near(w.randomCell(idOf('moss')), 2) || near(w.randomCell(idOf('coral')), 1);
  if (id === 'moss' && w.rnd() < .5) { const dead = w.randomCell(idOf('coral'), 200); if (dead) return near(dead, 1); }   // clear dead Coral
  if (id === 'dew') return near(w.randomCell(idOf('moss')), 5) || w.randomSpot();
  if (id === 'ash') return near(w.randomCell(idOf('moss')), 4) || w.randomSpot();
  if (id === 'stone') return near(w.randomCell(idOf('coral')), 4) || w.randomSpot();
  return w.randomSpot();
}
const BOTS = {
  balancer(g, s) {                                  // half of income goes to planting, always the particle earning least
    shop(g);
    s.budget = (s.budget ?? g.J) + g.rate * 0.5;
    for (let taps = 0; taps < 2; taps++) {
      const list = earners(g).filter(k => PARTICLES[k].id !== 'spark' || g.census[idOf('coral')].n + g.census[idOf('moss')].n > 30);
      const area = Math.PI * g.world.R ** 2, CAP = { ash: 0.04, dew: 0.10 };   // a sensible player stops adding filler once there is plenty
      for (const id in CAP) if (g.census[idOf(id)].n > CAP[id] * area) { const at = list.indexOf(idOf(id)); if (at >= 0) list.splice(at, 1); }
      list.sort((a, b) => g.inc.parts[a] - g.inc.parts[b]);
      // Stone earns nothing itself: keep a little of it (up to 5% of the dish) beside Coral
      if (g.unlocked[idOf('stone')] && g.census[idOf('coral')].n > 50 && g.census[idOf('stone')].n < 0.05 * area) list.unshift(idOf('stone'));
      let k = list[0];                                // saves up for the particle earning least rather than settling for a cheaper one
      if (PARTICLES[k].cost > Math.min(s.budget, g.J)) k = g.rate < 0.05 ? 1 : 0;
      if (!k) break;
      const at = aim(g, k); if (!at) break;
      const before = g.J; if (g.plant(k, at[0], at[1])) s.budget -= before - g.J;
    }
  },
  newest(g, s) {                                    // only ever plants the latest unlock that earns (Moss when that is all there is)
    shop(g);
    s.budget = (s.budget ?? g.J) + g.rate * 0.5;
    const k = earners(g).pop();
    if (PARTICLES[k].cost <= Math.min(s.budget, g.J) || (k === 1 && g.rate < 0.05)) { const at = aim(g, k), before = g.J; if (at && g.plant(k, at[0], at[1])) s.budget -= before - g.J; }
  },
  casual(g) {                                       // one random tap every five seconds, anywhere
    shop(g);
    if (g.sec % 5) return;
    const list = PARTICLES.map((p, i) => i).filter(i => g.unlocked[i]), k = list[g.world.rnd() * list.length | 0], at = g.world.randomSpot();
    g.plant(k, at[0], at[1]) || g.plant(1, at[0], at[1]);
  },
  mossonly(g, s) { g.maxUnlock = 0; BOTS.balancer(g, s); },
};

// ---- reports ---------------------------------------------------------------------------------------------------
function ladder(minutes, dishLevel, seeds = 3) {
  console.log(`Ladder: balancer bot, dish level ${dishLevel}, no upgrades, ${minutes} game-minutes per stage, averaged over ${seeds} games. Income is the average over the second half.\n`);
  const order = PARTICLES.map((p, i) => i).filter(i => i).sort((a, b) => PARTICLES[a].unlock - PARTICLES[b].unlock);   // unlock order = price order
  let prev = 0;
  order.forEach((k, stage) => {
    let gross = 0, spend = 0, harmony = 0; const raw = PARTICLES.map(() => 0), taps = PARTICLES.map(() => 0);
    for (let seed = 1; seed <= seeds; seed++) {
      const g = new Game({ size: 256, dishLevel, joules: 300, unlockUpTo: 0, upgrades: false, maxUnlock: 0, seed: seed * 7 }), s = {};
      order.slice(0, stage + 1).forEach(i => g.unlocked[i] = true);
      let cnt = 0, spendStart = 0;
      for (let t = 0; t < minutes * 60; t++) {
        BOTS.balancer(g, s); g.second();
        if (t === minutes * 30) spendStart = g.spent.taps;
        if (t >= minutes * 30) { gross += g.rate; harmony += g.inc.harmony; cnt++; g.inc.parts.forEach((v, i) => raw[i] += v / g.inc.harmony); }
      }
      spend += g.spent.taps - spendStart; g.taps.forEach((v, i) => taps[i] += v);
    }
    const n = seeds * minutes * 30; gross /= n; spend /= n; harmony /= n;
    const net = gross - spend, p = PARTICLES[k];
    console.log(`+${p.name.padEnd(6)} gross ${gross.toFixed(0).padStart(5)}/s  taps cost ${spend.toFixed(0).padStart(4)}/s  net ${net.toFixed(0).padStart(5)}/s  ` +
      `${prev ? '×' + (net / prev).toFixed(2) : '     '}  harmony ×${harmony.toFixed(2)}  unlock (${fmt(p.unlock)}) pays back in ${p.unlock && net > prev ? (p.unlock / (net - prev) / 60).toFixed(1) + ' min' : '   -   '}  ` +
      `[before harmony: ${PARTICLES.map((q, i) => q && q.earn && raw[i] > 0 ? `${q.id} ${(raw[i] / n).toFixed(0)}` : '').filter(Boolean).join(' ')}; taps/min: ${PARTICLES.map((q, i) => q && taps[i] ? `${q.id} ${(taps[i] / seeds / minutes).toFixed(0)}` : '').filter(Boolean).join(' ')}]`);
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
//   Moss -> Coral boom and bust -> Moss clears the dead Coral -> Spark, then hands off to see if the burn cycle keeps itself going.
function flow(dishLevel, seed) {
  const g = new Game({ size: 256, dishLevel, joules: 1e9, unlockUpTo: 1, upgrades: false, seed }), w = g.world;
  const M = idOf('moss'), C = idOf('coral'), S = idOf('spark');
  const tap = (k, cell) => { const at = cell || w.randomSpot(); g.plant(k, at[0], at[1]); };
  const phases = [
    [0,   'MOSS: a Moss tap every 2 s',                                     t => { if (t % 2 === 0) tap(M); }],
    [120, 'CORAL: six Coral taps, then hands off',                          t => { if (t === 120) g.unlocked[C] = true; if (t < 126) tap(C); }],
    [300, 'CLEARING: a Moss tap on dead Coral every 3 s',                   t => { if (t % 3 === 0) tap(M, w.randomCell(C, 200)); }],
    [480, 'SPARK: four Spark taps on dead Coral and four Moss, then hands off', t => { if (t === 480) g.unlocked[S] = true; if (t < 484) { tap(S, w.randomCell(C, 200)); tap(M); } }],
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
  else if (mode === 'flow') flow(a === undefined ? 1 : +a, +b || 1);
  else if (mode === 'run' && BOTS[a]) run(a, +b || 60, +c || 1);
  else console.log('usage: node tools/playtest.js ladder [minutes] [dishLevel]  |  run <' + Object.keys(BOTS).join('|') + '> [minutes] [seed]');
}
module.exports = { Game, BOTS };
