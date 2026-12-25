import { circle, rrect } from './CarBody.js';

/**
 * Body designs for the garage cars (original designs, no real-world branding).
 *
 * Coordinates: f = forward (front positive, = -z), y = up, x = right; body space of the
 * physics chassis. Each design gives:
 *  - body: the sculpted skin (see BodyShape in CarBody.js): side-view top / bottom lines, plan width,
 *    cross-section (sect: half width u and height v at each knot), nose and tail shape (cutF / cutR push the
 *    face back per height, bowF / bowR per width), wheel-arch blisters (arch), fender crowns (rise),
 *    hood ridges and pressed flanks (dishes),
 *  - panels: where the skin is cut: doors [{ g0, g1 }] front first, hood, trunk or gate, bumper top heights,
 *    and what is under the hood,
 *  - cabin: the greenhouse (windshield base a, roof front rf, roof rear rr, rear glass base c,
 *    roof height and width, pillars),
 *  - interior: seat, dash, steering wheel and camera eye positions,
 *  - wheel: rim style, colours, tyre profile,
 *  - build(b): lights, grille, trim and aero using the builder in CarVisual.js. Whatever sits on a panel is
 *    mounted on it automatically and comes off with it.
 * Light outlines are given for the right side (x > 0) and mirrored.
 */
