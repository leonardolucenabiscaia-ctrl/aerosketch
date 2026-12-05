// Lattice Boltzmann solver, D2Q9, BGK collision (+ optional Smagorinsky sub-grid model).
// Pure computation: no DOM access, so the same file runs in the browser and in Node tests.
//
// Grid conventions
//   index i = y * nx + x, with y = 0 the top row (ceiling) and y = ny - 1 the row on the ground.
//   Velocities are in lattice units (cells per time step), uy > 0 means "downwards".
//   Lift (upwards) is therefore -Fy.
//
// Boundaries
//   left   : velocity inlet (equilibrium populations with rho = 1, u = (uIn, 0))
//   right  : open outlet (zero-gradient copy) preceded by a viscous sponge that absorbs vortices
//   top    : free-slip (specular reflection), avoids an artificial second boundary layer
//   bottom : ground, either 'moving' (belt at wind speed), 'fixed' (no-slip) or 'slip'
//   body   : half-way bounce-back on every solid cell, forces by momentum exchange

export const EX = [0, 1, 0, -1, 0, 1, -1, -1, 1];
export const EY = [0, 0, 1, 0, -1, 1, 1, -1, -1];
export const W = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36];
const OPP = [0, 3, 4, 1, 2, 7, 8, 5, 6];
const MIRY = [0, 1, 4, 3, 2, 8, 7, 6, 5]; // reflect the vertical component

export const MAX_U = 0.085; // lattice Mach = u / cs = 0.085 * sqrt(3) ~ 0.147
export const MIN_TAU = 0.5015;
// Stability rule: the "cell Reynolds number" U / nu must stay below this value.
// Stress-tested with a sharp brick at max wind for 30k steps (see README).
export const MAX_CELL_RE = 35;

/** Lowest safe viscosity for a given wind speed. */
export function minViscosity(u) {
  return Math.max((MIN_TAU - 0.5) / 3, u / MAX_CELL_RE);
}

export function equilibrium(r, u, v, out) {
  const usq = 1.5 * (u * u + v * v);
  for (let q = 0; q < 9; q++) {
    const eu = EX[q] * u + EY[q] * v;
    out[q] = W[q] * r * (1 + 3 * eu + 4.5 * eu * eu - usq);
  }
  return out;
}

export class LBM {
  constructor(nx, ny, opts = {}) {
    this.nx = nx;
    this.ny = ny;
    const N = (this.N = nx * ny);
    this.f = new Float32Array(9 * N);
    this.g = new Float32Array(9 * N);
    this.rho = new Float32Array(N);
    this.ux = new Float32Array(N);
    this.uy = new Float32Array(N);
    this.solid = new Uint8Array(N);
    // temperature (passive scalar)
    this.T = new Float32Array(N);
    this.T2 = new Float32Array(N);
    this.heatSrc = new Float32Array(N);

    this.uTarget = opts.u ?? 0.06;
    this.uIn = opts.rampFromZero === false ? this.uTarget : 0;
    this.tau = opts.tau ?? 0.56;
    this.smagorinsky = opts.smagorinsky ?? 0.12; // Cs, 0 disables
    this.ground = opts.ground ?? 'moving'; // 'moving' | 'fixed' | 'slip'
    this.sponge = opts.sponge ?? Math.max(8, Math.round(nx * 0.1));
    this.kappa = opts.kappa ?? 0.02; // heat diffusivity (lattice units)
    this.cooling = opts.cooling ?? 0.0006; // heat loss to the (missing) third dimension per step
    this.heatEnabled = opts.heat ?? true;
    this.inletRho = opts.inletRho ?? 'fixed';
    this.absorb = opts.absorb ?? 0.08; // max relaxation strength of the absorbing layers
    this.inletLayer = opts.inletLayer ?? Math.round(nx * 0.03);

    this.time = 0;
    this.fx = 0; // force on the body during the last step (lattice units)
    this.fy = 0;
    this.unstable = false;
    this._fin = new Float64Array(9);
    this._feq = new Float64Array(9);
    this.reset();
  }

  setWind(u) {
    this.uTarget = Math.max(0, Math.min(MAX_U, u));
  }

  setTau(tau) {
    this.tau = Math.max(MIN_TAU, tau);
  }

