// Free-hand car editor: brush / eraser / undo / clear, presets, draggable heat-source markers.
// The car lives in a resolution-independent "paint" canvas (2:1), which is downsampled
// to the simulation grid whenever the shape changes.
import { carToDomain, CAR_LEN } from './presets.js';

const PW = 1024;
const PH = 512;
export const DRAW_MIN_X = 0.03; // drawable zone (fraction of width): keep inlet and outlet clear
export const DRAW_MAX_X = 0.84;

export const MARKERS = {
  engine: { label: 'Engine', short: 'EN', color: '#ff7a45' },
  frontBrake: { label: 'Front brake', short: 'FB', color: '#f9b233' },
  rearBrake: { label: 'Rear brake', short: 'RB', color: '#e8a22a' },
  exhaust: { label: 'Exhaust', short: 'EX', color: '#ff4f7b' },
};

export class Sketch {
  constructor(canvas, { onShape, onMarkers } = {}) {
    this.canvas = canvas;
    this.onShape = onShape || (() => {});
    this.onMarkers = onMarkers || (() => {});
    this.paint = document.createElement('canvas');
    this.paint.width = PW;
    this.paint.height = PH;
    this.pctx = this.paint.getContext('2d', { willReadFrequently: true });
    this.carLayer = document.createElement('canvas');
    this.carDirty = true;
    this.tool = 'brush';
    this.size = 18; // CSS px
    this.undoStack = [];
    this.wheelR = 7;
    this.markers = {};
    for (const k of Object.keys(MARKERS)) this.markers[k] = { x: 0.2, y: 0.9, on: true };
    this.drag = null;
    this.stroke = null;
    this.hover = null;
    this.locked = false;
    this._bindPointer();
  }

  // ---------- editing ----------
  setTool(t) { this.tool = t; }
  setSize(px) { this.size = px; }

  _snapshot() {
    this.undoStack.push({
      img: this.pctx.getImageData(0, 0, PW, PH),
      markers: JSON.parse(JSON.stringify(this.markers)),
      wheelR: this.wheelR,
    });
    if (this.undoStack.length > 40) this.undoStack.shift();
  }

  undo() {
    const s = this.undoStack.pop();
    if (!s) return false;
    this.pctx.putImageData(s.img, 0, 0);
    this.markers = s.markers;
    this.wheelR = s.wheelR;
    this._changed(true);
    this.onMarkers();
    return true;
  }

  clear() {
    this._snapshot();
    this.pctx.clearRect(0, 0, PW, PH);
    this._changed(true);
  }

  loadPreset(p, { snapshot = true } = {}) {
    if (snapshot) this._snapshot();
    const ctx = this.pctx;
    ctx.clearRect(0, 0, PW, PH);
    const [ox, oy] = carToDomain(0, 0);
    const s = (CAR_LEN * PW) / 100; // paint px per car unit (square pixels, 2:1 domain)
    ctx.save();
    ctx.setTransform(s, 0, 0, s, ox * PW, oy * PH);
    ctx.fillStyle = '#fff';
    ctx.fill(new Path2D(p.path));
    ctx.restore();
    this.wheelR = p.wheelR;
    for (const k of Object.keys(this.markers)) {
      const pos = p.markers[k];
      if (!pos) { this.markers[k] = { ...this.markers[k], on: false }; continue; } // e.g. no exhaust on an EV
      const [x, y] = carToDomain(pos[0], pos[1]);
      this.markers[k] = { ...this.markers[k], x, y, on: true };
    }
    this._changed(true);
    this.onMarkers();
  }

  /** Serialise the drawing (for A/B and challenges). */
  save() {
    return {
      img: this.pctx.getImageData(0, 0, PW, PH),
      markers: JSON.parse(JSON.stringify(this.markers)),
      wheelR: this.wheelR,
    };
  }

  restore(s) {
    this._snapshot();
    this.pctx.putImageData(s.img, 0, 0);
    this.markers = JSON.parse(JSON.stringify(s.markers));
    this.wheelR = s.wheelR;
    this._changed(true);
    this.onMarkers();
  }

  _changed(final) {
    this.carDirty = true;
    this.onShape(final);
  }

