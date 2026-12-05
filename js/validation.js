// Validation suite shared by tests/run.mjs (Node) and validate.html (browser).
// Each test returns { name, pass, details, data }.
import { LBM } from './lbm.js';

export function cylinderMask(nx, ny, cx, cy, r) {
  const m = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) m[y * nx + x] = 1;
  return m;
}

/** Build a cylinder case at a target Reynolds number (no turbulence model, slip walls). */
export function makeCylinderCase({ nx = 320, ny = 128, D = 20, U = 0.06, Re = 20, offset = 0.3 } = {}) {
  const nu = (U * D) / Re;
  const tau = 3 * nu + 0.5;
  const sim = new LBM(nx, ny, { u: U, tau, smagorinsky: 0, ground: 'slip', heat: false });
  const cx = Math.round(nx * 0.22);
  // half a cell off-centre: real experiments are never perfectly symmetric either
  const cy = ny / 2 - 0.5 + offset;
  sim.setSolid(cylinderMask(nx, ny, cx, cy, D / 2));
  return { sim, cx, cy, D, U, Re, tau };
}

async function runSteps(sim, n, onChunk, chunk = 200) {
  for (let s = 0; s < n; s += chunk) {
    if (!sim.step(Math.min(chunk, n - s))) return false;
    if (onChunk) await onChunk(sim, s + chunk, n);
  }
  return true;
}

/** Low Re: steady, symmetric wake (two attached recirculation bubbles), no lift. */
export async function testSymmetricWake(onProgress) {
  const c = makeCylinderCase({ Re: 20, U: 0.05, offset: 0 });
  const { sim, cx, cy, D, U } = c;
  const lifts = [];
  const ok = await runSteps(sim, 14000, async (s, done, total) => {
    lifts.push(-s.fyAvg);
    if (onProgress) await onProgress('Symmetric wake (Re = 20)', done / total, s);
  });
  // compare ux at mirrored points behind the cylinder
  let maxAsym = 0;
  const x = Math.round(cx + D);
  const y0 = Math.floor(cy); // cy sits between rows y0 and y0 + 1
  for (let d = 0; d < D; d++) {
    const a = sim.ux[(y0 - d) * sim.nx + x];
    const b = sim.ux[(y0 + 1 + d) * sim.nx + x];
    maxAsym = Math.max(maxAsym, Math.abs(a - b) / U);
  }
  // recirculation length behind cylinder (ux < 0 on the centreline)
  let L = 0;
  const yc = Math.round(cy);
  for (let xx = Math.ceil(cx + D / 2); xx < sim.nx; xx++) {
    if (sim.ux[yc * sim.nx + xx] < 0) L = xx - (cx + D / 2);
    else if (L > 0) break;
  }
  const last = lifts.slice(-6);
  const liftRange = (Math.max(...last) - Math.min(...last)) / (0.5 * U * U * D);
  const cl = (-sim.fyAvg) / (0.5 * U * U * D);
  const cd = sim.fxAvg / (0.5 * U * U * D);
  const pass = ok && maxAsym < 0.06 && liftRange < 0.02 && Math.abs(cl) < 0.05 && L > 0;
  return {
    name: 'Symmetric steady wake at Re = 20',
    pass,
    details:
      `max |ux(top) - ux(bottom)| / U = ${maxAsym.toFixed(3)}, Cl = ${cl.toFixed(3)}, ` +
      `Cl variation = ${liftRange.toFixed(4)}, Cd = ${cd.toFixed(2)}, ` +
      `recirculation length = ${(L / D).toFixed(2)} D`,
    data: { maxAsym, cl, cd, recirc: L / D },
    sim,
  };
}

/** Higher Re: periodic vortex shedding (von Karman street), Strouhal number ~ 0.2. */
export async function testVortexShedding(onProgress) {
  const c = makeCylinderCase({ Re: 150, U: 0.06 });
  const { sim, D, U } = c;
  const warm = 18000;
  const measure = 8000;
  const lift = [];
  const ok = await runSteps(sim, warm, async (s, done, total) => {
    if (onProgress) await onProgress('Vortex shedding: developing', done / total, s);
  });
  // measurement window: sample the lift every step
  let ok2 = ok;
  for (let s = 0; s < measure && ok2; s++) {
    ok2 = sim.step(1);
    lift.push(-sim.fy / (0.5 * U * U * D));
    if (onProgress && s % 200 === 0) await onProgress('Vortex shedding: measuring', s / measure, sim, lift);
  }
  const mean = lift.reduce((a, b) => a + b, 0) / lift.length;
  let crossings = [];
  for (let k = 1; k < lift.length; k++) {
    if (lift[k - 1] - mean < 0 && lift[k] - mean >= 0) crossings.push(k);
  }
  let period = NaN;
  if (crossings.length >= 3) period = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1);
  const St = (D / period) / U;
  const amp = (Math.max(...lift) - Math.min(...lift)) / 2;
  const pass = ok2 && amp > 0.2 && St > 0.15 && St < 0.3;
  return {
    name: 'Vortex shedding at Re = 150',
    pass,
    details:
      `lift coefficient amplitude = ${amp.toFixed(2)}, shedding period = ${period.toFixed(0)} steps, ` +
      `Strouhal number St = ${St.toFixed(3)} (literature ~0.18-0.21 unconfined; blockage here ` +
      `${((D / sim.ny) * 100).toFixed(0)}% raises it slightly)`,
    data: { amp, St, period, series: lift.filter((_, k) => k % 20 === 0) },
    sim,
  };
}

