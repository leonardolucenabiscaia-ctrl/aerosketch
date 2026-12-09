// Preset car profiles as SVG paths in "car units":
//   x: 0..100 along the car (one car length = 100), y: height, ground at y = 0, up is negative.
// Ground clearance is exaggerated (~5% of length instead of ~3%) so that the
// underbody gap is at least 3 cells tall at the default resolution.
// Markers (heat sources) and wheel centres use the same units.

export const PRESETS = [
  {
    id: 'sedan',
    name: 'Sedan',
    path:
      'M1,-7 C0,-12 0,-15 2,-17 L14,-19 C20,-20 28,-21 33,-21 L42,-29 C45,-31 48,-31 52,-31 ' +
      'L66,-30 C70,-29.5 72,-28 76,-24 L80,-22 L95,-21 C98,-20.5 99,-19 99,-16 L99,-9 ' +
      'C99,-6 97,-5 94,-5 L6,-5 C3,-5 1.5,-6 1,-7 Z',
    wheels: [17, 80],
    wheelR: 7,
    markers: { engine: [26, -14], frontBrake: [17, -7], rearBrake: [80, -7], exhaust: [96, -6.5] },
  },
  {
    id: 'hatch',
    name: 'Hatchback',
    path:
      'M1,-7 C0,-12 0,-16 3,-18 L15,-20 C21,-21 27,-22 31,-23 L41,-31 C44,-33 47,-33.5 51,-33.5 ' +
      'L80,-32.5 C84,-32 86,-30 87,-27 L89,-18 C89.5,-12 89.5,-8 88,-6 C87,-5 86,-5 84,-5 ' +
      'L6,-5 C3,-5 1.5,-6 1,-7 Z',
    wheels: [15, 74],
    wheelR: 7,
    markers: { engine: [24, -14], frontBrake: [15, -7], rearBrake: [74, -7], exhaust: [86, -6.5] },
  },
  {
    id: 'f1',
    name: 'F1 + wings',
    path:
      // front wing (inverted cambered element, close to the ground)
      'M-1,-6.5 C1,-3.6 8,-3.4 14,-7.5 L14,-9.4 C9,-8.6 3,-8.8 -1,-6.5 Z ' +
      // chassis: nose, cockpit, airbox, engine cover, diffuser kick-up
      'M4,-10.5 C8,-12 16,-12.5 24,-12.5 L34,-13 C38,-15.5 42,-17.5 46,-18 L52,-18.5 ' +
      'C54,-22.5 58,-24 62,-23 L65,-20.5 C72,-17.5 80,-15.5 88,-14.5 L91,-12.5 L91,-8 ' +
      'C88,-5.5 84,-4.2 80,-4.2 L30,-4.2 C22,-4.7 15,-6.8 10,-8.8 C7,-9.6 5,-9.9 4,-10.5 Z ' +
      // rear wing (inverted, raised above the engine cover)
      'M84,-21.5 C87,-18.4 94,-18.9 100,-23 L100,-26 C94,-24.2 89,-24.4 84,-21.5 Z',
    wheels: [17, 82],
    wheelR: 6.5,
    markers: { engine: [64, -12], frontBrake: [17, -6.5], rearBrake: [82, -6.5], exhaust: [90, -13] },
  },
  {
    id: 'wedge',
    name: 'Wedge',
    path: 'M1,-5 L1,-8 L90,-27 C93,-27.6 96,-27 96,-25 L96,-5 Z',
    wheels: [16, 80],
    wheelR: 7,
    markers: { engine: [70, -12], frontBrake: [16, -7], rearBrake: [80, -7], exhaust: [94, -6.5] },
  },
  {
    id: 'brick',
    name: 'Brick (worst case)',
    path: 'M8,-5 L92,-5 L92,-32 L8,-32 Z',
    wheels: [20, 80],
    wheelR: 7,
    markers: { engine: [30, -16], frontBrake: [20, -7], rearBrake: [80, -7], exhaust: [90, -6.5] },
  },
  {
    id: 'drop',
    name: 'Teardrop',
    path: 'M2,-18 C2,-27 10,-31 22,-31 C45,-31 75,-24 100,-18.5 C75,-13 45,-5 22,-5 C10,-5 2,-9 2,-18 Z',
    wheels: [18, 75],
    wheelR: 6,
    markers: { engine: [30, -16], frontBrake: [18, -7], rearBrake: [75, -8], exhaust: [96, -18] },
  },
];

