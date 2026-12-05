// Time-averaged flow statistics, forces (momentum exchange) and derived measurements.
// No DOM access.

export const TRANSIENT = 2500; // steps discarded after any change (the flow adapts to the new shape)
export const MIN_AVG = 4000; // minimum averaging window after the transient
export const SETTLE_MAX = 20000; // accept the readings after this even if the flow keeps wandering
const FIELD_TAU = 6000; // the averaged fields become a moving average with this time constant
export const HEAT_REF = 0.35; // temperature that maps to heat index 100

// Readings are plain cumulative means taken after the transient. A moving average would be biased
// by slow vortex shedding (a box sheds with a period of ~3000 steps), a cumulative mean is not.
export class FlowStats {
  constructor(N) {
    this.avgUx = new Float32Array(N);
    this.avgUy = new Float32Array(N);
    this.avgSpeed = new Float32Array(N);
    this.avgT = new Float32Array(N);
    this.reset();
  }

  /** Forget the history (after the shape or the conditions change). Fields are kept as a warm start. */
  reset() {
    this.steps = 0;
    this.nAcc = 0;
    this.fxSum = 0;
    this.fySum = 0;
    this.fxFast = 0;
    this.fyFast = 0;
    this.fresh = this.fresh ?? true;
    this.hist = [];
    this.stable = false;
  }

  /** Drag and lift force: cumulative mean once available, otherwise a quick moving average. */
  get fx() { return this.nAcc > 0 ? this.fxSum / this.nAcc : this.fxFast; }
  get fy() { return this.nAcc > 0 ? this.fySum / this.nAcc : this.fyFast; }

  /** 0..1 progress; 1 once the transient is over, enough has been averaged and the mean has stopped drifting. */
  get settle() {
    if (this.steps >= SETTLE_MAX || (this.nAcc >= MIN_AVG && this.stable)) return 1;
    return Math.min(0.97, this.steps / (TRANSIENT + MIN_AVG));
  }

  update(sim, steps) {
    if (steps <= 0) return;
    const { ux, uy, T, N } = sim;
    const inTransient = this.steps < TRANSIENT;
    const a = this.fresh ? 1 : inTransient
      ? 1 - Math.exp(-steps / 600) // follow the changing flow quickly
      : Math.max(steps / (this.nAcc + steps), steps / FIELD_TAU); // running mean, then moving average
    const b = 1 - a;
    const { avgUx, avgUy, avgSpeed, avgT } = this;
    for (let i = 0; i < N; i++) {
      const u = ux[i], v = uy[i];
      avgUx[i] = b * avgUx[i] + a * u;
      avgUy[i] = b * avgUy[i] + a * v;
      avgSpeed[i] = b * avgSpeed[i] + a * Math.sqrt(u * u + v * v);
      avgT[i] = b * avgT[i] + a * T[i];
    }
    const af = this.fresh ? 1 : 1 - Math.exp(-steps / 800);
    this.fxFast += af * (sim.fxAvg - this.fxFast);
    this.fyFast += af * (sim.fyAvg - this.fyFast);
    this.fresh = false;
    this.steps += steps;
    if (!inTransient) {
      this.fxSum += sim.fxAvg * steps;
      this.fySum += sim.fyAvg * steps;
      this.nAcc += steps;
      // drift check: compare the cumulative mean with its value 2000 steps ago
      this.hist.push([this.nAcc, this.fx]);
      while (this.hist.length > 1 && this.hist[1][0] <= this.nAcc - 2000) this.hist.shift();
      const [n0, f0] = this.hist[0];
      this.stable = this.nAcc - n0 >= 1900 && Math.abs(this.fx - f0) <= 0.03 * Math.abs(this.fx) + 1e-7;
    }
  }
}

/** Bounding box and profiles of the obstacle. */
export function geometry(mask, nx, ny) {
  let xmin = nx, xmax = -1, ytop = ny, ybot = -1;
  const top = new Int32Array(nx).fill(-1); // first solid row from the top in each column
  const bottom = new Int32Array(nx).fill(-1); // last solid row (lowest point) in each column
  const rows = new Uint8Array(ny);
  let cells = 0;
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      if (!mask[y * nx + x]) continue;
      cells++;
      if (x < xmin) xmin = x;
      if (x > xmax) xmax = x;
      if (y < ytop) ytop = y;
      if (y > ybot) ybot = y;
      if (top[x] < 0) top[x] = y;
      bottom[x] = y;
      rows[y] = 1;
    }
  if (!cells) return null;
  let frontal = 0;
  for (let y = 0; y < ny; y++) frontal += rows[y];
  return {
    xmin, xmax, ytop, ybot, top, bottom, cells,
    length: xmax - xmin + 1,
    height: ny - ytop, // height above the ground (cells)
    frontal, // projected frontal height (cells), the 2D "frontal area"
  };
}