/** Mass stays (approximately) constant and no NaN appears in a long run with a car-like box. */
export async function testMassAndNaN(onProgress) {
  const nx = 256, ny = 128;
  const sim = new LBM(nx, ny, { u: 0.08, tau: 0.506, smagorinsky: 0.12, ground: 'moving' });
  const m = new Uint8Array(nx * ny);
  for (let y = ny - 30; y < ny - 5; y++) for (let x = 50; x < 115; x++) m[y * nx + x] = 1;
  sim.setSolid(m);
  await runSteps(sim, 6000); // let the flow fill the domain first
  const fluid = sim.N - m.reduce((a, b) => a + b, 0);
  const samples = [];
  let ok = true;
  for (let k = 0; k < 100 && ok; k++) {
    ok = sim.step(100);
    samples.push(sim.totalMass() / fluid);
    if (onProgress && k % 5 === 0) await onProgress('Mass conservation & NaN', k / 100, sim);
  }
  const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const drift = Math.abs(mean(samples.slice(50)) - mean(samples.slice(0, 50)));
  const fluct = Math.max(...samples.map((v) => Math.abs(v - 1)));
  const nan = sim.hasNaN();
  const pass = ok && !nan && drift < 0.005 && fluct < 0.06;
    return {
    name: 'Mass conservation and stability (worst-case box, max wind, min viscosity)',
    pass,
    details:
      `mean density drift between two 5,000-step windows = ${(drift * 100).toFixed(2)}%, ` +
      `max instantaneous deviation = ${(fluct * 100).toFixed(1)}% (acoustic waves of a weakly compressible solver), NaN = ${nan}`,
    data: { drift, fluct, nan },
    sim,
  };
}

/** A closed box (all walls) must conserve mass to round-off: checks the streaming/bounce-back core. */
export async function testClosedBoxConservation() {
  const nx = 96, ny = 64;
  const sim = new LBM(nx, ny, { u: 0, tau: 0.6, smagorinsky: 0, ground: 'fixed', heat: false, absorb: 0 });
  const m = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++) {
    m[y * nx + 1] = 1; // walls just inside inlet/outlet columns
    m[y * nx + nx - 2] = 1;
  }
  for (let y = 20; y < 40; y++) for (let x = 30; x < 50; x++) m[y * nx + x] = 1;
  sim.setSolid(m);
  // stir it: give the interior an initial vortex
  const N = sim.N;
  for (let y = 0; y < ny; y++) for (let x = 2; x < nx - 2; x++) {
    const i = y * nx + x;
    if (m[i]) continue;
    const u = 0.04 * Math.sin((Math.PI * y) / ny), v = 0.03 * Math.sin((Math.PI * x) / nx);
    for (let q = 0; q < 9; q++) {
      const eu = [0, 1, 0, -1, 0, 1, -1, -1, 1][q] * u + [0, 0, 1, 0, -1, 1, 1, -1, -1][q] * v;
      sim.f[q * N + i] = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36][q] *
        (1 + 3 * eu + 4.5 * eu * eu - 1.5 * (u * u + v * v));
    }
  }
  sim.step(1);
  const m0 = sim.totalMass();
  sim.step(4000);
  const m1 = sim.totalMass();
  const drift = Math.abs(m1 - m0) / m0;
  return {
    name: 'Exact mass conservation in a closed box',
    pass: drift < 1e-4 && !sim.hasNaN(),
    details: `relative mass change after 4,000 steps = ${drift.toExponential(2)} (float32 round-off level)`,
    data: { drift },
  };
}

export const ALL_TESTS = [testClosedBoxConservation, testSymmetricWake, testVortexShedding, testMassAndNaN];
