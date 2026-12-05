// App wiring: simulation loop, UI, modes.
import { LBM, MAX_U } from './lbm.js';
import { FieldRenderer, Smoke, PALETTES, LEGENDS } from './render.js';
import { Sketch } from './draw.js';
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
  groundShift: 0,
};

const stage = $('#stage');
const fieldCanvas = $('#field');
const smokeCanvas = $('#smoke');
const uiCanvas = $('#ui');
const renderer = new FieldRenderer(fieldCanvas);
const smoke = new Smoke(smokeCanvas);
let sim;
const sketch = new Sketch(uiCanvas, {
  onShape: () => { state.shapeDirty = true; },
  onMarkers: () => {},
});

function windFromSlider() {
  return (MAX_U * +$('#wind').value) / 100;
}
function tauFromSlider() {
  // 0 -> very viscous (tau 0.80), 100 -> nearly inviscid (tau 0.503)
  const t = +$('#visc').value / 100;
  return 0.8 - (0.8 - 0.503) * Math.pow(t, 0.6);
}

function createSim() {
  const [nx, ny] = RES[state.res];
  sim = new LBM(nx, ny, { u: windFromSlider(), tau: tauFromSlider() });
  sim.ground = state.ground || 'moving';
  renderer.resize(nx, ny);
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
  const pal = mode === 'dead' ? ['#2a3a50', '#f0b030'] : PALETTES[mode === 'smoke' ? 'velocity' : mode];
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
    }
    // adapt the number of steps to the time budget
    if (!state.slow) {
      const per = dt / steps;
      const target = Math.max(1, Math.min(40, Math.floor(state.budgetMs / Math.max(per, 0.01))));
      state.stepsPerFrame += Math.sign(target - state.stepsPerFrame);
    }
    stepsCounter += steps;
  }
  renderer.draw(sim, state.mode);
  if (state.mode === 'smoke') smoke.update(sim, state.paused ? 0 : steps, state.dpr);
  drawUi(steps);

  if (now - rateT > 1000) {
    stepsRate = (stepsCounter * 1000) / (now - rateT);
    stepsCounter = 0;
    rateT = now;
    const re = (sim.uIn * sim.nx * 0.26) / sim.nu; // based on car length
    $('#hud').textContent = `${sim.nx}×${sim.ny}  ${Math.round(stepsRate)} steps/s\nRe ≈ ${Math.round(re).toLocaleString('en')}`;
  }
  lastFrame = now;
}

// ---------------- UI wiring ----------------
function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll('.modebar button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
  smoke.clear();
  smokeCanvas.style.display = mode === 'smoke' ? '' : 'none';
  setLegend(mode);
}
document.querySelectorAll('.modebar button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

function updateWindLabels() {
  const u = windFromSlider();
  $('#windOut').textContent = `Ma ${(u * Math.sqrt(3)).toFixed(3)}`;
  $('#viscOut').textContent = `ν ${((tauFromSlider() - 0.5) / 3).toFixed(4)}`;
}
$('#wind').addEventListener('input', () => { sim.setWind(windFromSlider()); updateWindLabels(); });
$('#visc').addEventListener('input', () => { sim.setTau(tauFromSlider()); updateWindLabels(); });

$('#btnPlay').addEventListener('click', () => {
  state.paused = !state.paused;
  $('#btnPlay span').textContent = state.paused ? 'Play' : 'Pause';
  $('#icoPlay').innerHTML = state.paused ? '<path d="M7 5l12 7-12 7z"/>' : '<path d="M8 5v14M16 5v14"/>';
});
$('#btnSlow').addEventListener('click', (e) => {
  state.slow = !state.slow;
  e.currentTarget.setAttribute('aria-pressed', String(state.slow));
});
$('#btnReset').addEventListener('click', () => { sim.reset(); smoke.clear(); });

// ground & resolution
document.querySelectorAll('[data-ground]').forEach((b) => b.addEventListener('click', () => {
  state.ground = b.dataset.ground;
  sim.ground = state.ground;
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
updateWindLabels();
setMode('smoke');
requestAnimationFrame(frame);