/**
 * Compute every displayed measurement from the averaged fields.
 * @param ctx { sim, stats, geo, heatCells: {engine:[i...], ...}, markers (cells), ground }
 */
export function measure({ sim, stats, geo, heatCells, ground, heatOn }) {
  if (!geo) return null;
  const { nx, ny } = sim;
  const U = Math.max(sim.uTarget, 1e-4);
  const q = 0.5 * U * U;
  const { avgUx, avgT } = stats;
  const out = {};

  // ----- force indices (normalised by frontal height and dynamic pressure) -----
  out.drag = stats.fx / (q * geo.frontal);
  out.lift = -stats.fy / (q * geo.frontal);

  // ----- wake: distance behind the tail where the averaged flow is still strongly slowed -----
  const measureEnd = nx - sim.sponge - 2;
  const yHi = Math.max(1, geo.ytop - Math.round(geo.height * 0.5));
  const yLo = ground === 'fixed' ? ny - 3 : ny - 1; // skip the floor boundary layer on a fixed floor
  let wakeEnd = geo.xmax;
  let recircEnd = geo.xmax;
  let gap = 0;
  for (let x = geo.xmax + 1; x < measureEnd; x++) {
    let minU = Infinity;
    for (let y = yHi; y <= yLo; y++) {
      const i = y * nx + x;
      if (sim.solid[i]) continue;
      if (avgUx[i] < minU) minU = avgUx[i];
    }
    if (minU < 0.5 * U) { wakeEnd = x; gap = 0; } else if (++gap > 4) break;
    if (minU < 0 && recircEnd === x - 1) recircEnd = x;
  }
  out.wake = (wakeEnd - geo.xmax) / geo.length;
  out.wakeCapped = wakeEnd >= measureEnd - 1;
  out.wakeMax = (measureEnd - geo.xmax) / geo.length;
  out.recirc = (recircEnd - geo.xmax) / geo.length;

  // ----- underbody vs over-body air speed -----
  let uUnder = 0, nUnder = 0, uOver = 0, nOver = 0, tSum = 0, tMax = 0;
  const band = Math.max(3, Math.round(geo.frontal * 0.4));
  for (let x = geo.xmin; x <= geo.xmax; x++) {
    if (geo.top[x] < 0) continue;
    for (let y = geo.bottom[x] + 1; y < ny; y++) {
      const i = y * nx + x;
      if (sim.solid[i]) break;
      uUnder += avgUx[i]; nUnder++;
      tSum += avgT[i];
      if (avgT[i] > tMax) tMax = avgT[i];
    }
    for (let y = geo.top[x] - 1; y >= Math.max(0, geo.top[x] - band); y--) {
      const i = y * nx + x;
      if (sim.solid[i]) break;
      uOver += avgUx[i]; nOver++;
    }
  }
  out.underGap = nUnder > 0;
  out.uUnder = nUnder ? uUnder / nUnder / U : 0; // fraction of wind speed
  out.uOver = nOver ? uOver / nOver / U : 0;
  out.heatUnderAvg = nUnder ? (tSum / nUnder / HEAT_REF) * 100 : 0;
  out.heatUnderMax = (tMax / HEAT_REF) * 100;

  // ----- air temperature around each heat source -----
  out.sourceHeat = {};
  for (const [k, cells] of Object.entries(heatCells || {})) {
    if (!cells || !cells.length) continue;
    let s = 0;
    for (const i of cells) s += avgT[i];
    out.sourceHeat[k] = (s / cells.length / HEAT_REF) * 100;
  }

  // ----- separation point on the upper surface -----
  // highest point of the roof, then look downstream for reversed / stalled flow next to the skin
  let peakX = geo.xmin;
  for (let x = geo.xmin; x <= geo.xmax; x++) if (geo.top[x] >= 0 && geo.top[x] <= geo.top[peakX]) peakX = x;
  // separation = first point along the upper surface where the averaged flow next to the skin
  // runs backwards (stagnation at the nose is slow but never reversed, so it is not mistaken for it)
  let sepX = -1;
  for (let x = geo.xmin + 1; x <= geo.xmax; x++) {
    const t = geo.top[x];
    if (t < 3) continue;
    const i1 = (t - 1) * nx + x, i2 = (t - 2) * nx + x;
    if (avgUx[i1] < -0.02 * U || avgUx[i2] < -0.02 * U) { sepX = x; break; }
  }
  out.separation = sepX < 0 ? null : (sepX - geo.xmin) / geo.length;
  out.peak = (peakX - geo.xmin) / geo.length;

  // ----- hottest air (for the insight) -----
  if (heatOn) {
    let hi = -1, hv = 0;
    for (let i = 0; i < sim.N; i++) if (!sim.solid[i] && avgT[i] > hv) { hv = avgT[i]; hi = i; }
    out.hot = hi >= 0 ? { x: hi % nx, y: (hi / nx) | 0, value: (hv / HEAT_REF) * 100 } : null;
    if (out.hot) out.hotStagnant = stats.avgSpeed[hi] < 0.3 * U;
  }
  return out;
}