  /** Re-initialise every cell to the uniform-flow equilibrium. */
  reset() {
    const { N, f, g } = this;
    this.uIn = 0;
    for (let i = 0; i < N; i++) {
      this.rho[i] = 1;
      this.ux[i] = 0;
      this.uy[i] = 0;
      for (let q = 0; q < 9; q++) f[q * N + i] = g[q * N + i] = W[q];
    }
    this.T.fill(0);
    this.T2.fill(0);
    this.time = 0;
    this.fx = this.fy = 0;
    this.unstable = false;
  }

  /** Set the obstacle. mask: Uint8Array(N), 1 = solid. Changed cells are re-initialised at rest. */
  setSolid(mask) {
    const { N, f, solid } = this;
    for (let i = 0; i < N; i++) {
      const s = mask[i] ? 1 : 0;
      if (s !== solid[i]) {
        solid[i] = s;
        this.rho[i] = 1;
        this.ux[i] = this.uy[i] = 0;
        this.T[i] = 0;
        for (let q = 0; q < 9; q++) f[q * N + i] = W[q];
      }
    }
    this._edgeDirty = true;
  }

  /** Advance n time steps. Returns false if the simulation became unstable. */
  step(n = 1) {
    let fxSum = 0;
    let fySum = 0;
    for (let s = 0; s < n; s++) {
      // gentle ramp of the inlet speed towards the target, avoids pressure shocks
      const du = this.uTarget - this.uIn;
      this.uIn += Math.sign(du) * Math.min(Math.abs(du), 0.00005);
      if (!this._stepFlow()) {
        this.unstable = true;
        return false;
      }
      if (this.heatEnabled) this._stepHeat();
      fxSum += this.fx;
      fySum += this.fy;
      this.time++;
    }
    this.fxAvg = fxSum / n;
    this.fyAvg = fySum / n;
    return true;
  }

