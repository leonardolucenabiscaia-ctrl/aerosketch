// Field rendering (colour maps) and smoke particles.
// The field is painted into an nx*ny canvas that CSS scales up with bilinear smoothing.

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 256-entry colour lookup table packed as little-endian RGBA uint32. */
function makeLut(stops) {
  const cols = stops.map(hexToRgb);
  const lut = new Uint32Array(256);
  for (let k = 0; k < 256; k++) {
    const t = (k / 255) * (cols.length - 1);
    const a = Math.min(cols.length - 2, Math.floor(t));
    const s = t - a;
    const c = cols[a].map((v, j) => Math.round(v + (cols[a + 1][j] - v) * s));
    lut[k] = (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0];
  }
  return lut;
}

export const PALETTES = {
  velocity: ['#070b14', '#13284d', '#1d5fa0', '#2aa7d6', '#6fe3d0', '#e9f7a8'],
  pressure: ['#2f7bff', '#1d3f86', '#0d1422', '#7a2230', '#ff5a3c'],
  vorticity: ['#19d3ff', '#135a7a', '#0d1422', '#7a1d63', '#ff4fc8'],
  temperature: ['#05060d', '#2a0b4f', '#6d1a6e', '#b3325a', '#e8622c', '#f9b233', '#fdf5a6'],
  dead: ['#0d1422', '#1b2a3d', '#33475e'],
  smoke: ['#05080f', '#0a1322', '#0f1d33'],
};

const LUTS = Object.fromEntries(Object.entries(PALETTES).map(([k, v]) => [k, makeLut(v)]));

export const LEGENDS = {
  smoke: { title: 'Smoke tracers', low: '', high: '', note: 'Particles carried by the local air velocity' },
  velocity: { title: 'Air speed', low: 'still', high: '1.6× wind', note: 'Magnitude of the velocity |u|' },
  pressure: { title: 'Relative pressure', low: 'suction', high: 'stagnation', note: 'Blue = low pressure, red = high pressure' },
  vorticity: { title: 'Vorticity', low: 'clockwise', high: 'counter-clockwise', note: 'Local spin of the air: shows vortices and the wake' },
  temperature: { title: 'Temperature', low: 'ambient', high: 'hot', note: 'Heat carried by the air (relative units)' },
  dead: { title: 'Dead air', low: 'moving', high: 'stagnant', note: 'Time-averaged air speed below 30% of the wind fades to amber. Heat gets trapped here.' },
};

export class FieldRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resize(canvas.width, canvas.height);
    this.tempScale = 1;
  }

  resize(nx, ny) {
    this.canvas.width = nx;
    this.canvas.height = ny;
    this.img = this.ctx.createImageData(nx, ny);
    this.buf = new Uint32Array(this.img.data.buffer);
    this.scratch = new Float32Array(nx * ny);
  }

  /**
   * Paint one frame.
   * @param sim   LBM instance
   * @param mode  one of the LEGENDS keys
   * @param avg   optional time-averaged fields { speed } used by 'dead'
   */
  draw(sim, mode, avg) {
    const { nx, ny, solid, ux, uy, rho, T } = sim;
    const N = nx * ny;
    const buf = this.buf;
    const U = Math.max(sim.uIn, 0.01);
    const solidCol = 0xff1a1410; // drawn over later by the car layer anyway
    let lut;
    if (mode === 'velocity' || mode === 'smoke') {
      lut = LUTS[mode];
      const k = mode === 'smoke' ? 0.25 * 255 / (1.6 * U) : 255 / (1.6 * U);
      for (let i = 0; i < N; i++) {
        if (solid[i]) { buf[i] = solidCol; continue; }
        const s = Math.sqrt(ux[i] * ux[i] + uy[i] * uy[i]) * k;
        buf[i] = lut[s > 255 ? 255 : s | 0];
      }
    } else if (mode === 'pressure') {
      lut = LUTS.pressure;
      // pressure coefficient Cp = (p - p_inf) / (0.5 U^2), p = rho cs^2, mapped to [-1.5, 1].
      // p_inf: undisturbed upstream pressure (top of the column next to the inlet), smoothed in time.
      let ref = 0, cnt = 0;
      for (let y = 1; y < Math.floor(ny * 0.4); y++) { ref += rho[y * nx + 2]; cnt++; }
      ref /= cnt;
      this.pRef = this.pRef ? this.pRef + (ref - this.pRef) * 0.1 : ref;
      const rref = this.pRef;
      const q = 1 / (3 * 0.5 * U * U);
      for (let i = 0; i < N; i++) {
        if (solid[i]) { buf[i] = solidCol; continue; }
        const cp = (rho[i] - rref) * q;
        let t = cp < 0 ? 0.5 + 0.5 * Math.max(-1, cp / 1.5) : 0.5 + 0.5 * Math.min(1, cp);
        buf[i] = lut[(t * 255) | 0];
      }
    } else if (mode === 'vorticity') {
      lut = LUTS.vorticity;
      const k = 1 / (0.07 * U); // shear layers saturate, the far wake stays visible
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const i = y * nx + x;
          if (solid[i]) { buf[i] = solidCol; continue; }
          const xl = x > 0 ? i - 1 : i, xr = x < nx - 1 ? i + 1 : i;
          const yu = y > 0 ? i - nx : i, yd = y < ny - 1 ? i + nx : i;
          // y grows downwards: physical (counter-clockwise positive) curl = -(dv/dx - du/dy)
          const w = -((uy[xr] - uy[xl]) - (ux[yd] - ux[yu])) * 0.5;
          let t = 0.5 + 0.5 * Math.tanh(w * k);
          buf[i] = lut[(t * 255) | 0];
        }
      }
    } else if (mode === 'temperature') {
      lut = LUTS.temperature;
      const k = 255 / this.tempScale;
      for (let i = 0; i < N; i++) {
        if (solid[i]) { buf[i] = solidCol; continue; }
        const t = Math.sqrt(Math.max(0, T[i]) * k * 255); // sqrt: show faint plumes too
        buf[i] = lut[t > 255 ? 255 : t | 0];
      }
    } else if (mode === 'dead') {
      // time-averaged speed: amber where the air is (nearly) still, dim blue where it moves.
      // The single cell layer touching a wall is skipped: it is always ~0 (no-slip) and carries no information.
      const speed = avg && avg.speed;
      const hi = 0.3 * U, lo = 0.05 * U;
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const i = y * nx + x;
          if (solid[i]) { buf[i] = solidCol; continue; }
          const s = speed ? speed[i] : Math.hypot(ux[i], uy[i]);
          const wall = (x > 0 && solid[i - 1]) || (x < nx - 1 && solid[i + 1]) || (y > 0 && solid[i - nx]) || (y < ny - 1 && solid[i + nx]);
          let t = wall ? 0 : Math.min(1, Math.max(0, (hi - s) / (hi - lo)));
          t = t * t * (3 - 2 * t);
          const v = Math.min(1, s / (1.4 * U));
          const br = 12 + v * 38, bg = 20 + v * 46, bb = 34 + v * 62;
          const r = br + (255 - br) * t, g = bg + (168 - bg) * t, b = bb + (48 - bb) * t;
          buf[i] = (255 << 24) | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0);
        }
      }
    }
    this.ctx.putImageData(this.img, 0, 0);
  }
}

