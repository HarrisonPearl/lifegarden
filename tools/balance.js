// Offline balance simulator: a CPU copy of the game's simulation step, reading the same rules.js.
// It seeds random patches at a steady pace (standing in for a player) and prints each particle's share of the dish.
//
//   node tools/balance.js [gens=4000] [seedEvery=40] [particles=all] [set key=value ...]
//   e.g.  node tools/balance.js 6000 40 moss,coral,spark  take.coral.spark.p=0.8  dew.birthP=0.05
const RULES = require('../rules.js');
const { PARTICLES, table: T, idOf } = RULES;
const args = process.argv.slice(2), sets = args.filter(a => a.includes('=')), pos = args.filter(a => !a.includes('='));
const GENS = +pos[0] || 4000, SEED_EVERY = +pos[1] || 40;
const SEEDED = (pos[2] && pos[2] !== 'all' ? pos[2].split(',') : PARTICLES.filter(p => p && p.wild).map(p => p.id)).map(idOf);
for (const s of sets) {                                   // overrides, for trying values without editing rules.js
  const [key, v] = s.split('='), k = key.split('.');
  if (k[0] === 'take') T.take[idOf(k[1])][idOf(k[2])][k[3]] = +v;
  else if (k[1] === 'feedP') T.feedP[idOf(k[0])] = +v;
  else T[k[1]][idOf(k[0])] = +v;
}
const N = 256, R = 110, n = T.n;
let rs = 12345; const rnd = () => (rs = (rs * 1664525 + 1013904223) >>> 0) / 4294967296;
let sp = new Uint8Array(N * N), st = new Uint8Array(N * N), sp2 = new Uint8Array(N * N), st2 = new Uint8Array(N * N);
const inDish = (x, y) => (x - N / 2) ** 2 + (y - N / 2) ** 2 < R * R;
function seed(k) {
  const a = rnd() * 6.283, r = Math.sqrt(rnd()) * R * .95, cx = N / 2 + Math.cos(a) * r, cy = N / 2 + Math.sin(a) * r, br = 6;
  for (let y = cy - br | 0; y <= cy + br; y++) for (let x = cx - br | 0; x <= cx + br; x++)
    if ((x - cx) ** 2 + (y - cy) ** 2 < br * br && inDish(x, y) && rnd() < PARTICLES[k].density) { sp[y * N + x] = k; st[y * N + x] = 0; }
}
const births = new Array(n).fill(0), c = new Array(n).fill(0);
function step() {
  births.fill(0);
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x;
    if (!inDish(x, y)) { sp2[i] = 0; st2[i] = 0; continue; }
    c.fill(0);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const j = i + dy * N + dx; if (sp[j] && !st[j]) c[sp[j]]++; }
    let s = sp[i], g = st[i];
    const die = () => { if (T.states[s] > 2) g = 1; else s = 0; };
    if (s && !g) {
      let done = false;
      for (let a = 1; a < n && !done; a++) {
        const t = T.take[s][a];
        if (!t || a === s || c[a] < t.at || rnd() >= t.p) continue;
        const into = t.altShare && rnd() * 8 < t.altShare ? t.alt : t.into;
        if (into) { s = into; births[s]++; } else die();
        done = true;
      }
      if (!done && !(((T.survive[s] >> c[s]) & 1) && rnd() >= T.fade[s])) die();
    } else if (s) { g++; if (g >= T.states[s] - 1) { s = 0; g = 0; } }
    else {
      let best = 0, bc = 0;
      for (let k = 1; k < n; k++) {
        if (!c[k]) continue;
        let ok = ((T.birth[k] >> c[k]) & 1) && rnd() < T.birthP[k];
        if (!ok && T.feedBy[k]) ok = c[k] === T.feedOwn[k] && c[T.feedBy[k]] >= T.feedAt[k] && rnd() < T.feedP[k];
        if (ok && (c[k] > bc || (c[k] === bc && rnd() > .5))) { best = k; bc = c[k]; }
      }
      if (best) { s = best; g = 0; births[best]++; }
    }
    sp2[i] = s; st2[i] = g;
  }
  [sp, sp2] = [sp2, sp]; [st, st2] = [st2, st];
}
const area = Math.PI * R * R, acc = new Array(n).fill(0), accB = new Array(n).fill(0), cnt = new Array(n).fill(0);
let m = 0;
const ids = PARTICLES.map(p => p ? p.id : '');
for (let g = 1; g <= GENS; g++) {
  if (g % SEED_EVERY === 1) seed(SEEDED[(g / SEED_EVERY | 0) % SEEDED.length]);
  step();
  cnt.fill(0); for (let i = 0; i < N * N; i++) if (sp[i] && !st[i]) cnt[sp[i]]++;
  for (let k = 1; k < n; k++) { acc[k] += cnt[k]; accB[k] += births[k]; } m++;
  if (g % (GENS / 8) === 0) {
    console.log(`gen ${String(g).padStart(5)}  ` + ids.slice(1).map((id, j) => `${id} ${(acc[j + 1] / m / area * 100).toFixed(1)}%`).join('  ') +
      `   births/gen: spark ${(accB[idOf('spark')] / m).toFixed(0)}  ash ${(accB[idOf('ash')] / m).toFixed(1)}`);
    acc.fill(0); accB.fill(0); m = 0;
  }
}