  /** Rasterise to the simulation grid: 1 = solid. */
  getMask(nx, ny) {
    if (!this._small || this._small.width !== nx || this._small.height !== ny) {
      this._small = document.createElement('canvas');
      this._small.width = nx;
      this._small.height = ny;
      this._sctx = this._small.getContext('2d', { willReadFrequently: true });
    }
    const c = this._sctx;
    c.clearRect(0, 0, nx, ny);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    c.drawImage(this.paint, 0, 0, nx, ny);
    const d = c.getImageData(0, 0, nx, ny).data;
    const m = new Uint8Array(nx * ny);
    const x0 = Math.ceil(DRAW_MIN_X * nx), x1 = Math.floor(DRAW_MAX_X * nx);
    for (let y = 0; y < ny; y++)
      for (let x = x0; x < x1; x++) if (d[(y * nx + x) * 4 + 3] >= 128) m[y * nx + x] = 1;
    return m;
  }

  isEmpty() {
    const d = this.pctx.getImageData(0, 0, PW, PH).data;
    for (let i = 3; i < d.length; i += 64) if (d[i] > 127) return false;
    return true;
  }

  // ---------- pointer handling ----------
  _pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w: r.width, h: r.height };
  }

  _hitMarker(p) {
    const tol = (p.w < 600 ? 22 : 14) / p.w; // bigger hit area on touch screens
    let best = null, bd = Infinity;
    for (const [k, m] of Object.entries(this.markers)) {
      if (!m.on) continue;
      const dx = m.x - p.x, dy = (m.y - p.y) * (p.h / p.w);
      const d = Math.hypot(dx, dy);
      if (d < tol && d < bd) { bd = d; best = k; }
    }
    return best;
  }

  _bindPointer() {
    const el = this.canvas;
    el.addEventListener('pointerdown', (e) => {
      if (this.locked) return;
      if (e.button !== undefined && e.button > 0) return;
      const p = this._pos(e);
      try { el.setPointerCapture(e.pointerId); } catch { /* some browsers refuse capture for synthetic/stale pointers */ }
      const hit = this._hitMarker(p);
      if (hit) {
        this._snapshot();
        this.drag = hit;
        el.parentElement.classList.add('dragging');
        return;
      }
      this._snapshot();
      this.stroke = { last: p };
      this._dab(p, p);
      this._changed(false);
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      const p = this._pos(e);
      this.pointer = p;
      if (this.drag) {
        const m = this.markers[this.drag];
        m.x = Math.min(DRAW_MAX_X, Math.max(DRAW_MIN_X, p.x));
        m.y = Math.min(0.995, Math.max(0.02, p.y));
        this.onMarkers(false);
        return;
      }
      if (this.stroke) {
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        for (const ce of evs.length ? evs : [e]) {
          const q = this._pos(ce);
          this._dab(this.stroke.last, q);
          this.stroke.last = q;
        }
        this._changed(false);
        return;
      }
      this.hover = this._hitMarker(p);
      el.style.cursor = this.hover ? 'grab' : '';
    });
    const end = () => {
      if (this.drag) {
        this.drag = null;
        el.parentElement.classList.remove('dragging');
        this.onMarkers(true);
      }
      if (this.stroke) {
        this.stroke = null;
        this._changed(true);
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', () => { this.pointer = null; });
  }

  _dab(a, b) {
    const ctx = this.pctx;
    const w = (this.size / a.w) * PW;
    ctx.save();
    ctx.beginPath();
    ctx.rect(DRAW_MIN_X * PW, 0, (DRAW_MAX_X - DRAW_MIN_X) * PW, PH);
    ctx.clip();
    ctx.globalCompositeOperation = this.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = ctx.fillStyle = '#fff';
    ctx.lineWidth = w;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x * PW, a.y * PH);
    ctx.lineTo(b.x * PW + 0.01, b.y * PH);
    ctx.stroke();
    ctx.restore();
  }

  // ---------- rendering ----------
  /** Draw ground, car, wheels and markers onto the UI canvas. */
  render(ctx, W, H, { groundShift = 0, movingGround = true, showMarkers = true, dpr = 1 } = {}) {
    ctx.clearRect(0, 0, W, H);
    // drawable-zone hint while drawing
    if (this.stroke) {
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.fillRect(0, 0, DRAW_MIN_X * W, H);
      ctx.fillRect(DRAW_MAX_X * W, 0, W - DRAW_MAX_X * W, H);
    }
    // car layer (re-tinted only when the shape changes)
    const cl = this.carLayer;
    if (cl.width !== W || cl.height !== H) { cl.width = W; cl.height = H; this.carDirty = true; }
    if (this.carDirty) {
      const c = cl.getContext('2d');
      c.clearRect(0, 0, W, H);
      c.globalCompositeOperation = 'source-over';
      c.drawImage(this.paint, 0, 0, W, H);
      c.globalCompositeOperation = 'source-in';
      const gr = c.createLinearGradient(0, H * 0.55, 0, H);
      gr.addColorStop(0, '#eef3f9');
      gr.addColorStop(1, '#8a9bb1');
      c.fillStyle = gr;
      c.fillRect(0, 0, W, H);
      c.globalCompositeOperation = 'source-over';
      this.carDirty = false;
    }
    ctx.save();
    ctx.shadowColor = 'rgba(57,198,244,0.45)';
    ctx.shadowBlur = 10 * dpr;
    ctx.drawImage(cl, 0, 0);
    ctx.restore();
    // wheels (reference only, not simulated) drawn over the body like wheel arches
    const fb = this.markers.frontBrake, rb = this.markers.rearBrake;
    const wr = (this.wheelR / 100) * CAR_LEN * W;
    for (const m of [fb, rb]) {
      ctx.beginPath();
      ctx.arc(m.x * W, m.y * H, wr, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16,22,32,0.78)';
      ctx.fill();
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.strokeStyle = 'rgba(200,215,235,0.45)';
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // ground: road line with dashes that move with the belt
    const gy = H - 1.5 * dpr;
    ctx.fillStyle = '#2a3a50';
    ctx.fillRect(0, gy, W, 1.5 * dpr);
    ctx.strokeStyle = movingGround ? 'rgba(249,178,51,0.85)' : 'rgba(140,155,176,0.6)';
    ctx.lineWidth = 2 * dpr;
    ctx.setLineDash([14 * dpr, 12 * dpr]);
    ctx.lineDashOffset = movingGround ? -groundShift : 0;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
    ctx.setLineDash([]);

    // brush preview
    if (this.pointer && !this.drag && !this.hover && !this.locked) {
      ctx.beginPath();
      ctx.arc(this.pointer.x * W, this.pointer.y * H, (this.size / 2) * (W / this.pointer.w), 0, Math.PI * 2);
      ctx.strokeStyle = this.tool === 'eraser' ? 'rgba(248,113,113,0.8)' : 'rgba(57,198,244,0.8)';
      ctx.lineWidth = 1 * dpr;
      ctx.stroke();
    }

    if (!showMarkers) return;
    const k = Math.max(0.7, Math.min(1, W / dpr / 760)); // smaller markers on phones
    const r = 8 * dpr * k;
    ctx.font = `600 ${8.5 * dpr * k}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [k, m] of Object.entries(this.markers)) {
      if (!m.on) continue;
      const info = MARKERS[k];
      const x = m.x * W, y = m.y * H;
      ctx.beginPath();
      ctx.arc(x, y, r + 3 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = info.color + '33';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = info.color;
      ctx.fill();
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeStyle = '#0b0f16';
      ctx.stroke();
      ctx.fillStyle = '#140a04';
      ctx.fillText(info.short, x, y + 0.5);
      if (this.hover === k || this.drag === k) {
        ctx.font = `500 ${11 * dpr}px system-ui, sans-serif`;
        const tw = ctx.measureText(info.label).width + 12 * dpr;
        ctx.fillStyle = '#0d131dee';
        ctx.fillRect(x - tw / 2, y - r - 22 * dpr, tw, 17 * dpr);
        ctx.fillStyle = '#e6edf6';
        ctx.fillText(info.label, x, y - r - 13.5 * dpr);
        ctx.font = `600 ${8.5 * dpr * k}px system-ui, sans-serif`;
      }
    }
  }
}
