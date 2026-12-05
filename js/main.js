// App wiring: simulation loop, UI, modes.
import { LBM, MAX_U } from './lbm.js';
import { FieldRenderer, Smoke, PALETTES, LEGENDS } from './render.js';
import { cylinderMask } from './validation.js';

const RES = { low: [192, 96], medium: [256, 128], high: [384, 192] };

const $ = (s) => document.querySelector(s);
const state = {
  res: 'medium',
  mode: 'smoke',
  paused: false,
  slow: false,
  stepsPerFrame: 6,
  budgetMs: 9,
};

const stage = $('#stage');
const fieldCanvas = $('#field');
const smokeCanvas = $('#smoke');
const uiCanvas = $('#ui');
const renderer = new FieldRenderer(fieldCanvas);
const smoke = new Smoke(smokeCanvas);
let sim;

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
  renderer.resize(nx, ny);
  const r = ny * 0.09;
  sim.setSolid(cylinderMask(nx, ny, nx * 0.25, ny * 0.5, r));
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

function drawUi() {
  const ctx = uiCanvas.getContext('2d');
  const { width: W, height: H } = uiCanvas;
  ctx.clearRect(0, 0, W, H);
  // stage (a): draw the obstacle straight from the mask
  const { nx, ny, solid } = sim;
  ctx.fillStyle = '#d9e2ee';
  const sx = W / nx, sy = H / ny;
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) if (solid[y * nx + x]) ctx.fillRect(x * sx, y * sy, sx + 0.5, sy + 0.5);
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
  drawUi();

  if (now - rateT > 1000) {
    stepsRate = (stepsCounter * 1000) / (now - rateT);
    stepsCounter = 0;
    rateT = now;
    const re = (sim.uIn * sim.ny * 0.2) / sim.nu;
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

window.addEventListener('resize', resizeCanvases);

createSim();
updateWindLabels();
setMode('smoke');
requestAnimationFrame(frame);
