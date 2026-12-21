// Particle rules. Shared by the game (index.html) and the offline tools (tools/), so anything tuned with the bots
// is exactly what the game runs.
//
// The game is a food chain. Moss grows by itself. Every later particle spreads only by consuming the one before it,
// and starves at a steady rate. Releasing a new predator tames the previous one and lets its prey rebound.
//   birth / survive   neighbour counts (of its own kind) at which an empty cell is born / a living cell stays alive
//   birthP   chance that a permitted birth actually happens each generation (how fast it creeps)
//   fade     chance per generation that a living cell dies on its own (starvation)
//   states   > 2 means dying cells fade through extra stages
//   density, sproutMax   how a tapped seed branches: chance to spread into each neighbour, and how crowded it may get
//   cost     Joules per tap;  unlock: Joules to unlock
//   living   counts towards how full the dish is;  wild: part of the food chain (the bots keep it stocked)
//   earn     { by: 'cell', rate }  Joules per second per living cell
(function (root) {
  const ALL = '012345678';
  const PARTICLES = [
    null,
    { id: 'moss', name: 'Moss', birth: '12345678', birthP: .12, survive: ALL, fade: .01, states: 2, hue: .62, sat: 1, val: 1, ageShift: .3,
      density: .8, sproutMax: 8, cost: 5, unlock: 0, living: true, wild: true, earn: { by: 'cell', rate: .004 },
      blurb: 'Grows by itself into any open space. Everything else lives off it.', earns: 'a little for every living cell' },
    { id: 'coral', name: 'Coral', birth: '', survive: ALL, fade: .012, states: 2, hue: .14, sat: 1, val: 1, ageShift: .2,
      density: .8, sproutMax: 8, cost: 40, unlock: 2500, living: true, wild: true, earn: { by: 'cell', rate: .004 },
      blurb: 'Spreads only by eating Moss, and starves without it. Plant it on Moss.', earns: 'each time it eats Moss' },
    { id: 'spark', name: 'Spark', birth: '', survive: ALL, fade: .02, states: 4, hue: .88, sat: 1, val: 1, ageShift: .3,
      density: .8, sproutMax: 8, cost: 60, unlock: 40000, living: true, wild: true, earn: { by: 'cell', rate: .004 },
      blurb: 'Spreads only by burning Coral, and dies out without it. Tames Coral so Moss can recover. Plant it on Coral.', earns: 'each time it burns Coral' },
    { id: 'stone', name: 'Stone', birth: '', survive: ALL, states: 2, hue: 0, sat: .06, val: .5, ageShift: 0,
      density: 1, sproutMax: 8, cost: 30, unlock: 8000, living: false, wild: false, earn: null,
      blurb: 'Does nothing and blocks everything. Build walls and refuges.', earns: 'nothing: it is a building tool' },
    { id: 'dew', name: 'Dew', birth: '', survive: ALL, fade: .01, states: 2, hue: .45, sat: .45, val: .95, ageShift: 0,
      density: .8, sproutMax: 8, cost: 80, unlock: 400000, living: true, wild: true, earn: { by: 'cell', rate: .004 },
      blurb: 'Spreads only by quenching Spark, and dries up without it. Tames Spark so Coral can recover. Plant it on Spark.', earns: 'each time it quenches Spark' },
  ];

  // A living `victim` cell touched by at least `at` cells of `by` turns into `into` with probability `p` per generation
  // (or dies if `into` is null). `altShare` eighths of the time it turns into `alt` instead.
  // `name` + `pay` make it a synergy: Joules per second for each such change per generation.
  const TAKES = [
    { victim: 'moss',  by: 'coral', at: 1, p: .04, into: 'coral', name: 'Grazing',   pay: .5 },   // Coral eats Moss
    { victim: 'coral', by: 'spark', at: 1, p: .04, into: 'spark', name: 'Wildfire',  pay: 1.5 },    // Spark burns Coral
    { victim: 'spark', by: 'dew',   at: 1, p: .04, into: 'dew',   name: 'Quenching', pay: 12 },    // Dew quenches Spark
  ];

  // An empty cell with exactly `own` neighbours of `who` and at least `at` of `helper` gives birth to `who`.
  // One helper per particle. None in use at the moment; the game does not yet count these as synergies (the bots do).
  const FEEDS = [];

  const mask = s => [...s].reduce((m, d) => m | (1 << +d), 0);
  const idOf = name => name == null ? 0 : PARTICLES.findIndex(p => p && p.id === name);
  const MAX = 16;                                   // particle slots the engine supports (state keeps 5 bits for trails)
  const n = PARTICLES.length;
  const table = {
    n, MAX,
    birth: PARTICLES.map(p => p ? mask(p.birth) : 0), survive: PARTICLES.map(p => p ? mask(p.survive) : 0),
    states: PARTICLES.map(p => p ? p.states : 0), birthP: PARTICLES.map(p => p ? (p.birthP ?? 1) : 0), fade: PARTICLES.map(p => p ? (p.fade || 0) : 0), ageP: PARTICLES.map(p => p ? (p.ageP ?? 1) : 0),
    sproutP: PARTICLES.map(p => p ? p.density : 0), sproutMax: PARTICLES.map(p => p ? p.sproutMax : 0),
    feedBy: new Array(n).fill(0), feedOwn: new Array(n).fill(0), feedAt: new Array(n).fill(0), feedP: new Array(n).fill(0),
    feedEv: new Array(n).fill(0),
    take: Array.from({ length: n }, () => new Array(n).fill(null)),   // take[victim][attacker] = { at, p, into, alt, altShare, ev, evAlt }
  };
  // Synergies: every paying interaction gets an event id the simulation tags new cells with, so they can be counted.
  const EVENTS = [null];
  const addEvent = (name, a, b, pay) => pay ? EVENTS.push({ name, a, b, pay }) - 1 : 0;
  for (const f of FEEDS) {
    const k = idOf(f.who); table.feedBy[k] = idOf(f.helper); table.feedOwn[k] = f.own; table.feedAt[k] = f.at; table.feedP[k] = f.p;
    table.feedEv[k] = addEvent(f.name, idOf(f.helper), k, f.pay);
  }
  for (const t of TAKES) table.take[idOf(t.victim)][idOf(t.by)] = {
    at: t.at, p: t.p, into: idOf(t.into), alt: idOf(t.alt), altShare: t.altShare || 0,
    ev: addEvent(t.name, idOf(t.by), idOf(t.victim), t.pay), evAlt: addEvent(t.altName, idOf(t.by), idOf(t.victim), t.altPay),
  };

  // The economy, shared so the playtest bots (tools/playtest.js) play exactly the game's numbers.
  const ECON = {
    start: 30,                                        // Joules a new game begins with
    radii(maxRadius) { const r = [40]; while (r[r.length - 1] < maxRadius) r.push(Math.min(maxRadius, Math.round(r[r.length - 1] * 1.3))); return r; },
    upgrades: {
      dish:  { cost: l => 2000 * Math.pow(6, l) },   // max level depends on the world size
      yield: { max: 60, cost: l => 300 * Math.pow(2.6, l) },
      seed:  { max: 7,  cost: l => 400 * Math.pow(5, l) },
    },
    yieldMult: l => Math.pow(1.2, l),
    seedEnergy: l => 4 + l,                           // generations a planted seed branches for
    // census[i] = { n: living cells, births: cells born this generation, age: summed age (0-255 each) }
    // events[id] = how many times synergy `id` happened in a generation
    income(census, events, unlocked, yieldLv) {
      const parts = PARTICLES.map((s, i) => !s || !s.earn || !unlocked[i] ? 0 : s.earn.rate * (
        s.earn.by === 'cell' ? census[i].n : census[i].births));
      const syn = EVENTS.map((e, id) => e && unlocked[e.a] && unlocked[e.b] ? e.pay * (events[id] || 0) : 0);
      const sum = parts.reduce((a, b) => a + b, 0), sq = parts.reduce((a, b) => a + b * b, 0), synSum = syn.reduce((a, b) => a + b, 0);
      // Harmony: x1 when one particle type earns everything, rising by half for each extra type earning an equal share.
      const harmony = sum > 0 ? 1 + 0.5 * (sum * sum / sq - 1) : 1;
      const mult = ECON.yieldMult(yieldLv) * harmony;
      return { parts: parts.map(p => p * mult), syn: syn.map(p => p * mult), harmony, total: (sum + synSum) * mult };
    },
  };

  const RULES = { PARTICLES, TAKES, FEEDS, EVENTS, ECON, table, idOf };
  root.RULES = RULES;
  if (typeof module !== 'undefined') module.exports = RULES;
})(typeof window !== 'undefined' ? window : globalThis);
