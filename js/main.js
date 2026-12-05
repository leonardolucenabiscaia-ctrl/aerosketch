// App wiring: simulation loop, UI, modes.
import { LBM, MAX_U, minViscosity } from './lbm.js';
import { FieldRenderer, Smoke, PALETTES, LEGENDS } from './render.js';
import { Sketch, MARKERS } from './draw.js';
import { FlowStats, HEAT_REF } from './metrics.js';
import { PRESETS, presetIcon } from './presets.js';

const RES = { low: [192, 96], medium: [256, 128], high: [384, 192] };

const $ = (s) => document.querySelector(s);
const state = {
  res: 'medium',
  mode: 'smoke',
  paused: false,
  slow: false,
  stepsPerFrame: 6,
  budgetMs: 9,
  shapeDirty: true,
  heatDirty: true,
  groundShift: 0,
};

// heat output of each source relative to the engine
const SOURCE_POWER = { engine: 1, frontBrake: 0.6, rearBrake: 0.45, exhaust: 0.8 };
const P_MAX = 0.035; // engine heat per step at 100% output (lattice units)
let stats;
let heatCells = {};

const stage = $('#stage');
const fieldCanvas = $('#field');
const smokeCanvas = $('#smoke');
const uiCanvas = $('#ui');
const renderer = new FieldRenderer(fieldCanvas);
const smoke = new Smoke(smokeCanvas);
let sim;
const sketch = new Sketch(uiCanvas, {
  onShape: () => { state.shapeDirty = true; },
  onMarkers: () => { state.heatDirty = true; },
});

function windFromSlider() {
  return (MAX_U * +$('#wind').value) / 100;
}
const NU_MAX = 0.06;
function tauFromSlider() {
  // logarithmic in viscosity: 0 -> syrupy (nu = 0.06), 100 -> the lowest viscosity that is
  // still stable at the current wind speed (cell Reynolds number cap, see lbm.js)
  const t = +$('#visc').value / 100;
  const nuMin = minViscosity(windFromSlider());
  const nu = nuMin * Math.pow(NU_MAX / nuMin, 1 - t);
  return 3 * nu + 0.5;
}
function reynolds() {
  return (windFromSlider() * sim.nx * 0.28) / ((tauFromSlider() - 0.5) / 3);
}

function createSim() {
  const [nx, ny] = RES[state.res];
  sim = new LBM(nx, ny, { u: windFromSlider(), tau: tauFromSlider() });
  sim.ground = state.ground || 'moving';
  stats = new FlowStats(sim.N);
  renderer.resize(nx, ny);
  renderer.tempScale = HEAT_REF;
  state.heatDirty = true;
  state.shapeDirty = true;
  smoke.clear();
}

function resizeCanvases() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(stage.clientWidth * dpr);
  const h = Math.round(stage.clientHeight * dpr);
  for (const c of [smokeCanvas, uiCanvas]) {
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  }
  state.dpr = dpr;
}

function drawUi(steps) {
  const ctx = uiCanvas.getContext('2d');
  const { width: W, height: H } = uiCanvas;
  state.groundShift = (state.groundShift + sim.uIn * steps * (W / sim.nx)) % 1e6;
  sketch.render(ctx, W, H, {
    groundShift: state.groundShift,
    movingGround: sim.ground === 'moving',
    dpr: state.dpr,
  });
}

function setLegend(mode) {
  const L = LEGENDS[mode];
  $('#legendTitle').textContent = L.title;
  $('#legendLow').textContent = L.low;
  $('#legendHigh').textContent = L.high;
  $('#legendNote').textContent = L.note;
  const pal = mode === 'dead' ? ['#22344f', '#1a2840', '#ffa830'] : PALETTES[mode === 'smoke' ? 'velocity' : mode];
  $('#legendGradient').style.background = mode === 'smoke'
    ? 'linear-gradient(90deg,#0a1322,#bfe6ff)'
    : `linear-gradient(90deg,${pal.join(',')})`;
}

function toast(msg, warn = false, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('warn', warn);
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------------- main loop ----------------
let lastFrame = performance.now();
let stepsCounter = 0, stepsRate = 0, rateT = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  resizeCanvases();
  if (state.shapeDirty) {
    sim.setSolid(sketch.getMask(sim.nx, sim.ny));
    state.shapeDirty = false;
    state.heatDirty = true;
    stats.reset();
  }
  if (state.heatDirty) {
    updateHeatSources();
    state.heatDirty = false;
  }
  let steps = 0;
  if (!state.paused) {
    steps = state.slow ? 1 : state.stepsPerFrame;
    const t0 = performance.now();
    const ok = sim.step(steps);
    const dt = performance.now() - t0;
    if (!ok) {
      toast('The flow became unstable and was reset. Try a little less wind or turbulence.', true, 5000);
      sim.reset();
      smoke.clear();
      stats.reset();
      stats.fresh = true;
    }
    // adapt the number of steps to the time budget
    if (!state.slow) {
      const per = dt / steps;
      const target = Math.max(1, Math.min(40, Math.floor(state.budgetMs / Math.max(per, 0.01))));
      state.stepsPerFrame += Math.sign(target - state.stepsPerFrame);
    }
    stepsCounter += steps;
    stats.update(sim, steps);
  }
  renderer.draw(sim, state.mode, { speed: stats.avgSpeed });
  smoke.update(sim, state.paused ? 0 : steps, state.dpr, state.mode === 'smoke');
  drawUi(steps);

  if (now - rateT > 1000) {
    stepsRate = (stepsCounter * 1000) / (now - rateT);
    stepsCounter = 0;
    rateT = now;
    $('#hud').textContent = `${sim.nx}×${sim.ny} · ${Math.round(stepsRate)} steps/s`;
  }
  lastFrame = now;
}