export const DESIGNS = {
  // ------------------------------------------------------------------ Starter: crisp two-door sports coupe
  coupe: {
    body: {
      front: 2.2, rear: -2.18, hw: 0.885, noseP: 5, tailP: 6,
      sect: {
        u: [0, 0.82, 0.945, 0.95, 0.94, 1, 0.985, 0.9, 0.62, 0],
        v: [0, 0, 0.06, 0.17, 0.44, 0.75, 0.86, 0.95, 0.985, 1],
      },
      shoulder: [[2.2, 0.62], [1.3, 0.72], [-0.4, 0.75], [-1.6, 0.8], [-2.18, 0.78]],
      top: [[2.2, 0.12], [2.05, 0.17], [1.6, 0.235], [0.95, 0.3], [0.2, 0.32], [-0.8, 0.36], [-1.4, 0.39], [-1.8, 0.405], [-2.18, 0.39]],
      bottom: [[2.2, -0.41], [1.9, -0.44], [0, -0.45], [-1.7, -0.44], [-2.0, -0.38], [-2.18, -0.33]],
      cutF: [[0, 0.09], [0.2, 0], [0.5, 0.025], [0.8, 0.1], [1, 0.2]], bowF: 0.13,
      cutR: [[0, 0.13], [0.3, 0.02], [0.62, 0.0], [0.85, 0.05], [1, 0.02]], bowR: 0.09,
      arch: { front: 0.05, rear: 0.062, len: 0.3 }, rise: { front: 0.035, rear: 0.03 },
      ridges: [{ x: 0.34, w: 0.07, h: 0.016, f0: 1.05, f1: 1.85 }],
      dishes: [{ f: 0.05, y: -0.17, lf: 0.8, ly: 0.12, d: 0.026 }],
    },
    panels: { doors: [{ g0: -0.52, g1: 0.84 }], hood: { g1: 1.86 }, trunk: { g0: -2.02 }, bumperF: -0.02, bumperR: 0.08, engine: 'inline' },
    cabin: {
      a: 0.96, rf: 0.14, rr: -0.72, c: -1.62, roof: [[0.14, 0.685], [-0.25, 0.705], [-0.72, 0.67]], roofHW: 0.545, crownDrop: 0.05,
      aCurve: 1.2, cCurve: 1.35, bPillars: [-0.52], sideGlassEnd: -1.06, pillars: 'paint',
    },
    interior: {
      seatX: 0.37, seatF: 0.0, cushionY: -0.2, floorY: -0.36, eyeF: -0.12, eyeY: 0.5, dashF: 0.6, wheelF: 0.32, wheelY: 0.23,
      rear: 'seats', rearF: -0.78, rearY: -0.17, shelf: -1.12, seatStyle: 'sport', wheelStyle: 'round',
      seat: 0x26272c, insert: 0x3d4048, gaugeAccent: '#ff5a2a',
    },
    wheel: { style: 'spoke', rim: 0xb8bcc4, caliper: 0xd4a017, profile: 0.3 },
    grillePattern: 'honeycomb',
    build(b) {
      // Slim swept lamps over a wide mouth
      b.headlamp({
        outline: [[0.44, 0.0], [0.66, -0.005], [0.8, 0.03], [0.835, 0.085], [0.7, 0.095], [0.47, 0.06]],
        elements: [circle(0.565, 0.034, 0.024, 22), circle(0.65, 0.042, 0.024, 22), circle(0.735, 0.055, 0.022, 22)],
        drl: [[0.45, 0.004], [0.66, 0.0], [0.795, 0.034], [0.825, 0.078], [0.812, 0.08], [0.782, 0.044], [0.655, 0.013], [0.455, 0.016]],
      });
      b.indicator('front', [[0.72, 0.082], [0.815, 0.076], [0.822, 0.084], [0.72, 0.091]]);
      b.patch('front', [[-0.42, 0.012], [0.42, 0.012], [0.4, 0.034], [-0.4, 0.034]], 'trim', 0.006, { mirror: false });
      b.patch('front', [[-0.52, -0.33], [0.52, -0.33], [0.44, -0.13], [-0.44, -0.13]], 'trim', 0.004, { mirror: false });
      b.patch('front', [[-0.5, -0.32], [0.5, -0.32], [0.42, -0.14], [-0.42, -0.14]], 'grille', 0.008, { mirror: false });
      b.bar(1, -0.235, 0.008, 'chrome', { out: 0.012, xMax: 0.46 });
      b.patch('front', [[0.6, -0.3], [0.8, -0.27], [0.78, -0.12], [0.66, -0.15]], 'trim', 0.006);
      b.patch('front', circle(0.71, -0.21, 0.032, 24), 'lampBack', 0.012);
      b.patch('front', circle(0.71, -0.21, 0.02, 20), 'head', 0.016);
      b.splitter(-0.415, { depth: 0.12, protrude: 0.018, mat: 'dark' });
      b.plate('front', -0.075, 0.42, 0.09);
      b.badge('front', 0, 0.075);
      // Sides
      b.skirt(-0.5, -0.37, 'dark', 0.012);
      b.handle(-0.36, 0.2);
      b.mirror({ f: 0.76 });
      b.windowLine('trim');
      // Tail: one lamp blade across the whole car
      b.taillamp({
        outline: [[0.02, 0.2], [0.78, 0.19], [0.85, 0.215], [0.84, 0.3], [0.74, 0.3], [0.62, 0.265], [0.02, 0.255]],
        inner: [[0.03, 0.212], [0.78, 0.202], [0.838, 0.222], [0.828, 0.288], [0.745, 0.288], [0.625, 0.253], [0.03, 0.243]],
        reverse: rrect(0.36, 0.217, 0.48, 0.24, 0.006),
        indicator: rrect(0.68, 0.222, 0.79, 0.25, 0.006),
      });
      b.plate('rear', 0.13, 0.46, 0.09);
      b.patch('rear', [[-0.66, -0.27], [0.66, -0.27], [0.6, -0.1], [-0.6, -0.1]], 'dark', 0.007, { mirror: false });
      for (const x of [-0.24, -0.08, 0.08, 0.24]) b.box(0.012, 0.1, 0.12, 'dark', x, -0.22, -b.endF(x, -0.2, -1) + 0.0);
      b.patch('rear', rrect(0.68, 0.0, 0.8, 0.02, 0.006), 'tail', 0.008);
      b.exhaust(0.47, -0.19, 0.042);
      b.box(1.16, 0.022, 0.1, 'paint', 0, b.shape.topY(-2.04, 0) + 0.012, 2.05, { rot: [0.2, 0, 0], r: 0.01, shadow: true });
    },
  },

  // ------------------------------------------------------------------ Street Racer: wide-body tuner with bolt-on arches
  street: {
    accent: 0x16181d,
    body: {
      front: 2.12, rear: -2.1, hw: 0.875, noseP: 6, tailP: 7,
      sect: {
        u: [0, 0.82, 0.94, 0.95, 0.93, 1, 0.985, 0.9, 0.62, 0],
        v: [0, 0, 0.06, 0.17, 0.45, 0.76, 0.88, 0.955, 0.985, 1],
      },
      shoulder: [[2.12, 0.66], [1.2, 0.74], [-1.2, 0.79], [-2.1, 0.78]],
      top: [[2.12, 0.13], [1.95, 0.18], [1.5, 0.24], [0.9, 0.29], [0, 0.31], [-1.0, 0.33], [-1.6, 0.35], [-2.1, 0.33]],
      bottom: [[2.12, -0.39], [1.8, -0.42], [0, -0.43], [-1.75, -0.41], [-2.1, -0.3]],
      cutF: [[0, 0.04], [0.2, 0], [0.55, 0.05], [0.8, 0.07], [1, 0.15]], bowF: 0.11,
      cutR: [[0, 0.16], [0.35, 0.03], [0.6, 0], [0.8, 0.04], [1, 0.0]], bowR: 0.06,
      arch: { front: 0.075, rear: 0.1, len: 0.24 }, rise: { front: 0.045, rear: 0.04 },
      ridges: [{ x: 0, w: 0.2, h: 0.03, f0: 1.05, f1: 1.6 }, { x: 0.46, w: 0.05, h: 0.012, f0: 1.0, f1: 1.8 }],
      dishes: [{ f: -0.05, y: -0.15, lf: 0.62, ly: 0.13, d: 0.03 }],
    },
    archLip: { mat: 'dark', width: 0.07, out: 0.022 },
    panels: { doors: [{ g0: -0.55, g1: 0.78 }], hood: { g1: 1.8 }, trunk: { g0: -1.98 }, bumperF: 0.0, bumperR: 0.07, engine: 'inline' },
    cabin: {
      a: 0.9, rf: 0.12, rr: -0.66, c: -1.44, roof: [[0.12, 0.6], [-0.25, 0.615], [-0.66, 0.59]], roofHW: 0.53, crownDrop: 0.045,
      aCurve: 1.2, cCurve: 1.2, bPillars: [-0.55], sideGlassEnd: -1.02, pillars: 'trim', quarter: 'paint',
    },
    interior: {
      seatX: 0.37, seatF: 0.0, cushionY: -0.28, floorY: -0.37, eyeF: -0.12, eyeY: 0.42, dashF: 0.56, wheelF: 0.28, wheelY: 0.17,
      rear: null, bulkhead: -0.5, seatStyle: 'sport', wheelStyle: 'flat',
      seat: 0x1c1d21, insert: 0xa8231c, stitch: 0xe03a2a, gaugeAccent: '#ff2a2a',
    },
    wheel: { style: 'multi', rim: 0xc79a4a, caliper: 0xe02020, profile: 0.27 },
    grillePattern: 'mesh',
    build(b) {
      // Angry split lamps: a thin blade above, projectors in a black pocket
      b.headlamp({
        outline: [[0.4, 0.045], [0.62, 0.015], [0.8, 0.02], [0.84, 0.09], [0.76, 0.1], [0.42, 0.075]],
        elements: [rrect(0.6, 0.036, 0.655, 0.06, 0.006), rrect(0.675, 0.036, 0.73, 0.062, 0.006), rrect(0.75, 0.04, 0.8, 0.066, 0.006)],
        drl: [[0.42, 0.064], [0.76, 0.083], [0.83, 0.078], [0.832, 0.088], [0.76, 0.095], [0.42, 0.074]],
      });
      b.indicator('front', [[0.45, 0.045], [0.58, 0.027], [0.582, 0.038], [0.46, 0.054]]);
      // Open mouth, brake ducts, canards, splitter on rods
      b.patch('front', [[-0.56, -0.35], [0.56, -0.35], [0.46, -0.03], [-0.46, -0.03]], 'trim', 0.004, { mirror: false });
      b.patch('front', [[-0.54, -0.34], [0.54, -0.34], [0.44, -0.045], [-0.44, -0.045]], 'grille', 0.008, { mirror: false });
      b.patch('front', [[0.63, -0.33], [0.82, -0.3], [0.8, -0.08], [0.68, -0.13]], 'grille', 0.008);
      b.bar(1, -0.17, 0.02, 'paint', { out: 0.01, xMax: 0.5 });
      b.splitter(-0.42, { depth: 0.2, protrude: 0.075 });
      for (const sx of [1, -1]) {
        b.box(0.17, 0.01, 0.12, 'carbon', sx * 0.8, -0.13, -(b.endF(0.8, -0.13, 1) - 0.06), { rot: [0.1, 0, sx * 0.3] });
        b.box(0.15, 0.01, 0.1, 'carbon', sx * 0.82, -0.24, -(b.endF(0.82, -0.24, 1) - 0.06), { rot: [0.1, 0, sx * 0.3] });
        b.box(0.008, 0.16, 0.008, 'metal', sx * 0.3, -0.36, -(b.endF(0.3, -0.34, 1) + 0.045), { r: 0.003, rot: [0.25, 0, 0] });
        b.patch('top', [[sx * 0.2, 1.3], [sx * 0.42, 1.25], [sx * 0.42, 1.5], [sx * 0.2, 1.58]], 'grille', 0.004, { mirror: false });
        for (const [x, f] of [[0.42, 1.72], [0.5, 1.02]]) b.patch('top', circle(sx * x, f, 0.02, 16), 'metal', 0.006, { mirror: false }); // hood pins
      }
      b.box(0.3, 0.045, 0.3, 'carbon', 0, b.shape.topY(1.28, 0) + 0.012, -1.28, { r: 0.018, shadow: true });
      b.box(0.25, 0.026, 0.012, 'grille', 0, b.shape.topY(1.43, 0) + 0.014, -1.435, { r: 0.005 });
      b.skirt(-0.5, -0.34, 'carbon', 0.02);
      b.patch('side', [[0.82, -0.14], [0.9, -0.14], [0.86, 0.08], [0.8, 0.08]], 'grille', 0.004);
      b.handle(-0.4, 0.16, 'trim');
      b.mirror({ f: 0.72, mat: 'trim' });
      // Tail
      b.taillamp({
        outline: [[0.42, 0.14], [0.8, 0.12], [0.845, 0.16], [0.83, 0.24], [0.46, 0.235]],
        inner: [[0.44, 0.15], [0.795, 0.132], [0.832, 0.164], [0.818, 0.23], [0.47, 0.225]],
        reverse: rrect(0.5, 0.16, 0.6, 0.18, 0.005),
        indicator: rrect(0.64, 0.158, 0.78, 0.18, 0.005),
      });
      b.patch('rear', rrect(-0.42, 0.15, 0.42, 0.23, 0.01), 'trim', 0.006, { mirror: false });
      b.badge('rear', 0, 0.19);
      b.plate('rear', 0.02, 0.44, 0.09);
      b.patch('rear', [[-0.74, -0.25], [0.74, -0.25], [0.66, -0.06], [-0.66, -0.06]], 'carbon', 0.007, { mirror: false });
      for (let k = -3; k <= 3; k++) b.box(0.01, 0.13, 0.22, 'carbon', k * 0.18, -0.26, -b.endF(k * 0.18, -0.22, -1) - 0.02);
      b.exhaust(0.5, -0.14, 0.055);
      b.wing({ f: -1.86, y: 0.56, span: 1.62, chord: 0.27, stalks: [0.42, -0.42], mat: 'carbon', aoa: 0.12 });
      b.patch('rear', rrect(-0.14, 0.252, 0.14, 0.264, 0.004), 'brake', 0.008, { mirror: false });
    },
  },

  // ------------------------------------------------------------------ Muscle Car: long hood, coke-bottle flanks, fastback
  muscle: {
    accent: 0xf4f4f4,
    body: {
      front: 2.5, rear: -2.48, hw: 0.945, noseP: 9, tailP: 9,
      sect: {
        u: [0, 0.84, 0.94, 0.955, 0.97, 1, 0.985, 0.935, 0.66, 0],
        v: [0, 0, 0.05, 0.14, 0.42, 0.76, 0.88, 0.955, 0.985, 1],
      },
      shoulder: [[2.5, 0.8], [1.2, 0.77], [-0.2, 0.7], [-1.2, 0.78], [-2.48, 0.82]],
      top: [[2.5, 0.27], [2.3, 0.3], [1.5, 0.325], [0.6, 0.345], [-0.4, 0.35], [-1.3, 0.38], [-2.1, 0.385], [-2.48, 0.35]],
      bottom: [[2.5, -0.33], [2.2, -0.39], [0, -0.42], [-2.1, -0.4], [-2.48, -0.27]],
      plan: [[2.5, 0.99], [1.3, 1], [-0.2, 0.96], [-1.3, 1], [-2.48, 0.97]],
      cutF: [[0, 0.12], [0.35, 0.07], [0.7, 0.03], [0.92, 0], [1, 0.035]], bowF: 0.05,
      cutR: [[0, 0.12], [0.35, 0.05], [0.8, 0.0], [1, 0.02]], bowR: 0.05,
      arch: { front: 0.03, rear: 0.05, len: 0.3 }, rise: { front: 0.025, rear: 0.055, len: 0.6 },
      ridges: [{ x: 0, w: 0.28, h: 0.035, f0: 0.8, f1: 2.2 }, { x: 0.52, w: 0.05, h: 0.012, f0: 0.8, f1: 2.25 }],
      dishes: [{ f: -0.1, y: -0.14, lf: 0.9, ly: 0.13, d: 0.03 }],
    },
    archLip: { width: 0.03, out: 0.012 },
    panels: { doors: [{ g0: -0.88, g1: 0.42 }], hood: { g0: 0.66, g1: 2.22 }, trunk: { g0: -2.34 }, bumperF: -0.1, bumperR: -0.04, engine: 'v8', engineH: 0.34, bumperMat: 'paint' },
    cabin: {
      a: 0.56, rf: -0.12, rr: -0.92, c: -1.92, roof: [[-0.12, 0.715], [-0.5, 0.73], [-0.92, 0.7]], roofHW: 0.6, crownDrop: 0.045, crownExp: 2.6,
      aCurve: 1.15, cCurve: 1.45, bPillars: [], sideGlassEnd: -1.34, pillars: 'paint',
    },
    interior: {
      seatX: 0.38, seatF: -0.42, cushionY: -0.18, floorY: -0.33, eyeF: -0.55, eyeY: 0.53, dashF: 0.22, wheelF: -0.1, wheelY: 0.27,
      rear: 'bench', rearF: -1.2, rearY: -0.15, shelf: -1.5, seatStyle: 'sport', wheelStyle: 'round',
      seat: 0x5e4029, insert: 0x7a5636, stitch: 0xc9a77a, trim: 0x1a1513, gaugeAccent: '#ffb02a', engine: 0xd8641c,
    },
    wheel: { style: 'five', rim: 0xd9dde3, caliper: 0x333333, rearWidthScale: 1.18, profile: 0.38 },
    grillePattern: 'bars',
    build(b) {
      // Full-width recessed grille holding four round lamps, chrome frame and blade bumper
      b.patch('front', rrect(-0.88, -0.06, 0.88, 0.2, 0.05), 'chrome', 0.006, { mirror: false });
      b.patch('front', rrect(-0.865, -0.045, 0.865, 0.185, 0.042), 'trim', 0.009, { mirror: false });
      b.patch('front', rrect(-0.46, -0.03, 0.46, 0.17, 0.02), 'grille', 0.013, { mirror: false });
      for (const y of [0.03, 0.11]) b.bar(1, y, 0.007, 'chrome', { out: 0.022, xMax: 0.45 });
      for (const x of [0.575, 0.755]) {
        b.patch('front', circle(x, 0.07, 0.086, 32), 'chrome', 0.014, { holes: [circle(x, 0.07, 0.072, 32).reverse()] });
        b.headlamp({ outline: circle(x, 0.07, 0.074, 32), elements: [circle(x, 0.07, 0.036, 24)], drl: null });
        b.patch('front', circle(x, 0.07, 0.066, 32), 'drl', 0.012, { list: 'heads', holes: [circle(x, 0.07, 0.058, 32).reverse()] });
      }
      b.badge('front', 0, 0.07, 1.4);
      b.bar(1, -0.135, 0.036, 'chrome', { out: 0.035 });
      for (const x of [-0.34, 0.34]) b.box(0.05, 0.11, 0.06, 'chrome', x, -0.13, -(b.endF(x, -0.13, 1) + 0.05), { r: 0.02 });
      b.indicator('front', rrect(0.54, -0.235, 0.74, -0.195, 0.015));
      b.plate('front', -0.225, 0.42, 0.085);
      b.splitter(-0.36, { depth: 0.12, protrude: 0.0, mat: 'dark' });
      // Shaker scoop and stripes
      const hy = b.shape.topY(1.35, 0);
      b.box(0.44, 0.1, 0.62, 'accent', 0, hy + 0.035, -1.35, { r: 0.045, rot: [-0.02, 0, 0], shadow: true });
      for (const sx of [1, -1]) {
        b.box(0.17, 0.045, 0.02, 'trim', sx * 0.1, hy + 0.045, -1.655, { r: 0.008 });
        b.patch('top', rrect(sx * 0.17 - 0.09, 0.67, sx * 0.17 + 0.09, 2.21, 0.004), 'accent', 0.003, { mirror: false, seg: 0.05 });
        b.patch('roof', rrect(sx * 0.17 - 0.09, -0.88, sx * 0.17 + 0.09, -0.17, 0.004), 'accent', 0.004, { mirror: false, seg: 0.05 });
        b.patch('top', rrect(sx * 0.17 - 0.09, -2.33, sx * 0.17 + 0.09, -1.99, 0.004), 'accent', 0.003, { mirror: false, seg: 0.05 });
      }
      b.skirt(-0.47, -0.35, 'trim', 0.01);
      b.handle(-0.74, 0.2, 'chrome');
      b.mirror({ f: 0.34, mat: 'chrome', scale: 0.95 });
      b.windowLine('chrome');
      for (let k = 0; k < 3; k++) b.patch('side', [[0.62 + k * 0.09, -0.02], [0.655 + k * 0.09, -0.02], [0.69 + k * 0.09, 0.14], [0.655 + k * 0.09, 0.14]], 'trim', 0.005);
      // Tail: triple vertical lamps in a black panel, chrome blade, ducktail
      b.patch('rear', rrect(-0.88, 0.06, 0.88, 0.28, 0.03), 'trim', 0.004, { mirror: false });
      for (const x of [0.44, 0.59, 0.74]) {
        b.taillamp({
          outline: rrect(x - 0.062, 0.08, x + 0.062, 0.26, 0.018), inner: rrect(x - 0.05, 0.092, x + 0.05, 0.248, 0.014), housing: 'chrome',
          reverse: x === 0.44 ? rrect(x - 0.04, 0.1, x + 0.04, 0.135, 0.008) : null,
          indicator: x === 0.74 ? rrect(x - 0.04, 0.1, x + 0.04, 0.135, 0.008) : null,
        });
      }
      b.badge('rear', 0, 0.17, 1.3);
      b.bar(-1, -0.06, 0.036, 'chrome', { out: 0.035 });
      b.plate('rear', -0.17, 0.42, 0.09);
      b.exhaust(0.6, -0.27, 0.048);
      b.box(1.56, 0.06, 0.22, 'paint', 0, b.shape.topY(-2.3, 0) + 0.006, 2.3, { r: 0.018, rot: [0.16, 0, 0], shadow: true, list: 'wing' });
    },
  },

  // ------------------------------------------------------------------ Supercar: mid-engine wedge, big side intakes
  super: {
    body: {
      front: 2.32, rear: -2.36, reachF: 0.46, hw: 0.93, noseP: 4.5, tailP: 8,
      sect: {
        u: [0, 0.82, 0.93, 0.945, 0.9, 1, 0.965, 0.84, 0.55, 0],
        v: [0, 0, 0.06, 0.17, 0.45, 0.77, 0.9, 0.965, 0.985, 1],
      },
      sectF: { u: [0, 0.82, 0.93, 0.955, 0.965, 1, 0.98, 0.88, 0.58, 0] },
      shoulder: [[2.32, 0.6], [1.3, 0.72], [0, 0.72], [-1.2, 0.82], [-2.36, 0.82]],
      top: [[2.32, -0.13], [2.1, -0.06], [1.75, 0.06], [1.38, 0.15], [1.05, 0.2], [0.4, 0.22], [-0.6, 0.24], [-1.4, 0.27], [-2.0, 0.26], [-2.36, 0.22]],
      bottom: [[2.32, -0.47], [2.0, -0.5], [0, -0.51], [-1.8, -0.49], [-2.36, -0.36]],
      cutF: [[0, 0.03], [0.2, 0], [0.6, 0.07], [1, 0.26]], bowF: 0.2,
      cutR: [[0, 0.2], [0.35, 0.06], [0.6, 0.02], [0.85, 0], [1, 0.03]], bowR: 0.07,
      arch: { front: 0.055, rear: 0.085, len: 0.34 }, rise: { front: 0.1, rear: 0.08, len: 0.5, s: 0.66 },
      dishes: [{ f: -0.35, y: -0.1, lf: 0.5, ly: 0.16, d: 0.06 }],
    },
    archGap: 0.04,
    panels: { doors: [{ g0: -0.5, g1: 0.94 }], hood: { g0: 1.16, g1: 1.96 }, trunk: { g0: -2.18, g1: -1.52 }, bumperF: -0.2, bumperR: 0.02, engine: 'rear', bayDepth: 0.36, bootDepth: 0.44 },
    cabin: {
      a: 1.08, rf: 0.2, rr: -0.5, c: -1.46, roof: [[0.2, 0.455], [-0.15, 0.465], [-0.5, 0.44]], roofHW: 0.5, crownDrop: 0.045, crownExp: 2.2,
      aCurve: 1.25, cCurve: 1.05, bPillars: [-0.5], sideGlassEnd: -0.56, pillars: 'trim', quarter: 'paint',
    },
    interior: {
      seatX: 0.36, seatF: -0.05, cushionY: -0.4, floorY: -0.45, eyeF: -0.18, eyeY: 0.3, dashF: 0.64, wheelF: 0.3, wheelY: 0.07,
      rear: null, bulkhead: -0.45, seatStyle: 'sport', wheelStyle: 'flat',
      seat: 0x1a1b1f, insert: 0x2d2f35, stitch: 0xd62a20, gaugeAccent: '#ff3b2a',
    },
    wheel: { style: 'turbine', rim: 0x1c1d21, caliper: 0xe0201b, profile: 0.25 },
    grillePattern: 'honeycomb',
    build(b) {
      // Y-shaped lamps on the fender tops, low split mouth
      b.headlamp({
        outline: [[0.46, -0.185], [0.66, -0.172], [0.79, -0.1], [0.78, -0.05], [0.68, -0.075], [0.5, -0.145]],
        elements: [rrect(0.57, -0.15, 0.61, -0.12, 0.006), rrect(0.63, -0.14, 0.67, -0.108, 0.006), rrect(0.69, -0.118, 0.73, -0.088, 0.006)],
        drl: [[0.48, -0.178], [0.66, -0.164], [0.78, -0.098], [0.776, -0.086], [0.655, -0.152], [0.485, -0.168]],
      });
      b.indicator('front', [[0.69, -0.077], [0.77, -0.058], [0.773, -0.068], [0.695, -0.09]]);
      b.patch('front', [[0.3, -0.44], [0.86, -0.41], [0.84, -0.24], [0.42, -0.3]], 'trim', 0.004);
      b.patch('front', [[0.33, -0.43], [0.84, -0.4], [0.82, -0.255], [0.44, -0.31]], 'grille', 0.008);
      b.patch('front', [[-0.24, -0.44], [0.24, -0.44], [0.3, -0.33], [-0.3, -0.33]], 'grille', 0.008, { mirror: false });
      b.splitter(-0.49, { depth: 0.2, protrude: 0.05 });
      b.badge('front', 0, -0.2);
      for (const sx of [1, -1]) b.patch('top', [[sx * 0.14, 1.45], [sx * 0.42, 1.36], [sx * 0.42, 1.52], [sx * 0.16, 1.62]], 'grille', 0.009, { mirror: false });
      // Flanks: intake ahead of the rear wheel with a floating blade, deep sill
      b.patch('side', [[-0.86, -0.2], [-0.56, -0.16], [-0.56, 0.1], [-0.72, 0.14], [-0.9, 0.12]], 'grille', 0.004);
      b.box(0.018, 0.34, 0.07, 'carbon', b.side(1)(-0.58, -0.02, 0.0)[0] + 0.004, -0.02, 0.585, { mirror: true, r: 0.007, rot: [0.2, 0, 0], list: null });
      b.skirt(-0.56, -0.4, 'carbon', 0.02);
      b.handle(-0.34, 0.1, 'trim');
      b.mirror({ f: 0.88, mat: 'paint', out: 0.18, scale: 0.88 });
      // Engine cover louvres
      for (let k = 0; k < 5; k++) b.box(0.9 - k * 0.05, 0.012, 0.075, 'carbon', 0, b.shape.topY(-1.6 - k * 0.11, 0) + 0.014, 1.6 + k * 0.11, { r: 0.005, rot: [-0.3, 0, 0], shadow: true });
      // Tail: hexagon lamps in a full-width mesh, high exhausts, diffuser
      b.patch('rear', [[-0.88, 0.03], [0.88, 0.03], [0.86, 0.17], [-0.86, 0.17]], 'trim', 0.004, { mirror: false });
      b.patch('rear', [[-0.52, 0.04], [0.52, 0.04], [0.52, 0.16], [-0.52, 0.16]], 'grille', 0.008, { mirror: false });
      b.taillamp({
        outline: [[0.55, 0.07], [0.64, 0.045], [0.8, 0.045], [0.87, 0.1], [0.8, 0.155], [0.64, 0.155], [0.55, 0.13]],
        inner: [[0.565, 0.078], [0.645, 0.056], [0.795, 0.056], [0.855, 0.1], [0.795, 0.144], [0.645, 0.144], [0.565, 0.122]],
        reverse: rrect(0.61, 0.09, 0.67, 0.11, 0.004),
        indicator: rrect(0.7, 0.088, 0.79, 0.112, 0.004),
      });
      b.patch('rear', [[-0.84, -0.32], [0.84, -0.32], [0.76, -0.1], [-0.76, -0.1]], 'carbon', 0.007, { mirror: false });
      for (let k = -3; k <= 3; k++) b.box(0.012, 0.17, 0.34, 'carbon', k * 0.2, -0.36, -b.endF(k * 0.2, -0.3, -1) - 0.06);
      b.exhaust(0.13, -0.05, 0.055);
      b.plate('rear', -0.2, 0.4, 0.085);
      b.wing({ f: -2.12, y: 0.4, span: 1.66, chord: 0.26, thick: 0.036, stalks: [0.5, -0.5], mat: 'carbon' });
      b.patch('rear', rrect(-0.16, 0.185, 0.16, 0.196, 0.004), 'brake', 0.008, { mirror: false });
    },
  },

  // ------------------------------------------------------------------ Off-Road SUV: upright box, clamshell hood, bolt-on arches
  suv: {
    body: {
      front: 2.42, rear: -2.4, hw: 0.92, noseP: 9, tailP: 12,
      sect: {
        u: [0, 0.86, 0.95, 0.965, 0.98, 1, 0.992, 0.955, 0.7, 0],
        v: [0, 0, 0.05, 0.14, 0.44, 0.84, 0.92, 0.965, 0.99, 1],
      },
      top: [[2.42, 0.46], [2.2, 0.485], [1.5, 0.505], [1.2, 0.515], [0, 0.53], [-2.4, 0.53]],
      bottom: [[2.42, -0.24], [2.2, -0.33], [1.9, -0.37], [0, -0.38], [-1.95, -0.36], [-2.4, -0.24]],
      cutF: [[0, 0.16], [0.25, 0.03], [0.45, 0], [0.9, 0.02], [1, 0.05]], bowF: 0.05,
      cutR: [[0, 0.12], [0.3, 0.02], [0.6, 0], [1, 0.01]], bowR: 0.03,
      arch: { front: 0.035, rear: 0.035, len: 0.22 },
      ridges: [{ x: 0.62, w: 0.09, h: 0.022, f0: 1.3, f1: 2.2 }, { x: 0, w: 0.24, h: 0.016, f0: 1.35, f1: 2.1 }],
    },
    archGap: 0.07,
    archLip: { mat: 'dark', width: 0.085, out: 0.045 },
    panels: {
      doors: [{ g0: 0.05, g1: 1.04 }, { g0: -0.86, g1: -0.05 }], sill: 0.2, hood: { g0: 1.26, g1: 2.22 }, gate: { w: 0.84 },
      bumperF: 0.06, bumperR: -0.02, bumperMat: 'dark', engine: 'inline', engineH: 0.38, bayDepth: 0.5,
    },
    cabin: {
      a: 1.18, rf: 0.72, rr: -2.12, c: -2.3, roof: [[0.72, 1.03], [-0.8, 1.055], [-2.12, 1.04]], roofHW: 0.755, crownDrop: 0.035, crownExp: 4,
      aCurve: 1.05, cCurve: 1.0, bPillars: [0.0, -0.95], bWidth: 0.1, sideGlassEnd: -1.96, sideGlassStart: 1.04, pillars: 'trim', quarter: 'trim', sideCurve: 0.01, roofMat: 'accent',
    },
    accent: 0xe9e6dc,
    interior: {
      seatX: 0.38, seatF: 0.25, cushionY: 0.1, floorY: -0.15, eyeF: 0.1, eyeY: 0.86, dashF: 0.85, wheelF: 0.52, wheelY: 0.6,
      rear: 'bench', rearF: -0.68, rearY: 0.13, seatStyle: 'comfort', wheelStyle: 'round', wheelR: 0.19,
      seat: 0x3a3833, insert: 0x4d4a43, stitch: 0x8a857a, gaugeAccent: '#7fd0ff',
    },
    wheel: { style: 'steel', rim: 0x8a8f96, caliper: 0x2a2a2a, profile: 0.44, tread: 'offroad' },
    grillePattern: 'bars',
    build(b) {
      // Black slotted face with round lamps, winch bumper, hoop bar
      b.patch('front', rrect(-0.86, 0.1, 0.86, 0.42, 0.06), 'dark', 0.006, { mirror: false });
      for (let k = -3; k <= 3; k++) b.patch('front', rrect(k * 0.115 - 0.036, 0.15, k * 0.115 + 0.036, 0.37, 0.034), 'trim', 0.01, { mirror: false });
      for (let k = -3; k <= 3; k++) b.patch('front', rrect(k * 0.115 - 0.03, 0.156, k * 0.115 + 0.03, 0.364, 0.028), 'grille', 0.012, { mirror: false });
      b.patch('front', circle(0.65, 0.26, 0.125, 36), 'metal', 0.012, { holes: [circle(0.65, 0.26, 0.108, 36).reverse()] });
      b.headlamp({ outline: circle(0.65, 0.26, 0.11, 36), elements: [circle(0.65, 0.26, 0.045, 24)] });
      b.patch('front', circle(0.65, 0.26, 0.1, 36), 'drl', 0.012, { list: 'heads', holes: [circle(0.65, 0.26, 0.09, 36).reverse()] });
      b.indicator('front', rrect(0.775, 0.33, 0.845, 0.385, 0.01));
      b.box(1.5, 0.14, 0.16, 'dark', 0, -0.03, -(b.shape.front + 0.05), { r: 0.03, shadow: true });
      b.box(0.52, 0.085, 0.1, 'metal', 0, 0.065, -(b.shape.front + 0.05), { r: 0.03, shadow: true }); // winch
      b.box(0.26, 0.05, 0.02, 'trim', 0, -0.03, -(b.shape.front + 0.135), { r: 0.008 });
      for (const sx of [1, -1]) {
        b.box(0.045, 0.06, 0.1, 'accent', sx * 0.48, -0.07, -(b.shape.front + 0.16), { r: 0.014 }); // tow hooks
        b.patch('front', circle(sx * 0.73, -0.15, 0.04, 20), 'lampBack', 0.012, { mirror: false });
      }
      b.patch('front', [[-0.46, -0.24], [0.46, -0.24], [0.56, -0.12], [-0.56, -0.12]], 'metal', 0.014, { mirror: false });
      b.plate('front', 0.03, 0.4, 0.09, 0.075);
      // Flanks
      b.skirt(-0.42, -0.2, 'dark', 0.02);
      b.handle(0.16, 0.4, 'trim');
      b.handle(-0.74, 0.4, 'trim');
      b.mirror({ f: 0.98, scale: 1.3, mat: 'trim' });
      for (const sx of [1, -1]) {
        b.box(0.12, 0.035, 1.75, 'metal', sx * (b.shape.spec.hw + 0.07), -0.36, 0.0, { list: null, shadow: true });
        for (const z of [-0.7, 0, 0.7]) b.box(0.1, 0.02, 0.05, 'dark', sx * (b.shape.spec.hw + 0.0), -0.36, z, { list: null });
      }
      b.patch('side', rrect(1.13, 0.2, 1.24, 0.3, 0.01), 'trim', 0.006);
      // Roof rack and light bar
      for (const sx of [1, -1]) {
        b.box(0.045, 0.045, 2.4, 'trim', sx * 0.62, b.roofY(-0.6, 0.6) + 0.07, 0.66, { list: 'roofAcc', shadow: true });
        for (const f of [0.42, -0.7, -1.72]) b.box(0.04, 0.07, 0.07, 'trim', sx * 0.62, b.roofY(f, 0.6) + 0.03, -f, { list: 'roofAcc' });
      }
      for (const f of [0.3, -0.35, -1.0, -1.65]) b.box(1.24, 0.028, 0.05, 'trim', 0, b.roofY(f, 0) + 0.075, -f, { list: 'roofAcc' });
      b.box(1.02, 0.07, 0.06, 'trim', 0, b.roofY(0.55, 0) + 0.1, -0.56, { list: 'roofAcc', r: 0.02, shadow: true });
      for (let k = -4; k <= 4; k++) b.box(0.085, 0.045, 0.008, 'lampBack', k * 0.108, b.roofY(0.55, 0) + 0.1, -0.592, { list: 'roofAcc', r: 0.003 });
      // Tail: side-hinged look with the spare wheel, square lamps
      b.taillamp({
        outline: rrect(0.79, 0.14, 0.895, 0.46, 0.02), inner: rrect(0.8, 0.24, 0.885, 0.45, 0.014),
        reverse: rrect(0.803, 0.15, 0.882, 0.185, 0.006), indicator: rrect(0.803, 0.195, 0.882, 0.23, 0.006), housing: 'dark',
      });
      b.box(1.5, 0.13, 0.14, 'dark', 0, -0.1, -(b.shape.rear - 0.04), { r: 0.03, shadow: true });
      b.plate('rear', 0.06, 0.4, 0.09, 0.0, 0.5);
      b.exhaust(0.6, -0.27, 0.04);
      b.spareWheel(b.shape.rear - 0.03, 0.36, 0.38, 0.24);
      b.box(1.3, 0.035, 0.2, 'trim', 0, b.roofY(-2.12, 0) - 0.012, 2.2, { list: 'wing', rot: [0.06, 0, 0], shadow: true });
      b.box(0.3, 0.018, 0.02, 'brake', 0, b.roofY(-2.12, 0) - 0.024, 2.305, { r: 0.005, list: 'wing' });
    },
  },

  // ------------------------------------------------------------------ City Hatch: hot hatch, short nose, floating roof
  hatch: {
    accent: 0x111317,
    body: {
      front: 1.96, rear: -1.86, hw: 0.865, noseP: 5.5, tailP: 9,
      sect: {
        u: [0, 0.83, 0.945, 0.955, 0.945, 1, 0.985, 0.91, 0.64, 0],
        v: [0, 0, 0.06, 0.16, 0.43, 0.76, 0.87, 0.955, 0.985, 1],
      },
      shoulder: [[1.96, 0.66], [1.0, 0.72], [-0.6, 0.76], [-1.86, 0.8]],
      top: [[1.96, 0.24], [1.82, 0.285], [1.4, 0.345], [0.98, 0.385], [0, 0.41], [-1.0, 0.44], [-1.86, 0.45]],
      bottom: [[1.96, -0.33], [1.7, -0.37], [0, -0.38], [-1.5, -0.37], [-1.86, -0.28]],
      cutF: [[0, 0.08], [0.2, 0], [0.55, 0.02], [0.8, 0.07], [1, 0.16]], bowF: 0.12,
      cutR: [[0, 0.1], [0.3, 0], [0.7, 0.02], [1, 0.07]], bowR: 0.06,
      arch: { front: 0.045, rear: 0.055, len: 0.26 }, rise: { front: 0.03, rear: 0.0 },
      ridges: [{ x: 0.36, w: 0.06, h: 0.014, f0: 1.1, f1: 1.65 }],
      dishes: [{ f: 0.0, y: -0.1, lf: 0.7, ly: 0.12, d: 0.028 }],
    },
    archLip: { mat: 'dark', width: 0.04, out: 0.012 },
    panels: { doors: [{ g0: -0.52, g1: 0.84 }], hood: { g0: 1.03, g1: 1.62 }, gate: { w: 0.84 }, bumperF: 0.08, bumperR: 0.04, engine: 'inline', bayDepth: 0.45, engineH: 0.3 },
    cabin: {
      a: 0.98, rf: 0.2, rr: -1.46, c: -1.76, roof: [[0.2, 0.93], [-0.7, 0.955], [-1.46, 0.92]], roofHW: 0.61, crownDrop: 0.045, crownExp: 2.6,
      aCurve: 1.15, cCurve: 1.0, bPillars: [-0.52], bWidth: 0.08, sideGlassEnd: -1.26, pillars: 'trim', quarter: 'paint', roofMat: 'accent',
    },
    interior: {
      seatX: 0.36, seatF: -0.06, cushionY: -0.08, floorY: -0.25, eyeF: -0.18, eyeY: 0.67, dashF: 0.6, wheelF: 0.3, wheelY: 0.36,
      rear: 'seats', rearF: -0.95, rearY: -0.06, shelf: -1.42, seatStyle: 'comfort', wheelStyle: 'round',
      seat: 0x33363d, insert: 0x2fa3b8, stitch: 0x7fd6e3, gaugeAccent: '#3fd0e8',
    },
    wheel: { style: 'five', rim: 0x2b2d31, caliper: 0xe0b020, profile: 0.32 },
    grillePattern: 'honeycomb',
    build(b) {
      // Round-cornered lamps with a full light ring, a slim grille between them, big lower mouth
      b.headlamp({
        outline: [[0.46, 0.115], [0.66, 0.1], [0.78, 0.125], [0.8, 0.19], [0.72, 0.21], [0.5, 0.195], [0.455, 0.16]],
        elements: [circle(0.59, 0.152, 0.03, 24), circle(0.69, 0.158, 0.03, 24)],
        drl: [[0.47, 0.125], [0.66, 0.11], [0.772, 0.133], [0.786, 0.184], [0.776, 0.186], [0.762, 0.142], [0.658, 0.121], [0.476, 0.136]],
      });
      b.indicator('front', [[0.52, 0.186], [0.72, 0.2], [0.775, 0.187], [0.772, 0.179], [0.72, 0.191], [0.525, 0.178]]);
      b.patch('front', [[-0.44, 0.125], [0.44, 0.125], [0.43, 0.17], [-0.43, 0.17]], 'trim', 0.005, { mirror: false });
      b.bar(1, 0.148, 0.006, 'accent', { out: 0.012, xMax: 0.42 });
      b.badge('front', 0, 0.148, 1.2);
      b.patch('front', [[-0.54, -0.26], [0.54, -0.26], [0.46, -0.03], [-0.46, -0.03]], 'trim', 0.004, { mirror: false });
      b.patch('front', [[-0.52, -0.25], [0.52, -0.25], [0.44, -0.04], [-0.44, -0.04]], 'grille', 0.008, { mirror: false });
      b.patch('front', [[0.62, -0.24], [0.78, -0.21], [0.77, 0.0], [0.7, 0.01]], 'trim', 0.006);
      for (let k = 0; k < 3; k++) b.patch('front', rrect(0.69, -0.17 + k * 0.05, 0.74, -0.145 + k * 0.05, 0.006), 'head', 0.012);
      b.splitter(-0.345, { depth: 0.12, protrude: 0.02, mat: 'dark' });
      b.plate('front', 0.03, 0.42, 0.085);
      // Flanks
      b.skirt(-0.42, -0.3, 'dark', 0.014);
      b.handle(-0.36, 0.28, 'paint');
      b.mirror({ f: 0.78, mat: 'accent' });
      b.patch('side', [[0.88, 0.03], [1.0, 0.07], [0.96, 0.12], [0.87, 0.09]], 'trim', 0.004);
      // Tail: C-shaped lamps, black band on the liftgate, twin pipes
      b.taillamp({
        outline: [[0.5, 0.2], [0.78, 0.18], [0.845, 0.2], [0.845, 0.36], [0.76, 0.37], [0.52, 0.33]],
        inner: [[0.52, 0.212], [0.778, 0.193], [0.83, 0.21], [0.83, 0.348], [0.765, 0.355], [0.535, 0.318]],
        reverse: rrect(0.58, 0.25, 0.67, 0.28, 0.006),
        indicator: rrect(0.7, 0.25, 0.79, 0.28, 0.006),
      });
      b.patch('rear', [[-0.48, 0.225], [0.48, 0.225], [0.48, 0.31], [-0.48, 0.31]], 'trim', 0.006, { mirror: false });
      b.badge('rear', 0, 0.268, 1.2);
      b.plate('rear', 0.12, 0.44, 0.09);
      b.patch('rear', [[-0.7, -0.22], [0.7, -0.22], [0.64, -0.05], [-0.64, -0.05]], 'dark', 0.007, { mirror: false });
      b.exhaust(0.42, -0.17, 0.045);
      b.box(1.18, 0.034, 0.26, 'accent', 0, b.roofY(-1.46, 0) - 0.02, 1.55, { r: 0.014, rot: [0.1, 0, 0], shadow: true, list: 'wing' });
      b.box(0.22, 0.014, 0.012, 'brake', 0, b.roofY(-1.46, 0) - 0.036, 1.682, { r: 0.004, list: 'wing' });
    },
  },

  // ------------------------------------------------------------------ Sport Sedan: long, formal grille, four doors
  sedan: {
    body: {
      front: 2.42, rear: -2.4, hw: 0.915, noseP: 6, tailP: 7,
      sect: {
        u: [0, 0.83, 0.945, 0.955, 0.95, 1, 0.985, 0.905, 0.63, 0],
        v: [0, 0, 0.055, 0.15, 0.43, 0.77, 0.87, 0.95, 0.985, 1],
      },
      shoulder: [[2.42, 0.68], [1.4, 0.75], [-1.2, 0.79], [-2.4, 0.8]],
      top: [[2.42, 0.17], [2.25, 0.215], [1.7, 0.275], [1.1, 0.32], [0.2, 0.34], [-1.0, 0.37], [-1.7, 0.4], [-2.4, 0.39]],
      bottom: [[2.42, -0.39], [2.1, -0.42], [0, -0.43], [-1.9, -0.42], [-2.4, -0.3]],
      cutF: [[0, 0.07], [0.2, 0.0], [0.6, 0.0], [0.85, 0.05], [1, 0.12]], bowF: 0.1,
      cutR: [[0, 0.13], [0.3, 0.02], [0.65, 0], [0.88, 0.05], [1, 0.02]], bowR: 0.07,
      arch: { front: 0.04, rear: 0.048, len: 0.3 }, rise: { front: 0.028, rear: 0.02 },
      ridges: [{ x: 0.3, w: 0.06, h: 0.015, f0: 1.2, f1: 2.1 }, { x: 0.52, w: 0.06, h: 0.01, f0: 1.2, f1: 2.0 }],
      dishes: [{ f: 0.0, y: -0.16, lf: 1.0, ly: 0.12, d: 0.024 }],
    },
    panels: { doors: [{ g0: -0.24, g1: 0.96 }, { g0: -0.94, g1: -0.32 }], hood: { g1: 2.06 }, trunk: { g0: -2.24 }, bumperF: -0.04, bumperR: 0.09, engine: 'v8', engineH: 0.28 },
    cabin: {
      a: 1.1, rf: 0.34, rr: -0.98, c: -1.72, roof: [[0.34, 0.785], [-0.35, 0.81], [-0.98, 0.77]], roofHW: 0.59, crownDrop: 0.05,
      aCurve: 1.2, cCurve: 1.3, bPillars: [-0.28, -1.02], bWidth: 0.08, sideGlassEnd: -1.3, pillars: 'paint',
    },
    interior: {
      seatX: 0.38, seatF: 0.14, cushionY: -0.18, floorY: -0.34, eyeF: 0.02, eyeY: 0.57, dashF: 0.74, wheelF: 0.46, wheelY: 0.27,
      rear: 'bench', rearF: -0.78, rearY: -0.15, shelf: -1.4, seatStyle: 'comfort', wheelStyle: 'round',
      seat: 0x2a2420, insert: 0x6b4a33, stitch: 0xb08a63, trim: 0x2a2b30, gaugeAccent: '#ffffff', engine: 0x2a4f9a,
    },
    wheel: { style: 'multi', rim: 0x9ba1a8, caliper: 0x1f5fbf, profile: 0.29 },
    grillePattern: 'bars',
    build(b) {
      // Tall chrome-framed grille cut by vertical bars, twin-element lamps
      const gr = (e) => [[-0.27 - e, -0.2 - e], [0.27 + e, -0.2 - e], [0.36 + e, -0.02], [0.31 + e, 0.125 + e], [-0.31 - e, 0.125 + e], [-0.36 - e, -0.02]];
      b.patch('front', gr(0.016), 'chrome', 0.006, { mirror: false, panel: 'frontBumper' });
      b.patch('front', gr(0), 'trim', 0.009, { mirror: false, panel: 'frontBumper' });
      for (let k = -7; k <= 7; k++) b.patch('front', rrect(k * 0.04 - 0.006, -0.185, k * 0.04 + 0.006, 0.11, 0.003), 'metal', 0.016, { mirror: false, panel: 'frontBumper' });
      b.badge('front', 0, 0.148);
      b.headlamp({
        outline: [[0.43, 0.02], [0.68, 0.0], [0.83, 0.035], [0.855, 0.1], [0.72, 0.125], [0.44, 0.1]],
        elements: [rrect(0.52, 0.035, 0.6, 0.075, 0.01), rrect(0.65, 0.035, 0.73, 0.078, 0.01)],
        drl: [[0.445, 0.03], [0.5, 0.026], [0.5, 0.084], [0.72, 0.105], [0.835, 0.088], [0.838, 0.098], [0.72, 0.117], [0.488, 0.094], [0.488, 0.037], [0.445, 0.041]],
      });
      b.indicator('front', [[0.75, 0.03], [0.825, 0.045], [0.838, 0.075], [0.765, 0.055]]);
      b.patch('front', [[0.5, -0.34], [0.84, -0.32], [0.82, -0.15], [0.56, -0.2]], 'trim', 0.005);
      b.patch('front', [[0.53, -0.33], [0.82, -0.31], [0.8, -0.17], [0.58, -0.215]], 'grille', 0.009);
      b.bar(1, -0.345, 0.01, 'chrome', { out: 0.01, xMax: 0.44 });
      b.splitter(-0.405, { depth: 0.14, protrude: 0.018, mat: 'dark' });
      b.plate('front', -0.265, 0.42, 0.085);
      // Flanks
      b.skirt(-0.48, -0.35, 'dark', 0.01);
      b.handle(-0.1, 0.24, 'chrome');
      b.handle(-0.8, 0.25, 'chrome');
      b.mirror({ f: 0.88 });
      b.windowLine('chrome');
      b.patch('side', [[1.0, -0.02], [1.06, 0.12], [1.02, 0.12], [0.965, -0.02]], 'chrome', 0.005);
      // Tail: L-shaped lamps, chrome strip, four pipes
      b.taillamp({
        outline: [[0.4, 0.24], [0.62, 0.14], [0.82, 0.13], [0.87, 0.19], [0.86, 0.31], [0.42, 0.29]],
        inner: [[0.425, 0.25], [0.63, 0.153], [0.815, 0.143], [0.857, 0.194], [0.846, 0.297], [0.435, 0.278]],
        reverse: rrect(0.56, 0.235, 0.64, 0.26, 0.006),
        indicator: rrect(0.68, 0.17, 0.79, 0.198, 0.006),
      });
      b.patch('rear', rrect(-0.4, 0.262, 0.4, 0.28, 0.006), 'chrome', 0.008, { mirror: false });
      b.badge('rear', 0, 0.32);
      b.plate('rear', 0.17, 0.46, 0.09);
      b.patch('rear', [[-0.76, -0.27], [0.76, -0.27], [0.7, -0.1], [-0.7, -0.1]], 'dark', 0.007, { mirror: false });
      for (const x of [0.46, 0.59]) b.exhaust(x, -0.19, 0.04);
      b.box(1.24, 0.02, 0.1, 'paint', 0, b.shape.topY(-2.26, 0) + 0.012, 2.27, { rot: [0.24, 0, 0], r: 0.009, shadow: true });
    },
  },

  // ------------------------------------------------------------------ Hypercar: teardrop cabin, exposed carbon, fin and swan wing
  hyper: {
    accent: 0x0d0e10,
    body: {
      front: 2.38, rear: -2.52, reachF: 0.46, hw: 0.965, noseP: 4, tailP: 7,
      sect: {
        u: [0, 0.8, 0.91, 0.93, 0.86, 1, 0.955, 0.8, 0.5, 0],
        v: [0, 0, 0.06, 0.16, 0.45, 0.8, 0.92, 0.97, 0.99, 1],
      },
      sectF: { u: [0, 0.8, 0.91, 0.94, 0.95, 1, 0.97, 0.85, 0.54, 0] },
      shoulder: [[2.38, 0.6], [1.4, 0.76], [0, 0.72], [-1.3, 0.85], [-2.52, 0.85]],
      top: [[2.38, -0.2], [2.1, -0.11], [1.75, 0.03], [1.4, 0.13], [1.1, 0.17], [0.4, 0.18], [-0.6, 0.19], [-1.4, 0.23], [-2.1, 0.22], [-2.52, 0.17]],
      bottom: [[2.38, -0.49], [2.0, -0.52], [0, -0.53], [-1.8, -0.5], [-2.52, -0.34]],
      cutF: [[0, 0.0], [0.25, 0.04], [0.6, 0.12], [1, 0.3]], bowF: 0.16,
      cutR: [[0, 0.26], [0.35, 0.1], [0.65, 0.04], [0.9, 0], [1, 0.02]], bowR: 0.05,
      arch: { front: 0.065, rear: 0.09, len: 0.38 }, rise: { front: 0.13, rear: 0.1, len: 0.5, s: 0.66 },
      ridges: [{ x: 0, w: 0.14, h: 0.035, f0: 1.3, f1: 2.1 }],
      dishes: [{ f: -0.3, y: -0.14, lf: 0.5, ly: 0.17, d: 0.09 }],
    },
    archGap: 0.04,
    panels: { doors: [{ g0: -0.46, g1: 0.98 }], hood: { g0: 1.22, g1: 1.95 }, trunk: { g0: -2.34, g1: -1.5 }, bumperF: -0.27, bumperR: -0.02, engine: 'rear', bayDepth: 0.3, bootDepth: 0.42, trunkMat: 'carbon' },
    cabin: {
      a: 1.14, rf: 0.24, rr: -0.4, c: -1.44, roof: [[0.24, 0.415], [-0.07, 0.425], [-0.4, 0.405]], roofHW: 0.46, crownDrop: 0.055, crownExp: 2.1,
      aCurve: 1.3, cCurve: 0.95, bPillars: [-0.46], sideGlassEnd: -0.5, pillars: 'trim', quarter: 'trim', glassRoof: true, rearGlass: false, tailMat: 'trim',
    },
    interior: {
      seatX: 0.35, seatF: -0.08, cushionY: -0.42, floorY: -0.47, eyeF: -0.2, eyeY: 0.26, dashF: 0.66, wheelF: 0.3, wheelY: 0.04,
      rear: null, bulkhead: -0.46, seatStyle: 'sport', wheelStyle: 'flat',
      seat: 0x101114, insert: 0x00a3c4, stitch: 0x37d6f0, gaugeAccent: '#37d6f0', engine: 0x0091b0,
    },
    wheel: { style: 'turbine', rim: 0xb9bec6, caliper: 0x00a3c4, profile: 0.24 },
    grillePattern: 'honeycomb',
    build(b) {
      // Four light blades stacked at each corner, a keel splitting two huge ducts
      for (let k = 0; k < 3; k++) {
        const y = -0.225 + k * 0.034, x0 = 0.5 + k * 0.03;
        b.headlamp({ outline: [[x0, y], [0.79, y + 0.04], [0.795, y + 0.06], [x0 + 0.01, y + 0.02]], elements: [], drl: [[x0 + 0.01, y + 0.004], [0.782, y + 0.043], [0.787, y + 0.056], [x0 + 0.016, y + 0.015]] });
      }
      b.patch('front', circle(0.45, -0.205, 0.022, 20), 'lampBack', 0.006);
      b.patch('front', circle(0.45, -0.205, 0.015, 20), 'head', 0.01, { list: 'heads' });
      b.indicator('front', [[0.6, -0.246], [0.78, -0.216], [0.782, -0.204], [0.605, -0.234]]);
      b.patch('front', [[0.1, -0.46], [0.9, -0.43], [0.88, -0.29], [0.22, -0.31]], 'trim', 0.004);
      b.patch('front', [[0.13, -0.45], [0.88, -0.42], [0.86, -0.3], [0.24, -0.32]], 'grille', 0.008);
      b.splitter(-0.505, { depth: 0.26, protrude: 0.07 });
      for (const sx of [1, -1]) b.box(0.012, 0.12, 0.22, 'carbon', sx * 0.66, -0.44, -(b.endF(0.66, -0.42, 1) + 0.0));
      b.badge('front', 0, -0.265, 0.9);
      for (const sx of [1, -1]) b.patch('top', [[sx * 0.18, 1.42], [sx * 0.5, 1.32], [sx * 0.48, 1.66], [sx * 0.2, 1.78]], 'grille', 0.012, { mirror: false });
      // Roof scoop feeding a full-length fin
      b.box(0.24, 0.07, 0.4, 'carbon', 0, b.roofY(-0.2, 0) + 0.02, 0.2, { r: 0.03, list: 'roofAcc', shadow: true });
      b.box(0.18, 0.045, 0.012, 'grille', 0, b.roofY(-0.0, 0) + 0.03, -0.002, { r: 0.006, list: 'roofAcc' });
      b.box(0.014, 0.17, 0.8, 'carbon', 0, b.shape.topY(-1.95, 0) + 0.07, 1.92, { list: null, shadow: true });
      // Flanks: hollow door leading to the intake, carbon sill
      b.patch('side', [[-0.84, -0.26], [-0.52, -0.22], [-0.5, 0.06], [-0.66, 0.12], [-0.88, 0.1]], 'grille', 0.004);
      b.box(0.016, 0.4, 0.09, 'carbon', b.side(1)(-0.54, -0.06, 0.0)[0] + 0.02, -0.06, 0.55, { mirror: true, r: 0.006, rot: [0.3, 0, 0], list: null });
      b.skirt(-0.58, -0.41, 'carbon', 0.026);
      b.mirror({ f: 0.92, mat: 'carbon', out: 0.2, scale: 0.8 });
      for (let k = 0; k < 6; k++) for (const sx of [1, -1]) b.box(0.32, 0.01, 0.07, 'trim', sx * 0.24, b.shape.topY(-1.58 - k * 0.11, 0.2) + 0.014, 1.58 + k * 0.11, { r: 0.004, rot: [-0.3, 0, 0] });
      // Tail: open mesh with thin light blades, centre exhaust, deep diffuser, swan-neck wing
      b.patch('rear', [[-0.9, -0.01], [0.9, -0.01], [0.88, 0.14], [-0.88, 0.14]], 'grille', 0.005, { mirror: false });
      b.taillamp({
        outline: [[0.08, 0.105], [0.86, 0.1], [0.915, 0.06], [0.915, 0.12], [0.87, 0.13], [0.08, 0.128]],
        inner: [[0.085, 0.11], [0.862, 0.106], [0.906, 0.076], [0.906, 0.115], [0.868, 0.124], [0.085, 0.123]],
        reverse: rrect(0.3, 0.11, 0.42, 0.123, 0.004),
        indicator: rrect(0.62, 0.108, 0.76, 0.122, 0.004),
      });
      b.patch('rear', [[-0.92, -0.33], [0.92, -0.33], [0.84, -0.05], [-0.84, -0.05]], 'carbon', 0.007, { mirror: false });
      for (let k = -4; k <= 4; k++) if (k) b.box(0.012, 0.2, 0.42, 'carbon', k * 0.18, -0.36, -b.endF(k * 0.18, -0.3, -1) - 0.1);
      b.exhaust(0.1, 0.045, 0.05);
      b.plate('rear', -0.17, 0.4, 0.085);
      b.wing({ f: -2.2, y: 0.44, span: 1.78, chord: 0.3, thick: 0.034, aoa: 0.1, stalks: [0.34, -0.34], mat: 'carbon' });
      b.patch('rear', rrect(-0.05, 0.08, 0.05, 0.13, 0.004), 'brake', 0.01, { mirror: false });
    },
  },

  // ------------------------------------------------------------------ Pickup Truck: heavy face, crew cab, real load bed under a cover
  pickup: {
    body: {
      front: 2.66, rear: -2.76, hw: 0.985, noseP: 10, tailP: 16,
      sect: {
        u: [0, 0.87, 0.95, 0.965, 0.98, 1, 0.992, 0.955, 0.7, 0],
        v: [0, 0, 0.05, 0.13, 0.42, 0.84, 0.92, 0.968, 0.99, 1],
      },
      shoulder: [[2.66, 0.86], [1.2, 0.82], [-2.76, 0.84]],
      top: [[2.66, 0.58], [2.4, 0.61], [1.7, 0.63], [1.3, 0.64], [0, 0.65], [-0.8, 0.66], [-2.76, 0.66]],
      bottom: [[2.66, -0.18], [2.4, -0.28], [2.1, -0.33], [0, -0.35], [-2.2, -0.32], [-2.76, -0.18]],
      cutF: [[0, 0.16], [0.25, 0.03], [0.45, 0], [0.9, 0.01], [1, 0.05]], bowF: 0.05,
      cutR: [[0, 0.1], [0.25, 0], [0.7, 0], [1, 0.0]], bowR: 0.02,
      arch: { front: 0.05, rear: 0.05, len: 0.26 },
      ridges: [{ x: 0.5, w: 0.12, h: 0.03, f0: 1.5, f1: 2.4 }],
      dishes: [{ f: 0.2, y: 0.06, lf: 1.2, ly: 0.13, d: 0.018 }],
    },
    archGap: 0.08,
    archLip: { mat: 'dark', width: 0.075, out: 0.03 },
    panels: {
      doors: [{ g0: 0.12, g1: 1.18 }, { g0: -0.62, g1: 0.02 }], sill: 0.2, hood: { g0: 1.42, g1: 2.46 }, trunk: { g0: -2.64, g1: -0.82 },
      bumperF: 0.1, bumperR: -0.02, bumperMat: 'dark', engine: 'v8', engineH: 0.4, bayDepth: 0.55, bootDepth: 0.5, trunkMat: 'dark', bedX: 0.72, bedMat: 'jamb',
    },
    cabin: {
      a: 1.32, rf: 0.84, rr: -0.6, c: -0.76, roof: [[0.84, 1.19], [0.1, 1.215], [-0.6, 1.2]], roofHW: 0.79, crownDrop: 0.035, crownExp: 4,
      aCurve: 1.05, cCurve: 1.0, bPillars: [0.07], bWidth: 0.1, sideGlassEnd: -0.56, sideGlassStart: 1.18, pillars: 'paint', quarter: 'trim', sideCurve: 0.012,
    },
    interior: {
      seatX: 0.4, seatF: 0.48, cushionY: 0.24, floorY: -0.02, eyeF: 0.32, eyeY: 0.98, dashF: 1.08, wheelF: 0.74, wheelY: 0.74,
      rear: 'bench', rearF: -0.3, rearY: 0.27, seatStyle: 'comfort', wheelStyle: 'round', wheelR: 0.2,
      seat: 0x3b3a36, insert: 0x55524a, stitch: 0x8a857a, gaugeAccent: '#ffb02a', engine: 0x30343a,
    },
    wheel: { style: 'steel', rim: 0x2a2c30, caliper: 0x2a2a2a, profile: 0.45, tread: 'offroad' },
    grillePattern: 'mesh',
    build(b) {
      // Slab grille with a thick chrome crossbar, stacked C lamps, steel bumper
      b.patch('front', rrect(-0.62, 0.15, 0.62, 0.54, 0.05), 'chrome', 0.006, { mirror: false });
      b.patch('front', rrect(-0.6, 0.17, 0.6, 0.52, 0.04), 'grille', 0.018, { mirror: false });
      b.box(1.22, 0.075, 0.04, 'chrome', 0, 0.35, -(b.endF(0, 0.35, 1) + 0.012), { r: 0.016, shadow: true });
      b.badge('front', 0, 0.35, 1.8, 0.045);
      b.headlamp({
        outline: rrect(0.67, 0.18, 0.935, 0.52, 0.03),
        elements: [rrect(0.75, 0.38, 0.89, 0.44, 0.012), rrect(0.75, 0.27, 0.89, 0.33, 0.012)],
        drl: [[0.69, 0.2], [0.91, 0.2], [0.91, 0.222], [0.714, 0.222], [0.714, 0.478], [0.91, 0.478], [0.91, 0.5], [0.69, 0.5]],
      });
      b.indicator('front', rrect(0.75, 0.345, 0.9, 0.365, 0.005));
      b.box(1.78, 0.17, 0.14, 'metal', 0, 0.0, -(b.shape.front + 0.03), { r: 0.04, shadow: true });
      b.box(0.8, 0.07, 0.02, 'trim', 0, -0.02, -(b.shape.front + 0.1), { r: 0.01 });
      for (const sx of [1, -1]) {
        b.box(0.11, 0.06, 0.02, 'lampBack', sx * 0.68, 0.0, -(b.shape.front + 0.1), { r: 0.01 });
        b.box(0.08, 0.035, 0.01, 'head', sx * 0.68, 0.0, -(b.shape.front + 0.112), { r: 0.004 });
        b.box(0.05, 0.05, 0.1, 'accent', sx * 0.52, -0.1, -(b.shape.front + 0.06), { r: 0.012 });
      }
      b.plate('front', 0.03, 0.42, 0.09, 0.09);
      // Flanks
      b.skirt(-0.38, -0.17, 'dark', 0.02);
      b.handle(0.24, 0.5, 'chrome');
      b.handle(-0.5, 0.5, 'chrome');
      b.mirror({ f: 1.08, scale: 1.45, mat: 'trim', out: 0.2 });
      for (const sx of [1, -1]) {
        b.box(0.14, 0.04, 2.0, 'metal', sx * (b.shape.spec.hw + 0.06), -0.33, -0.28, { list: null, shadow: true });
        for (const z of [-1.0, -0.3, 0.4]) b.box(0.12, 0.022, 0.05, 'dark', sx * b.shape.spec.hw, -0.33, z, { list: null });
        b.box(0.06, 0.045, 1.86, 'dark', sx * 0.93, b.shape.topY(-1.7, 0.92) + 0.012, 1.72, { list: null, shadow: true }); // bed rails
      }
      b.patch('side', [[1.24, 0.26], [1.4, 0.26], [1.44, 0.36], [1.24, 0.36]], 'trim', 0.006);
      for (let k = 0; k < 4; k++) b.box(1.44, 0.014, 0.05, 'trim', 0, b.shape.topY(-1.05 - k * 0.45, 0) + 0.012, 1.05 + k * 0.45, { r: 0.006 }); // cover ribs
      // Sports bar behind the cab with lamps
      for (const sx of [1, -1]) b.box(0.07, 0.42, 0.09, 'trim', sx * 0.82, 0.88, 1.0, { list: 'roofAcc', r: 0.03, rot: [-0.3, 0, 0], shadow: true });
      b.box(1.7, 0.07, 0.09, 'trim', 0, 1.08, 0.935, { list: 'roofAcc', r: 0.03, shadow: true });
      for (const x of [-0.5, -0.2, 0.2, 0.5]) b.box(0.15, 0.08, 0.05, 'lampBack', x, 1.155, 0.92, { list: 'roofAcc', r: 0.02 });
      b.box(0.3, 0.02, 0.02, 'brake', 0, 1.08, 0.985, { r: 0.005, list: 'roofAcc' });
      // Tail: tall lamps, stamped tailgate, step bumper
      b.taillamp({
        outline: rrect(0.83, 0.2, 0.96, 0.6, 0.02), inner: rrect(0.842, 0.34, 0.948, 0.59, 0.014),
        reverse: rrect(0.845, 0.212, 0.945, 0.265, 0.008), indicator: rrect(0.845, 0.275, 0.945, 0.33, 0.008),
      });
      b.patch('rear', rrect(-0.76, 0.03, 0.76, 0.045, 0.004), 'trim', 0.005, { mirror: false });
      for (const sx of [1, -1]) b.patch('rear', rrect(sx * 0.775 - 0.006, 0.03, sx * 0.775 + 0.006, 0.62, 0.003), 'trim', 0.004, { mirror: false });
      b.patch('rear', rrect(-0.6, 0.18, 0.6, 0.4, 0.04), 'dark', 0.004, { mirror: false });
      b.patch('rear', rrect(-0.13, 0.5, 0.13, 0.56, 0.02), 'trim', 0.008, { mirror: false });
      b.badge('rear', 0, 0.29, 2);
      b.box(1.7, 0.15, 0.16, 'metal', 0, -0.1, -(b.shape.rear - 0.06), { r: 0.03, shadow: true });
      b.box(0.5, 0.02, 0.12, 'dark', 0, -0.018, -(b.shape.rear - 0.07), { r: 0.006 });
      b.plate('rear', -0.1, 0.4, 0.09, 0.13);
      b.exhaust(0.7, -0.27, 0.045);
    },
  },
};
