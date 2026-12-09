# AeroSketch 2D

**Draw a car. Watch the air. Find the heat.**
A real-time 2D wind tunnel in the browser: sketch a car profile and watch a Lattice Boltzmann simulation of the airflow, the wake and where the heat gets trapped, live while you draw.

**▶ Live demo:** `https://YOUR-USER.github.io/aerosketch/` *(placeholder)*

<!-- GIFs: record ~8 s clips at 1200×600 and drop them in docs/ -->
| Smoke around a sedan | Vortex street behind a box | Heat trapped behind the wheel |
|---|---|---|
| `docs/smoke.gif` *(placeholder)* | `docs/vorticity.gif` *(placeholder)* | `docs/heat.gif` *(placeholder)* |

---

## What it does

- **Draw the car freehand** (mouse or touch) with brush, eraser, undo and clear, or start from a preset: sedan, hatchback, F1 with wings, wedge, brick (worst case) and teardrop. Every preset stays editable.
- **11 famous cars** to load and modify: Bugatti Chiron, Ferrari F40, Lamborghini Countach, Porsche 911, BMW M4, Tesla Model 3, Toyota Prius, VW Beetle (Fusca), VW Kombi, Mercedes G-Class and Tesla Cybertruck. They're approximate side silhouettes drawn from public dimensions (length, height, wheelbase, tyre size), not official CAD data. Car names are trademarks of their owners and are used only to identify the shapes. Electric cars come without an exhaust heat source.
- **The flow updates as you draw.** The shape is fed into the solver on every stroke.
- **Six views:** smoke tracers, velocity, pressure (Cp), vorticity, temperature and dead air (regions where the time-averaged air is almost still).
- **Heat sources** for the engine, front and rear brakes and the exhaust. They're draggable markers, and the wind carries their heat away. Where the air stalls, the heat builds up.
- **Wind-tunnel controls:** wind speed, turbulence (viscosity → Reynolds number), **moving ground** (rolling road at wind speed, like an F1 tunnel) or fixed floor, and three grid resolutions.
- **Measurements:** drag and lift/downforce indices from momentum exchange, wake length in car lengths, under-car vs over-car air speed, average/max heat under the car and the air temperature at the engine. A plain-English insight says only what the numbers clearly show.
- **A/B comparison:** save two designs and compare them side by side with % deltas. Differences inside the measurement noise are shown as "≈ same".
- **Challenges** with a personal best stored in `localStorage`:
  1. cut the box van's drag by 20% without changing its height,
  2. turn the F1 car's lift into downforce,
  3. cool the engine by 15% at low wind speed.
- **Validation page** that runs the textbook cylinder benchmark live.

## How it works

**Lattice Boltzmann, in plain words.** The tunnel is a grid of cells (256 × 128 by default). Each cell stores nine numbers: how much air is moving in each of nine directions, which are "still", the four straight neighbours and the four diagonals (the *D2Q9* lattice). Every time step does two things:

1. **Stream:** each packet of air hops into the neighbouring cell it was heading for.
2. **Collide:** inside each cell the packets relax towards the local equilibrium (*BGK* model). How fast they relax sets the viscosity of the air.

Repeated over thousands of cells and steps, these simple rules reproduce real fluid behaviour: boundary layers, separation, wakes and vortex shedding.

**Implementation details**

| Piece | Choice |
|---|---|
| Lattice / collision | D2Q9, BGK + Smagorinsky sub-grid model (C<sub>s</sub> = 0.12), fused pull-stream/collide, `Float32Array` |
| Inlet / outlet | equilibrium velocity inlet; pressure outlet with a viscous sponge. Absorbing layers at both ends relax to the free stream, which cut acoustic noise ~7× |
| Ceiling | free-slip (no artificial second boundary layer) |
| Ground | moving no-slip wall (Ladd) at wind speed, or fixed |
| Car | half-way bounce-back; forces by **momentum exchange** on every fluid→solid link |
| Heat | passive scalar: semi-Lagrangian advection + diffusion + weak uniform cooling (stands in for the heat that escapes sideways in 3D) |
| Stability | wind capped at lattice Mach 0.147; minimum viscosity tied to wind speed (cell Reynolds number U/ν ≤ 35). If NaN or runaway density shows up anyway, the flow resets with a friendly message |
| Readings | cumulative means after a 2,500-step transient. "Settled" when the drag mean drifts < 3% over 2,000 steps. Moving averages were rejected because they are biased by slow vortex shedding |
| Indices | drag index = F<sub>x</sub> / (½ ρ U² H), lift index = −F<sub>y</sub> / (½ ρ U² H), H = projected frontal height |

The solver (`js/lbm.js`) and the metrics (`js/metrics.js`) never touch the DOM, so the exact same code is tested in Node.

## Validation

`node tests/run.mjs`, or open `validate.html` to watch it run:

