// CPU copy of the game's simulation step (the SIM shader in index.html), reading the same rules.js.
// Used by the balance simulator and the playtest bots. Keep the order of the checks identical to the shader.
const RULES = require('../rules.js');
const { PARTICLES, table: T } = RULES;

class World {
  constructor(size, radius, seed = 12345) {
    this.N = size; this.n = T.n; this.rs = seed >>> 0 || 1;
    const len = size * size;
    this.sp = new Uint8Array(len); this.st = new Uint8Array(len); this.age = new Uint8Array(len);
    this.sp2 = new Uint8Array(len); this.st2 = new Uint8Array(len); this.age2 = new Uint8Array(len);
    this.bo = new Uint8Array(len); this.bo2 = new Uint8Array(len);      // 1 = boosted by a neighbour this generation
    this.c = new Int32Array(this.n); this.cc = new Int32Array(this.n); this.cb = new Int32Array(this.n); this.gen = 0;   // neighbours per particle: all living, and mature only
    this.ev = new Float64Array(RULES.EVENTS.length);      // synergy events since the caller last cleared it
    this.setRadius(radius);
  }
  rnd() { let x = this.rs; x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; this.rs = x; return x / 4294967296; }
  setRadius(r) {
    this.R = r; const N = this.N, h = N / 2; this.spans = [];
    for (let y = 1; y < N - 1; y++) {
      const dy = y + .5 - h, w2 = r * r - dy * dy;
      if (w2 <= 0) continue;
      const w = Math.sqrt(w2);
      this.spans.push([y, Math.max(1, Math.ceil(h - w - .5)), Math.min(N - 2, Math.floor(h + w - .5))]);
    }
  }
  inDish(x, y) { const h = this.N / 2; return (x + .5 - h) ** 2 + (y + .5 - h) ** 2 < this.R * this.R; }
  plant(x, y, k, energy) {                       // a tap: one sprout cell that branches for `energy` generations
    x |= 0; y |= 0; if (!this.inDish(x, y)) return false;
    const i = y * this.N + x; this.sp[i] = k; this.st[i] = 7; this.age[i] = energy; return true;
  }
  line(x0, y0, x1, y1, k) {                      // a drawn line of particle k (Flint); returns how many cells it set
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) | 0; let made = 0;
    for (let q = 0; q <= n; q++) {
      const x = Math.round(x0 + (x1 - x0) * (n ? q / n : 0)), y = Math.round(y0 + (y1 - y0) * (n ? q / n : 0)), i = y * this.N + x;
      if (!this.inDish(x, y) || (this.sp[i] && T.solid[this.sp[i]])) continue;
      this.sp[i] = k; this.st[i] = 0; this.age[i] = 0; made++;
    }
    return made;
  }
  disc(cx, cy, k, r) {                           // a solid round patch, as a tap plants a Geode; never over other solid cells
    cx = Math.floor(cx) + .5; cy = Math.floor(cy) + .5; let made = 0;
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const i = y * this.N + x;
      if ((x + .5 - cx) ** 2 + (y + .5 - cy) ** 2 >= r * r || !this.inDish(x, y) || (this.sp[i] && T.solid[this.sp[i]])) continue;
      this.sp[i] = k; this.st[i] = 0; this.age[i] = 0; made++;
    }
    return made;
  }
  blob(cx, cy, k, r) {                           // a ready-made random patch (balance simulator)
    for (let y = cy - r | 0; y <= cy + r; y++) for (let x = cx - r | 0; x <= cx + r; x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 < r * r && this.inDish(x, y) && this.rnd() < PARTICLES[k].density) { const i = y * this.N + x; this.sp[i] = k; this.st[i] = 0; this.age[i] = 0; }
  }
  step() {
    const { N, n, sp, st, age, sp2, st2, age2, c, cc, cb, bo, bo2 } = this;
    sp2.fill(0); st2.fill(0); age2.fill(0); bo2.fill(0);
    const off = [-N - 1, -N, -N + 1, -1, 1, N - 1, N, N + 1];
    for (const [y, x0, x1] of this.spans) for (let x = x0, i = y * N + x0; x <= x1; x++, i++) {
      let any = 0, se = 0, ssp = 0, sn = 0;
      for (let q = 0; q < 8; q++) {
        const j = i + off[q], s = sp[j];
        if (!s) continue;
        if (!any) { c.fill(0); cc.fill(0); cb.fill(0); any = 1; }
        const g = st[j];
        if (g === 0) { c[s]++; if (age[j] >= T.mature[s]) { cc[s]++; if (bo[j]) cb[s]++; } }
        else if (g === 7) { const e = age[j]; if (e > se) { se = e; ssp = s; sn = 1; } else if (e === se && s === ssp) sn++; }
      }
      let s = sp[i], g = st[i], a = age[i];
      if (!s && !any) continue;
      if (!any) { c.fill(0); cc.fill(0); cb.fill(0); }
      let boosted = 0;
      if (g !== 7 && se >= 2 && sn <= T.sproutMax[ssp] && !(s && T.solid[s]) && this.rnd() < T.sproutP[ssp]) { s = ssp; g = 7; a = se - 1; }
      else if (g === 7) { if (a <= 1) { g = 0; a = 0; } else a--; }
      else if (s && g === 0) {
        let taken = false;
        for (let k = 1; k < n; k++) {
          if (!c[k] || k === s) continue;
          const t = T.take[s][k];
          if (!t || c[k] < t.at || a < t.minAge || this.rnd() >= t.p) continue;
          const useAlt = t.altShare && this.rnd() * 8 < t.altShare, into = useAlt ? t.alt : t.into;
          if (into) this.ev[useAlt ? t.evAlt : t.ev]++;
          a = 0;
          if (into) { s = into; if (t.sprout && !useAlt) { g = 7; a = t.sprout; } } else if (T.states[s] > 2) g = 1; else s = 0;
          taken = true; break;
        }
        if (!taken) {
          if (!((T.survive[s] >> c[s]) & 1) && !(T.sustainBy[s] && c[T.sustainBy[s]])) { a = 0; if (T.states[s] > 2) g = 1; else s = 0; }
          else if (this.rnd() < T.fade[s]) { a = 0; if (T.decayInto[s]) { if (T.decaySprout[s]) { g = 7; a = T.decaySprout[s]; } s = T.decayInto[s]; } else if (T.states[s] > 2) g = 1; else s = 0; }
          else { const ap = T.ageP[s]; a = Math.min(255, a + (ap > 1 ? 1 + (this.rnd() < ap - 1 ? 1 : 0) : (a === 0 || this.rnd() < ap ? 1 : 0))); boosted = T.boostBy[s] && (c[T.boostBy[s]] || (T.boostRadius[s] > 1 && this.near(i, T.boostBy[s], T.boostRadius[s]))) ? 1 : 0; a = Math.min(255, a + boosted); }
        }
      } else if (s) { g++; if (g >= T.states[s] - 1) { s = 0; g = 0; } }
      else {
        let best = 0, bc = 0, bestFed = false;
        for (let k = 1; k < n; k++) {
          if (!c[k]) continue;
          let ok = ((T.birth[k] >> c[k]) & 1) && this.rnd() < T.birthP[k], fed = false;
          if (!ok && T.feedBy[k]) { const own = T.feedOwn[k]; ok = fed = (own < 0 ? c[k] >= -own : c[k] === own) && cc[T.feedBy[k]] >= T.feedAt[k] && this.rnd() < T.feedP[k]; }
          if (ok && (c[k] > bc || (c[k] === bc && this.rnd() > .5))) { best = k; bc = c[k]; bestFed = fed; }
        }
        if (best) { s = best; g = 0; a = 0; if (bestFed) this.ev[cb[T.feedBy[best]] && T.feedEvBoost[best] ? T.feedEvBoost[best] : T.feedEv[best]]++; }
      }
      if (s) { sp2[i] = s; st2[i] = g; age2[i] = a; bo2[i] = boosted && g === 0 ? 1 : 0; }
    }
    this.sp = sp2; this.sp2 = sp; this.st = st2; this.st2 = st; this.age = age2; this.age2 = age; this.bo = bo2; this.bo2 = bo;
    this.gen++;
  }
  near(i, k, R) {                                // is a living cell of particle k within R cells, beyond the 3x3 neighbourhood?
    const { N, sp, st } = this;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx > -2 && dx < 2 && dy > -2 && dy < 2) continue;
      const j = i + dy * N + dx; if (sp[j] === k && st[j] === 0) return true;
    }
    return false;
  }
  census() {
    const out = PARTICLES.map(() => ({ n: 0, births: 0, age: 0 })), { N, sp, st, age } = this;
    for (const [y, x0, x1] of this.spans) for (let x = x0, i = y * N + x0; x <= x1; x++, i++) {
      const s = sp[i]; if (!s || st[i]) continue;
      const o = out[s]; o.n++; o.age += age[i]; if (!age[i]) o.births++;
    }
    return out;
  }
  randomCell(k, minAge = 0) {                    // a random living cell of particle k (bots aim with this), or null
    const { N, sp, st, age } = this;
    for (let tries = 0; tries < 400; tries++) {
      const [y, x0, x1] = this.spans[this.rnd() * this.spans.length | 0], x = x0 + (this.rnd() * (x1 - x0 + 1) | 0), i = y * N + x;
      if (sp[i] === k && !st[i] && age[i] >= minAge) return [x, y];
    }
    return null;
  }
  randomSpot() { const a = this.rnd() * 6.283, r = Math.sqrt(this.rnd()) * this.R * .92, h = this.N / 2; return [h + Math.cos(a) * r, h + Math.sin(a) * r]; }
}
module.exports = { World, RULES };
