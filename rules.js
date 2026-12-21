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
      density: 0.8, sproutMax: 8, cost: 40, unlock: 400, living: true, wild: true, ageP: 1 / 7, earn: { by: 'youth', rate: .005, floor: .2 },
      blurb: 'Slow, solid growth that pales to blue with age. Burns when Spark touches it, leaving Ash.', earns: 'most when young, fading to a fifth over about three minutes; burn old growth to make room for new' },
    { id: 'spark', name: 'Spark', tier: 1, birth: '2', survive: '345', states: 4, hue: .88, sat: 1, val: 1, ageShift: .3,
      density: 0.5, sproutMax: 2, cost: 150, unlock: 4000, living: true, wild: true, earn: { by: 'birth', rate: .03 },
      blurb: 'Restless fire. Breeds beside Moss, burns Coral, dies in Dew.', earns: 'for every new cell born' },
    { id: 'stone', name: 'Stone', tier: 2, birth: '', survive: ALL, states: 2, hue: 0, sat: .06, val: .5, ageShift: 0,
      density: 1, sproutMax: 8, cost: 100, unlock: 12000, living: false, wild: false, earn: null,
      blurb: 'Does nothing and blocks everything. Build walls and pens.', earns: 'nothing: it is a building tool' },
    { id: 'dew', name: 'Dew', tier: 2, birth: '345678', birthP: .03, survive: ALL, fade: .002, states: 2, hue: .45, sat: .45, val: .95, ageShift: 0,
      density: 0.9, sproutMax: 8, cost: 300, unlock: 30000, living: false, wild: true, earn: { by: 'cell', rate: .01 },
      blurb: 'A slow-spreading puddle. Puts out Spark and makes Moss grow fast.', earns: 'a little for every cell' },
    { id: 'ash', name: 'Ash', tier: 2, birth: '', survive: ALL, fade: .015, states: 2, hue: .9, sat: .12, val: .32, ageShift: 0,
      density: 0.7, sproutMax: 8, cost: 200, unlock: 80000, living: false, wild: false, earn: { by: 'birth', rate: .05 },
      blurb: 'Left where Coral burns. Fades with time; Moss grows over it eagerly.', earns: 'for every new cell of Ash made' },
  ];

  // A living `victim` cell touched by at least `at` cells of `by` changes with probability `p`:
  // it turns into `into` (or dies if `into` is null). `altShare` eighths of the time it turns into `alt` instead.
  const TAKES = [
    { victim: 'coral', by: 'spark', at: 2, p: 1, into: 'spark', alt: 'ash', altShare: 1 },   // fire spreads through Coral, leaving some Ash
    { victim: 'spark', by: 'dew',   at: 1, p: 1, into: null },                               // Dew puts Spark out
    { victim: 'dew',   by: 'spark', at: 1, p: .5, into: null },                              // ...and boils away doing it
    { victim: 'dew',   by: 'moss',  at: 2, p: .5, into: 'moss' },                            // Moss drinks Dew
    { victim: 'ash',   by: 'moss',  at: 2, p: 1, into: 'moss' },                             // Moss grows over Ash
  ];

  // An empty cell with exactly `own` neighbours of `who` and at least `at` of `helper` gives birth to `who`.
  // One helper per particle.
  const FEEDS = [
    { who: 'spark', helper: 'moss', own: 1, at: 2, p: 1 },                                   // a lone Spark beside Moss can breed
    { who: 'moss',  helper: 'dew',  own: 2, at: 1, p: 1 },                                   // Moss needs less company beside Dew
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

  const RULES = { PARTICLES, TAKES, FEEDS, table, idOf };
  root.RULES = RULES;
  if (typeof module !== 'undefined') module.exports = RULES;
})(typeof window !== 'undefined' ? window : globalThis);