/** Smoke: tracer particles released in streaks from the inlet, drawn with fading trails. */
export class Smoke {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.max = 20000;
    this.px = new Float32Array(this.max);
    this.py = new Float32Array(this.max);
    this.age = new Float32Array(this.max);
    this.lane = new Uint8Array(this.max);
    this.phase = new Uint8Array(this.max);
    this.count = 0;
    this.lanes = 26;
    this.frame = 0;
    // streaks concentrated where the car is (lower part of the tunnel)
    this.yTop = 0.28;
    this.yBot = 0.985;
  }

  clear() {
    this.count = 0;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Move particles by `steps` lattice steps worth of velocity and draw them. */
  update(sim, steps, dpr, draw = true) {
    const { nx, ny, ux, uy, solid } = sim;
    const ctx = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const sx = W / nx, sy = H / ny;

    // fade previous frame -> trails
    if (draw) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
    }

    // emit: one particle per lane per frame, lanes evenly spread over the height
    this.frame++;
    const ph = (this.frame >> 2) & 1; // alternate bands every 4 frames -> visible motion
    for (let l = 0; l < this.lanes && this.count < this.max && steps > 0; l++) {
      const k = this.count++;
      const f = this.yTop + ((l + 0.5) / this.lanes) * (this.yBot - this.yTop);
      this.px[k] = 1 + Math.random() * 0.5;
      this.py[k] = f * ny + (Math.random() - 0.5) * 0.3;
      this.age[k] = 0;
      this.lane[k] = l;
      this.phase[k] = ph;
    }

    const sub = Math.max(1, Math.ceil(steps / 4));
    const dt = steps / sub;
    ctx.lineWidth = Math.max(1, 1.1 * dpr);
    ctx.lineCap = 'round';
    const paths = [new Path2D(), new Path2D()];
    let n = this.count;
    for (let k = 0; k < n; k++) {
      let x = this.px[k], y = this.py[k];
      const x0 = x, y0 = y;
      for (let s = 0; s < sub; s++) {
        // bilinear velocity sample
        const xi = Math.min(nx - 2, Math.max(0, x | 0)), yi = Math.min(ny - 2, Math.max(0, y | 0));
        const ax = x - xi, ay = y - yi;
        const i = yi * nx + xi;
        const u = (ux[i] * (1 - ax) + ux[i + 1] * ax) * (1 - ay) + (ux[i + nx] * (1 - ax) + ux[i + nx + 1] * ax) * ay;
        const v = (uy[i] * (1 - ax) + uy[i + 1] * ax) * (1 - ay) + (uy[i + nx] * (1 - ax) + uy[i + nx + 1] * ax) * ay;
        x += u * dt;
        y += v * dt;
      }
      this.age[k] += steps;
      const cell = (y | 0) * nx + (x | 0);
      const dead = x >= nx - 2 || x < 0 || y < 0 || y >= ny - 0.5 || solid[cell] || this.age[k] > 20000;
      if (dead) {
        // swap-remove
        n--;
        this.px[k] = this.px[n]; this.py[k] = this.py[n]; this.age[k] = this.age[n];
        this.lane[k] = this.lane[n]; this.phase[k] = this.phase[n];
        k--;
        continue;
      }
      this.px[k] = x;
      this.py[k] = y;
      if (draw) {
        const pa = paths[this.phase[k]];
        pa.moveTo(x0 * sx, y0 * sy);
        pa.lineTo(x * sx + 0.01, y * sy);
      }
    }
    this.count = n;
    if (!draw) return;
    ctx.strokeStyle = 'rgba(200, 236, 255, 0.62)';
    ctx.stroke(paths[0]);
    ctx.strokeStyle = 'rgba(120, 190, 235, 0.32)';
    ctx.stroke(paths[1]);
    ctx.globalCompositeOperation = 'source-over';
  }
}