const pct = (v) => `${Math.round(Math.abs(v) * 100)}%`;

/** 2-3 plain-language sentences. Only claims what is clearly visible in the numbers. */
export function insight(m, geo, markers, nx, ny) {
  if (!m) return 'Draw a car or pick a preset to get a reading.';
  const s = [];

  // 1. separation and wake
  let where = null;
  if (m.separation !== null) {
    const f = m.separation;
    where = f < 0.12 ? 'right at the front edge' : f < 0.4 ? 'early, just past the front' : f < 0.62 ? 'around the roof' : f < 0.9 ? 'at the rear window' : 'at the tail';
  }
  const wakeTxt = m.wakeCapped
    ? `a wake that reaches past the end of the measured zone (more than ${m.wakeMax.toFixed(1)} car lengths)`
    : m.wake < 0.15 ? 'only a very short wake' : `a wake about ${m.wake.toFixed(1)} car lengths long`;
  if (where) s.push(`The flow separates ${where}, creating ${wakeTxt}.`);
  else s.push(`The flow stays attached all the way to the tail, leaving ${wakeTxt}.`);

  // 2. underbody vs over-body
  if (!m.underGap) {
    s.push('The car touches the ground, so no air passes underneath.');
  } else if (m.uOver > 0.05) {
    const r = m.uUnder / m.uOver - 1;
    if (Math.abs(r) < 0.1) s.push('Air speed under the car and over it is about the same (the difference is marginal).');
    else if (r < 0) s.push(`Air under the car is ${pct(r)} slower than above it.`);
    else s.push(`Air under the car is ${pct(r)} faster than above it${m.lift < -0.05 ? ', which helps pull the car down (ground effect)' : ''}.`);
  }

  // 3. heat
  if (m.hot && m.hot.value > 15) {
    const h = m.hot;
    const near = (k) => markers[k] && Math.hypot(markers[k].x - h.x, markers[k].y - h.y);
    let place;
    if (h.x > geo.xmax + 2) place = 'in the wake behind the car';
    else if (h.x < geo.xmin - 2) place = 'in front of the car';
    else if (geo.bottom[h.x] >= 0 && h.y > geo.bottom[h.x]) {
      const fb = markers.frontBrake, rb = markers.rearBrake;
      if (fb && rb && h.x > fb.x && h.x < (fb.x + rb.x) / 2) place = 'under the car, behind the front wheel';
      else if (rb && h.x >= rb.x) place = 'under the car, behind the rear wheel';
      else place = 'under the car';
    } else {
      const list = ['engine', 'frontBrake', 'rearBrake', 'exhaust'].filter((k) => markers[k]).sort((a, b) => near(a) - near(b));
      const names = { engine: 'the engine', frontBrake: 'the front brake', rearBrake: 'the rear brake', exhaust: 'the exhaust' };
      place = list.length ? `next to ${names[list[0]]}` : 'near the body';
    }
    const dead = m.hotStagnant ? ', in a pocket of slow air' : '';
    s.push(`Heat builds up ${place}${dead}.`);
  }
  return s.join(' ');
}

// ----- A/B comparison -----
// better: -1 = lower is better, +1 = higher is better, 0 = neutral
export const AB_ROWS = [
  { key: 'drag', label: 'Drag index', better: -1, fmt: (v) => v.toFixed(3) },
  { key: 'lift', label: 'Lift index (− = downforce)', better: -1, fmt: (v) => (v > 0 ? '+' : '') + v.toFixed(3), abs: 0.03 },
  { key: 'wake', label: 'Wake (car lengths)', better: -1, fmt: (v, m) => (m.wakeCapped ? '>' : '') + v.toFixed(2) },
  { key: 'uUnder', label: 'Air under car (× wind)', better: 0, fmt: (v) => v.toFixed(2) },
  { key: 'engine', label: 'Engine air heat', better: -1, fmt: (v) => v.toFixed(0), get: (m) => m.sourceHeat.engine },
  { key: 'heatUnderMax', label: 'Max heat under car', better: -1, fmt: (v) => v.toFixed(0) },
];

/** Relative change from a to b, with a "marginal" flag when it is too small to matter. */
export function compare(row, a, b) {
  if (a === undefined || b === undefined || a === null || b === null) return null;
  if (row.abs !== undefined && Math.abs(a) < row.abs * 3) {
    const d = b - a;
    return { text: (d > 0 ? '+' : '') + d.toFixed(3), marginal: Math.abs(d) < row.abs, sign: Math.sign(d) };
  }
  if (Math.abs(a) < 1e-9) return null;
  const r = (b - a) / Math.abs(a);
  return { text: (r > 0 ? '+' : '') + (r * 100).toFixed(1) + '%', marginal: Math.abs(r) < 0.05, sign: Math.sign(r) };
}