// ---------------- heat ----------------
function updateHeatSources() {
  const k = (+$('#heat').value / 100) * P_MAX;
  const list = [];
  for (const [key, m] of Object.entries(sketch.markers)) {
    if (!m.on) continue;
    list.push({ key, x: m.x * sim.nx, y: m.y * sim.ny, power: k * SOURCE_POWER[key] });
  }
  heatCells = sim.setHeatSources(list);
}

function buildSourceToggles() {
  const box = $('#sources');
  box.innerHTML = '';
  for (const [key, info] of Object.entries(MARKERS)) {
    const l = document.createElement('label');
    l.className = 'src';
    l.innerHTML = `<input type="checkbox" ${sketch.markers[key].on ? 'checked' : ''}/><i style="background:${info.color}"></i>${info.label}`;
    l.querySelector('input').addEventListener('change', (e) => {
      sketch.markers[key].on = e.target.checked;
      state.heatDirty = true;
      stats.reset();
    });
    box.appendChild(l);
  }
}
$('#heat').addEventListener('input', () => {
  $('#heatOut').textContent = `${$('#heat').value}%`;
  state.heatDirty = true;
  stats.reset();
});

// ---------------- UI wiring ----------------
function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll('.modebar button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
  smokeCanvas.getContext('2d').clearRect(0, 0, smokeCanvas.width, smokeCanvas.height);
  smokeCanvas.style.display = mode === 'smoke' ? '' : 'none';
  setLegend(mode);
}
document.querySelectorAll('.modebar button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

function updateWindLabels() {
  const u = windFromSlider();
  $('#windOut').textContent = `${$('#wind').value}% · Ma ${(u * Math.sqrt(3)).toFixed(2)}`;
  $('#viscOut').textContent = `Re ≈ ${Math.round(reynolds()).toLocaleString('en')}`;
}
$('#wind').addEventListener('input', () => { sim.setWind(windFromSlider()); sim.setTau(tauFromSlider()); updateWindLabels(); stats.reset(); });
$('#visc').addEventListener('input', () => { sim.setTau(tauFromSlider()); updateWindLabels(); stats.reset(); });

$('#btnPlay').addEventListener('click', () => {
  state.paused = !state.paused;
  $('#btnPlay span').textContent = state.paused ? 'Play' : 'Pause';
  $('#icoPlay').innerHTML = state.paused ? '<path d="M7 5l12 7-12 7z"/>' : '<path d="M8 5v14M16 5v14"/>';
});
$('#btnSlow').addEventListener('click', (e) => {
  state.slow = !state.slow;
  e.currentTarget.setAttribute('aria-pressed', String(state.slow));
});
$('#btnReset').addEventListener('click', () => { sim.reset(); smoke.clear(); stats.reset(); stats.fresh = true; });

// ground & resolution
document.querySelectorAll('[data-ground]').forEach((b) => b.addEventListener('click', () => {
  state.ground = b.dataset.ground;
  sim.ground = state.ground;
  stats.reset();
  document.querySelectorAll('[data-ground]').forEach((o) => o.setAttribute('aria-checked', String(o === b)));
  toast(state.ground === 'moving' ? 'Moving ground: the floor runs at wind speed, like a rolling road.' : 'Fixed ground: a boundary layer will grow along the floor.');
}));
document.querySelectorAll('[data-res]').forEach((b) => b.addEventListener('click', () => {
  if (state.res === b.dataset.res) return;
  state.res = b.dataset.res;
  document.querySelectorAll('[data-res]').forEach((o) => o.setAttribute('aria-checked', String(o === b)));
  createSim();
  state.stepsPerFrame = 4;
}));

// drawing tools
function setTool(t) {
  sketch.setTool(t);
  document.querySelectorAll('[data-tool]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tool === t);
    b.setAttribute('aria-pressed', String(b.dataset.tool === t));
  });
}
document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
$('#brushSize').addEventListener('input', (e) => sketch.setSize(+e.target.value));
$('#btnUndo').addEventListener('click', () => { if (!sketch.undo()) toast('Nothing to undo'); });
$('#btnClear').addEventListener('click', () => sketch.clear());

// presets
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.className = 'chip';
  b.innerHTML = presetIcon(p) + `<span>${p.name}</span>`;
  b.addEventListener('click', () => loadPreset(p));
  $('#presetChips').appendChild(b);
}
function loadPreset(p) {
  sketch.loadPreset(p);
}

// keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, dialog')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); sketch.undo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'b') setTool('brush');
  else if (e.key === 'e') setTool('eraser');
  else if (e.key === 'r') $('#btnReset').click();
  else if (e.key === ' ') { e.preventDefault(); $('#btnPlay').click(); }
});

window.addEventListener('resize', resizeCanvases);

createSim();
sketch.loadPreset(PRESETS[0], { snapshot: false });
buildSourceToggles();
$('#heatOut').textContent = `${$('#heat').value}%`;
updateWindLabels();
setMode('smoke');
requestAnimationFrame(frame);