| Test | Result | Reference |
|---|---|---|
| Closed box, 4,000 steps | mass change 8 × 10⁻¹⁰ (float32 round-off) | exact conservation |
| Cylinder, Re = 20 | steady, mirror-symmetric wake (asymmetry 0.000), C<sub>l</sub> = 0, recirculation length **0.95 D** | ≈ 0.93 D (Dennis & Chang 1970) |
| Cylinder, Re = 150 | periodic shedding, C<sub>l</sub> amplitude 0.68, **St = 0.205** | 0.18–0.21; 16% blockage raises it slightly |
| Worst case: sharp box, max wind, min viscosity, 16k steps | mean density drift 0.02%, no NaN | stable |

Force signs were also checked with an inclined plate (±10° gives ±lift, C<sub>l</sub> ≈ 0.72).

### Famous cars, ranked by this 2D model

Drag index at the default settings (70% wind, Re ≈ 1,000, moving ground, 256 × 128). Lower is better.

| Car | Drag index | | Car | Drag index |
|---|---|---|---|---|
| Lamborghini Countach | 1.56 | | Porsche 911 | 1.83 |
| Ferrari F40 | 1.65 | | Toyota Prius | 1.97 |
| Bugatti Chiron | 1.74 | | VW Beetle (Fusca) | 2.43 |
| BMW M4 | 1.80 | | Mercedes G-Class | 2.47 |
| Tesla Model 3 / Cybertruck | 1.82 | | VW Kombi | 5.50 |

The extremes agree with intuition: the low supercars come out best and the flat-fronted Kombi worst. The Prius lands mid-table even though it's one of the slipperiest cars on the road. Its Kamm tail relies on a turbulent 3D boundary layer that this 2D, low-Re model doesn't have (see Limitations).

## Limitations (please read)

- **It's 2D.** The car is an infinitely wide extrusion of your drawing. There's no air around the sides, no trailing vortices and no crosswind. Real wakes are smaller and real numbers are different.
- **Low Reynolds number.** Re ≈ 10³ here versus ≈ 10⁷ for a real car. Boundary layers are laminar and only a few cells thick.
  - **Consequence you'll notice:** the teardrop is *not* the lowest-drag preset here. Its laminar boundary layer separates just past the thickest point, and the whole tail sits in dead air. On a real car the turbulent boundary layer stays attached. This is a genuine low-Re effect, not a bug, and the app explains it.
- **Relative numbers only.** The indices are good for comparing shapes inside this app (about ±5% run to run). They are not real C<sub>d</sub> / C<sub>l</sub> values.
- **Wheels are not simulated.** In 2D a wheel touching the road would seal the underbody completely, so wheels are drawn for reference only, and they don't rotate.
- **Heat is simplified.** There's no buoyancy, no radiation and no conduction through the body. A source puts its heat into the air touching the nearest bit of skin.
- **Small tunnel.** It has a ceiling and limited length, so blockage is ~15%, and very long wakes are reported as "> X car lengths".
- **Exaggerated ground clearance.** The presets ride a little higher than real cars so the underbody gap is at least 3 cells tall.

## Run locally

No build step and no dependencies. It needs any static server, because ES modules don't load from `file://`:

```bash
git clone https://github.com/YOUR-USER/aerosketch.git
cd aerosketch
python3 -m http.server 8000      # or: npx serve .
# open http://localhost:8000
```

Tests (Node 18+): `node tests/run.mjs` (≈ 90 s).

**Publish:** push to GitHub → *Settings → Pages → Deploy from branch → `main` / root*. Netlify: drag-and-drop the folder. No configuration needed.

Tip: open the browser console and play with `window.aero.sim` (the live solver).

## Project structure

```
index.html          app shell, controls, "How it works" dialog
validate.html       live validation page
css/style.css       dark theme, responsive layout
js/lbm.js           D2Q9 solver, boundaries, heat field, forces
js/draw.js          freehand editor, markers, car rendering
js/presets.js       preset profiles as SVG paths
js/render.js        colour maps, legends, smoke tracers
js/metrics.js       time averaging, indices, wake, insight, A/B
js/validation.js    benchmark suite (shared by Node and browser)
js/main.js          loop, UI wiring, challenges
tests/run.mjs       Node test runner
```

## Roadmap

- **Adjustable wing**: a rear wing with an angle-of-attack slider, plotting downforce vs drag.
- **Active wing / DRS**: the flap opens automatically above a speed threshold. Compare lap-style drag at both settings.
- **Wheel drag**: rotating wheels as moving-wall boundaries with a simple 2.5D wheel-arch model.
- **Export GIF / MP4** of the current view for sharing.
- **WebGL2 / WebGPU solver**: 10–50× more cells. That allows a higher Reynolds number, which would let the teardrop finally win.
- Time-averaged streamlines and surface pressure (Cp) plot along the body.