  /** Per-cell flag: 1 if the cell needs the slow boundary-aware streaming path. */
  _updateEdgeFlags() {
    const { nx, ny, solid } = this;
    const e = (this.edge = this.edge || new Uint8Array(this.N));
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const i = y * nx + x;
        let b = y === 0 || y === ny - 1 || x <= 1 || x >= nx - 2 ? 1 : 0;
        if (!b)
          for (let q = 1; q < 9 && !b; q++) if (solid[i - EX[q] - EY[q] * nx]) b = 1;
        e[i] = b;
      }
  }

  /** Slow path: pull populations into this._fin with all boundary conditions. Returns [fx, fy] contributions via this._bf. */
  _gather(x, y, i) {
    const { nx, ny, N, f, solid } = this;
    const fin = this._fin;
    const groundMode = this.ground;
    const uG = groundMode === 'moving' ? this.uIn : 0;
    let fx = 0, fy = 0;
    fin[0] = f[i];
    for (let q = 1; q < 9; q++) {
      const sx = x - EX[q];
      const sy = y - EY[q];
      let v;
      if (sy < 0) {
        // ceiling: free slip -> specular reflection of the population from the neighbour
        v = solid[sx] ? f[OPP[q] * N + i] : f[MIRY[q] * N + sx];
      } else if (sy >= ny) {
        if (groundMode === 'slip') {
          const j = (ny - 1) * nx + sx;
          v = solid[j] ? f[OPP[q] * N + i] : f[MIRY[q] * N + j];
        } else {
          // no-slip wall moving with uG (Ladd): f_q = f_opp + 6 w_q rho (e_q . u_wall)
          v = f[OPP[q] * N + i] + 6 * W[q] * EX[q] * uG;
        }
      } else {
        const j = sy * nx + sx;
        if (solid[j]) {
          const fo = f[OPP[q] * N + i];
          v = fo;
          // momentum exchange: the body receives 2*fo along e_opp = -e_q
          fx -= 2 * fo * EX[q];
          fy -= 2 * fo * EY[q];
        } else {
          v = f[q * N + j];
        }
      }
      fin[q] = v;
    }
    this._bfx += fx;
    this._bfy += fy;
  }

  _stepFlow() {
    const { nx, ny, N, solid, rho, ux, uy } = this;
    const f = this.f, g = this.g;
    if (!this.edge || this._edgeDirty) {
      this._updateEdgeFlags();
      this._edgeDirty = false;
    }
    const edge = this.edge;
    const fin = this._fin;
    const tau0 = this.tau;
    const cs2x = this.smagorinsky > 0 ? 18 * Math.SQRT2 * this.smagorinsky * this.smagorinsky : 0;
    const spongeStart = nx - this.sponge;
    const N2 = 2 * N, N3 = 3 * N, N4 = 4 * N, N5 = 5 * N, N6 = 6 * N, N7 = 7 * N, N8 = 8 * N;
    const w0 = 4 / 9, w1 = 1 / 9, w5 = 1 / 36;
    const absorb = this.absorb;
    const inLayer = this.inletLayer;
    const feqIn = equilibrium(1, this.uIn, 0, (this._feqIn = this._feqIn || new Float64Array(9)));
    this._bfx = 0;
    this._bfy = 0;
    let ok = true;

    for (let y = 0; y < ny; y++) {
      const row = y * nx;
      for (let x = 1; x < nx - 1; x++) {
        const i = row + x;
        if (solid[i]) {
          rho[i] = 1;
          ux[i] = uy[i] = 0;
          g[i] = w0; g[N + i] = w1; g[N2 + i] = w1; g[N3 + i] = w1; g[N4 + i] = w1;
          g[N5 + i] = w5; g[N6 + i] = w5; g[N7 + i] = w5; g[N8 + i] = w5;
          continue;
        }
        let f0, f1, f2, f3, f4, f5, f6, f7, f8;
        if (edge[i]) {
          this._gather(x, y, i);
          f0 = fin[0]; f1 = fin[1]; f2 = fin[2]; f3 = fin[3]; f4 = fin[4];
          f5 = fin[5]; f6 = fin[6]; f7 = fin[7]; f8 = fin[8];
        } else {
          f0 = f[i];
          f1 = f[N + i - 1];
          f2 = f[N2 + i - nx];
          f3 = f[N3 + i + 1];
          f4 = f[N4 + i + nx];
          f5 = f[N5 + i - nx - 1];
          f6 = f[N6 + i - nx + 1];
          f7 = f[N7 + i + nx + 1];
          f8 = f[N8 + i + nx - 1];
        }
        // ---- macroscopic moments ----
        const r = f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8;
        if (!(r > 0.3 && r < 3)) ok = false; // also catches NaN
        const inv = 1 / r;
        const u = (f1 - f3 + f5 - f6 - f7 + f8) * inv;
        const v = (f2 - f4 + f5 + f6 - f7 - f8) * inv;
        rho[i] = r;
        ux[i] = u;
        uy[i] = v;
        // ---- equilibrium ----
        const usq = 1.5 * (u * u + v * v);
        const r0 = w0 * r, r1 = w1 * r, r5 = w5 * r;
        const e0 = r0 * (1 - usq);
        const e1 = r1 * (1 + 3 * u + 4.5 * u * u - usq);
        const e3 = r1 * (1 - 3 * u + 4.5 * u * u - usq);
        const e2 = r1 * (1 + 3 * v + 4.5 * v * v - usq);
        const e4 = r1 * (1 - 3 * v + 4.5 * v * v - usq);
        const a = u + v, b = v - u;
        const e5 = r5 * (1 + 3 * a + 4.5 * a * a - usq);
        const e7 = r5 * (1 - 3 * a + 4.5 * a * a - usq);
        const e6 = r5 * (1 + 3 * b + 4.5 * b * b - usq);
        const e8 = r5 * (1 - 3 * b + 4.5 * b * b - usq);
        // ---- relaxation time (Smagorinsky + outlet sponge) ----
        let tau = tau0;
        if (cs2x > 0) {
          const d1 = f1 - e1, d2 = f2 - e2, d3 = f3 - e3, d4 = f4 - e4;
          const d5 = f5 - e5, d6 = f6 - e6, d7 = f7 - e7, d8 = f8 - e8;
          const dd = d5 + d6 + d7 + d8;
          const pxx = d1 + d3 + dd;
          const pyy = d2 + d4 + dd;
          const pxy = d5 - d6 + d7 - d8;
          const Q = Math.sqrt(pxx * pxx + pyy * pyy + 2 * pxy * pxy);
          tau = 0.5 * (tau0 + Math.sqrt(tau0 * tau0 + (cs2x * Q) * inv));
        }
        let sig = 0;
        if (x > spongeStart) {
          const s = (x - spongeStart) / this.sponge;
          tau += s * s * 0.6;
          sig = absorb * s * s;
        } else if (x < inLayer) {
          const s = 1 - x / inLayer;
          sig = absorb * s * s;
        }
        const om = 1 / tau;
        if (sig === 0) {
          g[i] = f0 + om * (e0 - f0);
          g[N + i] = f1 + om * (e1 - f1);
          g[N2 + i] = f2 + om * (e2 - f2);
          g[N3 + i] = f3 + om * (e3 - f3);
          g[N4 + i] = f4 + om * (e4 - f4);
          g[N5 + i] = f5 + om * (e5 - f5);
          g[N6 + i] = f6 + om * (e6 - f6);
          g[N7 + i] = f7 + om * (e7 - f7);
          g[N8 + i] = f8 + om * (e8 - f8);
        } else {
          // absorbing layer: also relax towards the undisturbed free stream (rho = 1, u = uIn)
          const t = feqIn;
          let p;
          p = f0 + om * (e0 - f0); g[i] = p - sig * (p - t[0]);
          p = f1 + om * (e1 - f1); g[N + i] = p - sig * (p - t[1]);
          p = f2 + om * (e2 - f2); g[N2 + i] = p - sig * (p - t[2]);
          p = f3 + om * (e3 - f3); g[N3 + i] = p - sig * (p - t[3]);
          p = f4 + om * (e4 - f4); g[N4 + i] = p - sig * (p - t[4]);
          p = f5 + om * (e5 - f5); g[N5 + i] = p - sig * (p - t[5]);
          p = f6 + om * (e6 - f6); g[N6 + i] = p - sig * (p - t[6]);
          p = f7 + om * (e7 - f7); g[N7 + i] = p - sig * (p - t[7]);
          p = f8 + om * (e8 - f8); g[N8 + i] = p - sig * (p - t[8]);
        }
      }
    }

    // inlet column: equilibrium at the inlet velocity (rho = 1)
    // outlet column: pressure outlet, rho = 1 with velocity extrapolated from the neighbour
    //   (equilibrium part replaced, non-equilibrium part copied: keeps the mean pressure pinned)
    const uIn = this.uIn;
    const feq = this._feq;
    for (let y = 0; y < ny; y++) {
      const i = y * nx;
      // density: 1 (fixed) or extrapolated from the first interior cell (lets pressure waves leave)
      const rIn = this.inletRho === 'fixed' ? 1 : rho[i + 1];
      equilibrium(rIn, uIn, 0, feq);
      for (let q = 0; q < 9; q++) g[q * N + i] = feq[q];
      rho[i] = rIn;
      ux[i] = uIn;
      uy[i] = 0;
      const o = i + nx - 1;
      const nb = o - 1;
      if (solid[nb]) continue;
      const un = ux[nb], vn = uy[nb], rn = rho[nb];
      for (let q = 0; q < 9; q++) {
        const eu = EX[q] * un + EY[q] * vn;
        const usq = 1.5 * (un * un + vn * vn);
        const base = W[q] * (1 + 3 * eu + 4.5 * eu * eu - usq);
        g[q * N + o] = base + (g[q * N + nb] - rn * base);
      }
      rho[o] = 1;
      ux[o] = un;
      uy[o] = vn;
    }

    this.f = g;
    this.g = f;
    this.fx = this._bfx;
    this.fy = this._bfy;
    return ok;
  }

  // Passive scalar: semi-Lagrangian advection + explicit diffusion + sources + weak cooling.
  _stepHeat() {
    const { nx, ny, solid, ux, uy, T, T2, heatSrc } = this;
    const k = this.kappa;
    const keep = 1 - this.cooling;
    const xmax = nx - 1;
    const ymax = ny - 1;
    for (let y = 0; y < ny; y++) {
      for (let x = 1; x < nx - 1; x++) {
        const i = y * nx + x;
        if (solid[i]) {
          T2[i] = 0;
          continue;
        }
        const tc = T[i];
        // advection: trace back along the local velocity, bilinear sample of fluid cells only
        let px = x - ux[i];
        let py = y - uy[i];
        if (px < 0) px = 0; else if (px > xmax) px = xmax;
        if (py < 0) py = 0; else if (py > ymax) py = ymax;
        const x0 = px | 0, y0 = py | 0;
        const x1 = x0 < xmax ? x0 + 1 : x0, y1 = y0 < ymax ? y0 + 1 : y0;
        const ax = px - x0, ay = py - y0;
        const i00 = y0 * nx + x0, i10 = y0 * nx + x1, i01 = y1 * nx + x0, i11 = y1 * nx + x1;
        let wsum = 0, acc = 0, w;
        if (!solid[i00]) { w = (1 - ax) * (1 - ay); wsum += w; acc += w * T[i00]; }
        if (!solid[i10]) { w = ax * (1 - ay); wsum += w; acc += w * T[i10]; }
        if (!solid[i01]) { w = (1 - ax) * ay; wsum += w; acc += w * T[i01]; }
        if (!solid[i11]) { w = ax * ay; wsum += w; acc += w * T[i11]; }
        const adv = wsum > 1e-6 ? acc / wsum : tc;
        // diffusion: insulated walls (neighbour outside / solid -> use centre value)
        const tl = solid[i - 1] ? tc : T[i - 1];
        const tr = solid[i + 1] ? tc : T[i + 1];
        const tu = y > 0 && !solid[i - nx] ? T[i - nx] : tc;
        const td = y < ymax && !solid[i + nx] ? T[i + nx] : tc;
        T2[i] = (adv + k * (tl + tr + tu + td - 4 * tc)) * keep + heatSrc[i];
      }
      T2[y * nx] = 0; // cold air enters
      T2[y * nx + nx - 1] = T2[y * nx + nx - 2];
    }
    this.T = T2;
    this.T2 = T;
  }

  /**
   * Heat sources. Each source {x, y, power} (cell coordinates, power per step) injects heat into
   * the fluid cells closest to it: if the point sits inside the body, the heat goes into the air
   * touching the nearest bit of skin (conduction through the body is not modelled).
   */
  setHeatSources(list) {
    const { nx, ny, solid, heatSrc } = this;
    heatSrc.fill(0);
    const touched = {}; // key -> fluid cells that receive this source's heat
    for (const s of list) {
      const cx = Math.round(s.x), cy = Math.round(s.y);
      // find the distance to the nearest fluid cell (search in growing squares)
      let dmin = Infinity;
      for (let r = 0; r < 40 && dmin === Infinity; r++) {
        for (let y = cy - r; y <= cy + r; y++)
          for (let x = cx - r; x <= cx + r; x++) {
            if (x < 1 || x >= nx - 1 || y < 0 || y >= ny) continue;
            if (!solid[y * nx + x]) dmin = Math.min(dmin, Math.hypot(x - cx, y - cy));
          }
      }
      if (dmin === Infinity) continue;
      const R = dmin + 2.5;
      const cells = [];
      let wsum = 0;
      for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++)
        for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
          if (x < 1 || x >= nx - 1 || y < 0 || y >= ny) continue;
          const i = y * nx + x;
          const d = Math.hypot(x - cx, y - cy);
          if (solid[i] || d > R) continue;
          const w = Math.exp(-((d - dmin) ** 2) / 2);
          cells.push([i, w]);
          wsum += w;
        }
      for (const [i, w] of cells) heatSrc[i] += (Math.max(0, s.power) * w) / wsum;
      if (s.key) touched[s.key] = cells.map((c) => c[0]);
    }
    return touched;
  }

  /** Total mass of fluid cells (for conservation checks). */
  totalMass() {
    let m = 0;
    for (let i = 0; i < this.N; i++) if (!this.solid[i]) m += this.rho[i];
    return m;
  }

  /** True if any macroscopic value is NaN/Infinity. */
  hasNaN() {
    const { rho, ux, uy } = this;
    for (let i = 0; i < this.N; i++) {
      if (!Number.isFinite(rho[i]) || !Number.isFinite(ux[i]) || !Number.isFinite(uy[i])) return true;
    }
    return false;
  }

  /** Kinematic viscosity in lattice units. */
  get nu() {
    return (this.tau - 0.5) / 3;
  }
}
