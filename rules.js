// Particle rules. Shared by the game (index.html) and the offline balance simulator (tools/balance.js),
// so anything tuned in the simulator is exactly what the game runs.
//
// Every particle is a Life-family rule: `birth` / `survive` list the neighbour counts (of its own kind) at which an
// empty cell is born / a living cell stays alive. `states` > 2 means dying cells fade through extra stages.
//   birthP   chance that a permitted birth actually happens each generation (slow spreaders)
//   fade     chance per generation that a living cell dies on its own
//   density  chance a sprouting seed spreads into each neighbouring cell per generation
//   sproutMax  a seed only spreads into cells touching at most this many sprouts (low = thin branches, 8 = solid)
//   cost     Joules per tap
//   living   counts towards how crowded the dish is;  wild: the balance simulator scatters it
//   ageP     chance a cell's age ticks up each generation (age runs 0-255; 1/7 = about three minutes to full age)
//   earn     { by: 'cell' | 'youth' | 'birth', rate }  Joules per second per cell / per young cell, falling to `floor` of that at full age / per birth per generation
(function (root) {
  const ALL = '012345678';
  const PARTICLES = [
    null,
    { id: 'moss', name: 'Moss', tier: 1, birth: '3', survive: '23', states: 2, hue: .62, sat: 1, val: 1, ageShift: .3,
      density: 0.5, sproutMax: 2, cost: 5, unlock: 0, living: true, wild: true, earn: { by: 'cell', rate: .06 },
      blurb: 'Settles into small gardens. Feeds Spark, drinks Dew, thrives on Ash.', earns: 'for every living cell' },
    { id: 'coral', name: 'Coral', tier: 1, birth: '3', survive: '45678', states: 2, hue: .14, sat: 1, val: 1, ageShift: .2,
      density: 0.8, sproutMax: 8, cost: 40, unlock: 2500, living: true, wild: true, ageP: 1 / 7, earn: { by: 'youth', rate: .01, floor: .2 },
      blurb: 'Slow, solid growth that pales to blue with age. Burns when Spark touches it, leaving Ash.', earns: 'most when young, fading to a fifth over about three minutes; burn old growth to make room for new' },
    { id: 'spark', name: 'Spark', tier: 1, birth: '2', survive: '345', states: 4, hue: .88, sat: 1, val: 1, ageShift: .3,
      density: 0.5, sproutMax: 2, cost: 60, unlock: 40000, living: true, wild: true, earn: { by: 'birth', rate: .3 },
      blurb: 'Restless fire. Breeds beside Moss, burns Coral, dies in Dew.', earns: 'for every new cell born' },
    { id: 'stone', name: 'Stone', tier: 2, birth: '', survive: ALL, states: 2, hue: 0, sat: .06, val: .5, ageShift: 0,
      density: 1, sproutMax: 8, cost: 30, unlock: 8000, living: false, wild: false, earn: null,
      blurb: 'Blocks everything. Coral climbs along it and never ages while touching it.', earns: 'nothing itself: it keeps the Coral beside it young' },
    { id: 'dew', name: 'Dew', tier: 2, birth: '345678', birthP: .03, survive: ALL, fade: .002, states: 2, hue: .45, sat: .45, val: .95, ageShift: 0,
      density: 0.9, sproutMax: 8, cost: 60, unlock: 400000, living: false, wild: true, earn: { by: 'cell', rate: .06 },
      blurb: 'A slow-spreading puddle. Puts out Spark and makes Moss grow fast.', earns: 'a little for every cell' },
    { id: 'ash', name: 'Ash', tier: 2, birth: '', survive: ALL, fade: .015, states: 2, hue: .9, sat: .12, val: .32, ageShift: 0,
      density: 0.7, sproutMax: 8, cost: 25, unlock: 3000000, living: false, wild: false, earn: { by: 'birth', rate: 40 },
      blurb: 'Left where Coral burns. Fades with time; Moss grows over it eagerly.', earns: 'for every new cell of Ash made' },
  ];

  // A living `victim` cell touched by at least `at` cells of `by` changes with probability `p`:
  // it turns into `into` (or dies if `into` is null). `altShare` eighths of the time it turns into `alt` instead.
  const TAKES = [
    { victim: 'coral', by: 'spark', at: 2, p: 1, into: 'spark', alt: 'ash', altShare: 1 },   // fire spreads through Coral, leaving some Ash
    { victim: 'spark', by: 'dew',   at: 1, p: 1, into: null },                               // Dew puts Spark out
    { victim: 'dew',   by: 'spark', at: 1, p: .5, into: null },                              // ...and boils away doing it
    { victim: 'dew',   by: 'moss',  at: 2, p: .5, into: 'moss' },                            // Moss drinks Dew
    { victim: 'ash',   by: 'moss',  at: 1, p: 1, into: 'moss' },                             // Moss grows over Ash
    { victim: 'coral', by: 'stone', at: 1, p: .05, into: 'coral' },                          // Coral touching Stone keeps being renewed: it never ages
  ];

  // An empty cell with exactly `own` neighbours of `who` and at least `at` of `helper` gives birth to `who`.
  // One helper per particle.
  const FEEDS = [
    { who: 'spark', helper: 'moss', own: 1, at: 2, p: 1 },                                   // a lone Spark beside Moss can breed
    { who: 'moss',  helper: 'dew',  own: 2, at: 1, p: 1 },                                   // Moss needs less company beside Dew
    { who: 'coral', helper: 'stone', own: 2, at: 1, p: 1 },                                  // Coral climbs along Stone
  ];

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
    take: Array.from({ length: n }, () => new Array(n).fill(null)),   // take[victim][attacker] = { at, p, into, alt, altShare }
  };
  for (const f of FEEDS) { const k = idOf(f.who); table.feedBy[k] = idOf(f.helper); table.feedOwn[k] = f.own; table.feedAt[k] = f.at; table.feedP[k] = f.p; }
  for (const t of TAKES) table.take[idOf(t.victim)][idOf(t.by)] = { at: t.at, p: t.p, into: idOf(t.into), alt: idOf(t.alt), altShare: t.altShare || 0 };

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
    income(census, unlocked, yieldLv) {
      const parts = PARTICLES.map((s, i) => !s || !s.earn || !unlocked[i] ? 0 : s.earn.rate * (
        s.earn.by === 'cell' ? census[i].n :
        s.earn.by === 'youth' ? census[i].n * s.earn.floor + (1 - s.earn.floor) * (census[i].n - census[i].age / 255) :
        census[i].births));
      const sum = parts.reduce((a, b) => a + b, 0), sq = parts.reduce((a, b) => a + b * b, 0);
      // Harmony: x1 when one particle type earns everything, rising by half for each extra type earning an equal share.
      const harmony = sum > 0 ? 1 + 0.5 * (sum * sum / sq - 1) : 1;
      const mult = ECON.yieldMult(yieldLv) * harmony;
      return { parts: parts.map(p => p * mult), harmony, total: sum * mult };
    },
  };

  const RULES = { PARTICLES, TAKES, FEEDS, ECON, table, idOf };
  root.RULES = RULES;
  if (typeof module !== 'undefined') module.exports = RULES;
})(typeof window !== 'undefined' ? window : globalThis);