// Famous cars: approximate side silhouettes hand-drawn from public dimensions
// (length, height, wheelbase, overhangs, tyre size). Not official CAD data; names are
// trademarks of their owners and are used only to identify the shape.
// Like the generic presets, ground clearance is raised a little so the underbody is resolved.
// EVs have no exhaust marker (missing markers are switched off on load).
export const FAMOUS = [
  {
    id: 'chiron',
    name: 'Bugatti Chiron',
    info: '2016 · 4.54 m × 1.21 m · mid-engine W16',
    path:
      'M0,-8 C0,-10 1,-11 3,-11.5 L14,-14 C22,-16 28,-17 33,-18.5 C38,-22 42,-26 47,-27.6 ' +
      'C50,-28.4 56,-28.4 60,-27.6 C70,-25.5 80,-22 90,-20.5 L99,-19.5 C100,-19 100,-18 100,-17 ' +
      'L100,-11 C100,-9 99,-8 97,-8 L90,-5 L8,-5 C3,-5 0,-6 0,-8 Z',
    wheels: [22, 81.7],
    wheelR: 7.6,
    markers: { engine: [68, -15], frontBrake: [22, -7.6], rearBrake: [81.7, -7.6], exhaust: [98, -10] },
  },
  {
    id: 'f40',
    name: 'Ferrari F40',
    info: '1987 · 4.36 m × 1.12 m · mid-engine V8, fixed rear wing',
    path:
      'M0,-7 L0,-9 L4,-10.5 L22,-14 C28,-15 32,-16 36,-17 L45,-25 C47,-26 49,-26.5 52,-26.5 ' +
      'L60,-26 C64,-25.5 66,-24.5 68,-23 L86,-19 L99,-18.5 L100,-17 L100,-10 L97,-7 L95,-5 ' +
      'L6,-5 C3,-5 0,-6 0,-7 Z ' +
      'M86,-22.5 L100,-24 L100,-26.5 L86,-25 Z',
    wheels: [22.5, 78.7],
    wheelR: 7.4,
    markers: { engine: [66, -14], frontBrake: [22.5, -7.4], rearBrake: [78.7, -7.4], exhaust: [98, -9] },
  },
  {
    id: 'countach',
    name: 'Lamborghini Countach',
    info: '1974 · 4.14 m × 1.07 m · the original wedge',
    path:
      'M0,-6 L0,-8 L42,-24 C44,-25.5 46,-26 49,-26 L57,-25.8 C59,-25.6 60,-25 61,-24.5 ' +
      'L96,-19.5 C98,-19.2 99,-18.5 99,-17.5 L99,-8 C99,-6 98,-5 96,-5 L3,-5 C1,-5 0,-5.5 0,-6 Z',
    wheels: [20, 79],
    wheelR: 7.5,
    markers: { engine: [64, -14], frontBrake: [20, -7.5], rearBrake: [79, -7.5], exhaust: [97, -12] },
  },
  {
    id: 'p911',
    name: 'Porsche 911',
    info: '992 · 4.52 m × 1.30 m · rear-engine fastback',
    path:
      'M0,-8 C0,-12 2,-14 6,-15 C14,-16.5 22,-17 30,-18.5 C34,-20 38,-25 44,-28 ' +
      'C47,-29.2 51,-29.3 55,-28.8 C66,-27.5 78,-23.5 90,-19.5 L98,-19 C99.5,-18.8 100,-18 100,-16.5 ' +
      'L100,-10 C100,-7 98,-5 95,-5 L6,-5 C2,-5 0,-6 0,-8 Z',
    wheels: [21, 75],
    wheelR: 7.6,
    markers: { engine: [88, -13], frontBrake: [21, -7.6], rearBrake: [75, -7.6], exhaust: [98, -8] },
  },
  {
    id: 'm4',
    name: 'BMW M4',
    info: 'G82 · 4.79 m × 1.39 m · front-engine coupé',
    path:
      'M0,-8 C0,-13 0.5,-16 2,-17.5 L12,-18.5 C22,-19.5 30,-20.5 36,-21.5 L45,-28.5 ' +
      'C47.5,-29.8 50,-30 54,-30 L63,-29.6 C68,-29.2 72,-27 77,-23.5 L82,-22.5 L96,-22 ' +
      'C98.5,-21.8 99.5,-21 99.5,-19 L99.5,-10 C99.5,-7 97.5,-5 94,-5 L5,-5 C2,-5 0,-6 0,-8 Z',
    wheels: [17.7, 77.3],
    wheelR: 7.1,
    markers: { engine: [29, -15], frontBrake: [17.7, -7.1], rearBrake: [77.3, -7.1], exhaust: [97, -7] },
  },
  {
    id: 'model3',
    name: 'Tesla Model 3',
    info: '2017 · 4.69 m × 1.44 m · electric, no grille',
    path:
      'M0,-9 C0,-13 2,-15 7,-15.8 C15,-17 22,-18 28,-19.5 C34,-23 40,-28.5 48,-30.6 ' +
      'C52,-31.3 56,-31.2 60,-30.6 C70,-29 80,-25.5 88,-22.5 L96,-21.2 C98.5,-20.8 99.5,-19.8 99.5,-18 ' +
      'L99.5,-10 C99.5,-7 97.5,-5 94,-5 L6,-5 C2,-5 0,-6.5 0,-9 Z',
    wheels: [17.7, 78.9],
    wheelR: 7.1,
    markers: { engine: [66, -10], frontBrake: [17.7, -7.1], rearBrake: [78.9, -7.1] },
  },
  {
    id: 'prius',
    name: 'Toyota Prius',
    info: 'XW30 · 4.48 m × 1.49 m · Kamm-tail hybrid',
    path:
      'M0,-9 C0,-13 2,-15.5 6,-16.5 L20,-19 C26,-21 34,-27 44,-32 C48,-33.6 52,-34 56,-33.6 ' +
      'L96,-25 L99.5,-24.6 L99.5,-11 C99.5,-7 97.5,-5 94,-5 L6,-5 C2,-5 0,-6.5 0,-9 Z',
    wheels: [20.5, 80.8],
    wheelR: 7,
    markers: { engine: [9, -13], frontBrake: [20.5, -7], rearBrake: [80.8, -7], exhaust: [96, -7] },
  },
  {
    id: 'beetle',
    name: 'VW Beetle (Fusca)',
    info: 'Type 1 · 4.08 m × 1.50 m · rear-engine, air-cooled',
    path:
      'M1,-9 C0,-12 1,-15 4,-17 C10,-20.5 20,-23 30,-25.5 C34,-31 40,-35.5 48,-37 ' +
      'C52,-37.6 56,-37.4 60,-36.5 C74,-33 86,-26 94,-18 C97,-15 98.5,-12 98.5,-9.5 ' +
      'C98.5,-7 97,-5 94,-5 L6,-5 C3,-5 1.5,-6.5 1,-9 Z',
    wheels: [17.6, 76.4],
    wheelR: 8.1,
    markers: { engine: [86, -13], frontBrake: [17.6, -8.1], rearBrake: [76.4, -8.1], exhaust: [97, -7] },
  },
  {
    id: 'kombi',
    name: 'VW Kombi',
    info: 'T2 · 4.50 m × 1.95 m · the flat-fronted bus',
    path:
      'M1,-7 C0,-12 0,-20 1,-30 C1.5,-37 3,-41.5 8,-42.5 L94,-43 C97.5,-43 99,-41 99,-38 ' +
      'L99,-9 C99,-6.5 97.5,-5 95,-5 L4,-5 C2,-5 1.2,-5.8 1,-7 Z',
    wheels: [14.4, 67.7],
    wheelR: 7.1,
    markers: { engine: [86, -13], frontBrake: [14.4, -7.1], rearBrake: [67.7, -7.1], exhaust: [97, -7] },
  },
  {
    id: 'gclass',
    name: 'Mercedes G-Class',
    info: 'W463 · 4.87 m × 1.97 m · a brick on purpose',
    path:
      'M0,-6 L0,-22 C0,-23 0.5,-23.5 1.5,-23.5 L33,-24.5 L38.5,-40 C39,-41 39.5,-41.2 40.5,-41.2 ' +
      'L96,-41 C97,-41 97.5,-40.5 97.5,-39.5 L97.5,-29 L100,-28 L100,-14 L97.5,-13 L97.5,-7 ' +
      'C97.5,-5.5 96.5,-5 95,-5 L1,-5 C0.3,-5 0,-5.5 0,-6 Z',
    wheels: [17.4, 76.7],
    wheelR: 8,
    markers: { engine: [27, -17], frontBrake: [17.4, -8], rearBrake: [76.7, -8], exhaust: [96, -7] },
  },
  {
    id: 'cybertruck',
    name: 'Tesla Cybertruck',
    info: '2023 · 5.68 m × 1.79 m · flat steel panels, electric',
    path: 'M0,-8 L0,-15 L45,-32.5 L100,-22.5 L100,-9.5 L98,-7.5 L2,-7.5 L0,-8 Z',
    wheels: [17, 81],
    wheelR: 7.8,
    markers: { engine: [66, -12], frontBrake: [17, -7.8], rearBrake: [81, -7.8] },
  },
];

export const ALL_PRESETS = [...PRESETS, ...FAMOUS];

// Placement of a car in the domain (fractions of the domain width).
export const CAR_X0 = 0.1;
export const CAR_LEN = 0.28;

/** Map car units -> domain fractions (x of width, y of height). Domain aspect is 2:1. */
export function carToDomain(cx, cy) {
  return [CAR_X0 + (cx / 100) * CAR_LEN, 1 + (cy / 100) * CAR_LEN * 2];
}

/** Small inline SVG preview for the preset chips. */
export function presetIcon(p) {
  return `<svg viewBox="-3 -36 106 38" aria-hidden="true"><path d="${p.path}"/></svg>`;
}
