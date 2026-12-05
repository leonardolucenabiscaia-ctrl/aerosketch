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
