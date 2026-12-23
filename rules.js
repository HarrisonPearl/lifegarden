// Particle rules. Shared by the game (index.html) and the offline tools (tools/), so anything tuned with the bots
// is exactly what the game runs.
//
// Every particle is a Life-family rule: `birth` / `survive` list the neighbour counts (of its own kind) at which an
// empty cell is born / a living cell stays alive. `states` > 2 means dying cells fade through extra stages.
//   birthP   chance that a permitted birth actually happens each generation
//   fade     chance per generation that a living cell dies on its own;  decayInto: what it leaves behind when it does
//            (decaySprout: as a seedling that branches for that many generations)
//   whiteFrom, whiteTo   ages between which the cell bleaches to white (its hue shift finishes at whiteFrom);
//            with glowHue it brightens to that hue instead (a Geode charging from dark teal to bright cyan)
//   mature   age from which the cell counts as a helper in FEEDS (Moss: charged)
//   boostBy  this particle within `boostRadius` cells makes the cell age one extra step per generation (Dew charges Moss faster)
//   halo     draw a soft glow around it reaching about as far as it boosts others
//   line     drawn by dragging, one cell at a time, instead of planted as a seedling (cost is per cell)
//   disc     a tap plants a ready-made round patch instead of a branching seedling (its radius grows with Bigger seeds)
//   solid    seedlings cannot branch into it (planting next to a Geode does not eat it)
//   sustainBy  a neighbour of this particle keeps the cell alive whatever its own rule says (Moss clings to Dew)
//   ageP     how fast a cell ages, in age steps per generation (age runs 0-255; 1.25 = about 20 seconds to full age)
//   density, sproutMax   how a tapped seed branches: chance to spread into each neighbour, and how crowded it may get
//   cost     Joules per tap;  unlock: Joules to unlock
//   living   counts towards how full the dish is;  wild: the bots keep it stocked
//   earn     { by: 'cell' | 'youth' | 'birth', rate, floor }  Joules per second per cell / per brand-new cell, falling
//            to `floor` of that at full age / per birth per generation
(function (root) {
  const ALL = '012345678';
  const FULL = 60;                                  // Spark-touches (in generations) a Geode cell needs before it can burst
  const CHARGED = 200;                              // age (0-255) at which Moss is charged: about 40 seconds after it grew or last fired
  const PARTICLES = [
    null,
    { id: 'moss', name: 'Moss', birth: '3', survive: '23', states: 2, hue: .62, sat: 1, val: 1, ageShift: .3, mature: CHARGED, ageP: .5,
      density: .5, sproutMax: 2, cost: 5, unlock: 0, living: true, wild: true, earn: { by: 'cell', rate: .06 },
      blurb: 'Settles into small gardens and slowly charges up (green to yellow). A Spark makes charged Moss throw off more Sparks. Planted on dead Coral, it clears the wood.', earns: 'for every living cell' },
    { id: 'coral', name: 'Coral', birth: '3', survive: '45678', states: 2, hue: .14, sat: 1, val: 1, ageShift: .25, whiteFrom: 130, whiteTo: 210,
      density: .8, sproutMax: 8, cost: 40, unlock: 2500, living: true, wild: true, ageP: 1.25, earn: { by: 'youth', rate: .1, floor: .005 },
      blurb: 'Solid growth that pays richly while new. It turns from pink to blue, then white when it dies, about 20 seconds on.', earns: 'a lot when new, almost nothing once it has turned white' },
    { id: 'spark', name: 'Spark', birth: '2', survive: '345', fade: .03, states: 4, hue: .88, sat: 1, val: 1, ageShift: .3,
      density: .5, sproutMax: 2, cost: 60, unlock: 40000, living: true, wild: true, earn: { by: 'birth', rate: .02 },
      blurb: 'Restless fire. Burns through Coral and breeds beside Moss, then burns itself out. Replant Coral after a big burn.', earns: 'each time it burns Coral' },
    { id: 'geode', name: 'Geode', solid: true, disc: true, birth: '', survive: ALL, states: 2, ageP: 0, boostBy: 'spark', hue: .52, sat: .95, val: .5, ageShift: 0, whiteFrom: 4, whiteTo: FULL, glowHue: .5,
      density: 1, sproutMax: 8, cost: 2000, unlock: 250000, living: false, wild: false, earn: null,
      blurb: 'A crystal that stores every Spark that touches it, glowing from dark teal to bright cyan as it fills. When any part of it is full, the next Spark sets off the whole crystal: it explodes into a wide cloud of Sparks for a big payout, and the blast sets off any other Geode within reach.', earns: 'a lump sum when it bursts' },
    // Not planted by the player. A Geode going off: `flare` races through the crystal, then swells into a `blast` cloud that sets off
    // any other Geode it reaches and finally turns into Sparks.
    { id: 'flare', name: 'Flare', hidden: true, birth: '', survive: ALL, fade: .5, decayInto: 'blast', decaySprout: 11, states: 2, hue: .86, sat: .2, val: 1, ageShift: 0,
      density: 1, sproutMax: 8, cost: 0, unlock: 0, living: false, wild: false, earn: null, blurb: '', earns: '' },
    { id: 'blast', name: 'Blast', hidden: true, birth: '', survive: ALL, fade: .5, decayInto: 'spark', states: 2, hue: .88, sat: .55, val: 1, ageShift: 0,
      density: .6, sproutMax: 4, cost: 0, unlock: 0, living: false, wild: false, earn: null, blurb: '', earns: '' },
    { id: 'flint', name: 'Flint', line: true, solid: true, birth: '', survive: ALL, states: 2, hue: .08, sat: .3, val: .62, ageShift: 0,
      density: 1, sproutMax: 8, cost: 40, unlock: 1000000, living: false, wild: false, earn: null,
      blurb: 'A fuse. Drag to draw a line of it. Any Spark lights it and the fire runs along the line. It sets off any Geode it reaches and sets dead Coral alight.', earns: 'nothing itself: it carries fire to your Geodes' },
    // Not planted by the player: Flint that is alight. It lasts one generation, lighting the Flint next to it.
    { id: 'fuse', name: 'Fuse', hidden: true, birth: '', survive: ALL, fade: 1, states: 5, hue: .9, sat: .5, val: 1, ageShift: 0,
      density: 1, sproutMax: 8, cost: 0, unlock: 0, living: false, wild: false, earn: null, blurb: '', earns: '' },
  ];

  const OLD = 200;                                  // age (0-255) from which Coral counts as dead wood (white): Moss can clear it
  // (`sprout`: the new cell starts as a seedling that branches for that many generations, like a tap. `lump`: the synergy pays
  // `pay` Joules once per change; it shows up as a spike in the income rate, and the game counts it every generation.)
  // A living `victim` cell (at least `minAge` old) touched by at least `at` cells of `by` changes with probability `p`
  // per generation: it turns into `into` (or dies if `into` is null). `altShare` eighths of the time it turns into `alt`.
  // `name` + `pay` make it a synergy: Joules per second for each such change per generation.
  const TAKES = [
    // Charged Moss touched by Sparks fires for about four seconds, then is spent (age back to 0) but unharmed.
    // Bot-tested: at .012 a burst can outlast the recharge and never fizzle.
    { victim: 'moss',  by: 'spark', at: 1, p: .025, minAge: CHARGED, into: 'moss' },
    { victim: 'coral', by: 'moss',  at: 2, p: .5, minAge: OLD, into: 'moss', name: 'Clearing', pay: 1.5 },   // Moss eats dead Coral, making room for regrowth
    { victim: 'geode', by: 'spark', at: 1, p: 1, minAge: FULL, into: 'flare', name: 'Burst', pay: 500, lump: true },   // a full Geode cell touched by a Spark goes off...
    { victim: 'geode', by: 'flare', at: 1, p: 1, into: 'flare', name: 'Burst', pay: 500, lump: true },                // ...and sets off the whole crystal in a chain. Paid once per cell.
    { victim: 'geode', by: 'blast', at: 1, p: 1, into: 'flare', name: 'Burst', pay: 500, lump: true },                // The blast cloud sets off any other Geode it reaches.
    { victim: 'flint', by: 'spark', at: 1, p: 1, into: 'fuse' },                                              // a Spark lights Flint
    { victim: 'flint', by: 'fuse',  at: 1, p: 1, into: 'fuse' },                                              // and the fire runs along it, one cell a generation
    { victim: 'flint', by: 'blast', at: 1, p: 1, into: 'fuse' },                                              // a Geode's blast lights Flint too
    { victim: 'flint', by: 'flare', at: 1, p: 1, into: 'fuse' },
    { victim: 'geode', by: 'fuse',  at: 1, p: 1, into: 'flare', name: 'Burst', pay: 500, lump: true },        // burning Flint sets off a Geode, charged or not
    { victim: 'coral', by: 'fuse',  at: 1, p: 1, minAge: OLD, into: 'spark', sprout: 3, name: 'Wildfire', pay: 3 },   // burning Flint sets dead Coral alight, as a Spark tap would
    // Two Sparks touching Coral burn it, whatever its age. Tuned with the bots: at 0.6 the fire fizzles out, and with one Spark enough it is instant.
    { victim: 'coral', by: 'spark', at: 2, p: .9, into: 'spark', name: 'Wildfire', pay: 3 },
  ];

  // An empty cell with exactly `own` neighbours of `who` (at least that many if negative) and at least `at` mature `helper`
  // neighbours gives birth to `who`. `boostName` + `boostPay`: the synergy paid instead when that helper is itself boosted.
  // One helper per particle. `name` + `pay` make it a synergy.
  const FEEDS = [
    { who: 'spark', helper: 'moss', own: 1, at: 1, p: 1, name: 'Kindling', pay: 10 },                         // a Spark beside charged Moss throws off new Sparks
  ];

  const mask = s => [...s].reduce((m, d) => m | (1 << +d), 0);
  const idOf = name => name == null ? 0 : Math.max(0, PARTICLES.findIndex(p => p && p.id === name));
  const MAX = 16;                                   // particle slots the engine supports (state keeps 5 bits for trails)
  const n = PARTICLES.length;
  const table = {
    n, MAX,
    birth: PARTICLES.map(p => p ? mask(p.birth) : 0), survive: PARTICLES.map(p => p ? mask(p.survive) : 0),
    states: PARTICLES.map(p => p ? p.states : 0), birthP: PARTICLES.map(p => p ? (p.birthP ?? 1) : 0), fade: PARTICLES.map(p => p ? (p.fade || 0) : 0), decayInto: [], solid: PARTICLES.map(p => p && p.solid ? 1 : 0), boostBy: [], mature: PARTICLES.map(p => p ? (p.mature || 0) : 0), ageP: PARTICLES.map(p => p ? (p.ageP ?? 1) : 0),
    sproutP: PARTICLES.map(p => p ? p.density : 0), sproutMax: PARTICLES.map(p => p ? p.sproutMax : 0),
    feedBy: new Array(n).fill(0), feedOwn: new Array(n).fill(0), feedAt: new Array(n).fill(0), feedP: new Array(n).fill(0),
    feedEv: new Array(n).fill(0), feedEvBoost: new Array(n).fill(0), sustainBy: [], boostRadius: PARTICLES.map(p => p ? (p.boostRadius || 1) : 0),
    take: Array.from({ length: n }, () => new Array(n).fill(null)),   // take[victim][attacker] = { at, p, into, alt, altShare, minAge, ev, evAlt }
  };
  table.decayInto = PARTICLES.map(p => p ? idOf(p.decayInto) : 0);
  table.decaySprout = PARTICLES.map(p => p ? (p.decaySprout || 0) : 0);
  table.boostBy = PARTICLES.map(p => p ? idOf(p.boostBy) : 0);
  table.sustainBy = PARTICLES.map(p => p ? idOf(p.sustainBy) : 0);
  // Synergies: every paying interaction gets an event id the simulation tags new cells with, so they can be counted.
  const EVENTS = [null];
  const addEvent = (name, a, b, pay, lump) => { if (!pay) return 0; const at = EVENTS.findIndex(e => e && e.name === name); return at > 0 ? at : EVENTS.push({ name, a, b, pay, lump: !!lump }) - 1; };
  for (const f of FEEDS) {
    const k = idOf(f.who); table.feedBy[k] = idOf(f.helper); table.feedOwn[k] = f.own; table.feedAt[k] = f.at; table.feedP[k] = f.p;
    table.feedEv[k] = addEvent(f.name, idOf(f.helper), k, f.pay);
    table.feedEvBoost[k] = addEvent(f.boostName, idOf(f.helper), k, f.boostPay);
  }
  for (const t of TAKES) table.take[idOf(t.victim)][idOf(t.by)] = {
    at: t.at, p: t.p, into: idOf(t.into), alt: idOf(t.alt), altShare: t.altShare || 0, minAge: t.minAge || 0, sprout: t.sprout || 0,
    ev: addEvent(t.name, idOf(t.by), idOf(t.victim), t.pay, t.lump), evAlt: addEvent(t.altName, idOf(t.by), idOf(t.victim), t.altPay),
  };

  // The economy, shared so the playtest bots (tools/playtest.js) play exactly the game's numbers.
  const ECON = {
    start: 30,
    gensPerSecond: 10,                                        // Joules a new game begins with
    radii(maxRadius) { const r = [40]; while (r[r.length - 1] < maxRadius) r.push(Math.min(maxRadius, Math.round(r[r.length - 1] * 1.3))); return r; },
    upgrades: {
      dish:  { cost: l => 2000 * Math.pow(6, l) },   // max level depends on the world size
      yield: { max: 60, cost: l => 300 * Math.pow(2.6, l) },
      seed:  { max: 7,  cost: l => 400 * Math.pow(5, l) },
    },
    yieldMult: l => Math.pow(1.2, l),
    seedEnergy: l => 4 + l,                           // generations a planted seed branches for
    discRadius: l => 3.9 + l,                         // radius of a round patch (Geode): 3.9 is about 49 cells
    // Harmony: a bonus for keeping several particle types alive in the dish at once. times[k] is how many seconds
    // k or more types have been present without a break. Each tier adds its own bonus, growing by the minute up to a cap.
    // When a type dies out, the top tier's clock resets to zero and Harmony falls back to the tier below.
    // The whole bonus is then scaled by how evenly the types share the dish: x0.5 when one type has almost all the
    // cells, up to x1.5 when they are perfectly even.
    // Three together is hard to hold (the bots rarely manage a minute), so it builds fifteen times faster and caps higher.
    harmonyTiers: [null, null, { perMinute: .2, cap: 1 }, { perMinute: 3, cap: 6 }],   // index = types present together
    harmonyTimes: () => ECON.harmonyTiers.map(() => 0),
    harmonyStep(times, census, seconds) {             // advance the clocks by `seconds` of play; returns the multiplier
      const present = PARTICLES.filter((p, i) => p && !p.hidden && census[i].n > 0).length;
      for (let k = 2; k < times.length; k++) times[k] = present >= k ? times[k] + seconds : 0;
      return ECON.harmonyOf(times, census);
    },
    evenness(census) {                                // 0 = one type has everything, 1 = every type present has an equal share of the cells
      const ns = PARTICLES.map((p, i) => p && !p.hidden ? census[i].n : 0).filter(n => n > 0), total = ns.reduce((a, b) => a + b, 0);
      if (ns.length < 2) return 0;
      const effective = total * total / ns.reduce((a, b) => a + b * b, 0);      // "effective number" of types
      return (effective - 1) / (ns.length - 1);
    },
    harmonyOf(times, census) {
      let bonus = 0;
      for (let k = 2; k < times.length; k++) if (ECON.harmonyTiers[k]) bonus += Math.min(ECON.harmonyTiers[k].cap, ECON.harmonyTiers[k].perMinute * times[k] / 60);
      return 1 + bonus * (0.5 + ECON.evenness(census));
    },
    // census[i] = { n: living cells, births: cells born this generation, age: summed age (0-255 each) }
    // events[id] = how many times synergy `id` happened in a generation
    income(census, events, unlocked, yieldLv, harmony = 1) {
      const parts = PARTICLES.map((s, i) => !s || !s.earn || !unlocked[i] ? 0 : s.earn.rate * (
        s.earn.by === 'cell' ? census[i].n :
        s.earn.by === 'youth' ? census[i].n * s.earn.floor + (1 - s.earn.floor) * (census[i].n - census[i].age / 255) :
        census[i].births));
      // A `lump` synergy pays `pay` Joules per occurrence (it happens in a single generation); the rest pay `pay` per second per occurrence per generation.
      const syn = EVENTS.map((e, id) => e && unlocked[e.a] && unlocked[e.b] ? e.pay * (events[id] || 0) * (e.lump ? ECON.gensPerSecond : 1) : 0);
      const sum = parts.reduce((a, b) => a + b, 0), synSum = syn.reduce((a, b) => a + b, 0);
      const mult = ECON.yieldMult(yieldLv) * harmony;
      return { parts: parts.map(p => p * mult), syn: syn.map(p => p * mult), harmony, total: (sum + synSum) * mult };
    },
  };

  const RULES = { PARTICLES, TAKES, FEEDS, EVENTS, ECON, table, idOf };
  root.RULES = RULES;
  if (typeof module !== 'undefined') module.exports = RULES;
})(typeof window !== 'undefined' ? window : globalThis);
