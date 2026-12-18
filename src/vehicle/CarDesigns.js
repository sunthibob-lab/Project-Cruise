import { circle, rrect } from './CarBody.js';

/**
 * Body designs for the garage cars (original designs, no real-world branding).
 *
 * Coordinates: f = forward (front positive, = -z), y = up, x = right; body space of the
 * physics chassis. Each design gives:
 *  - body: the lofted shell (side-view top / bottom lines, plan width, section shape),
 *  - cabin: the greenhouse (windshield base a, roof front rf, roof rear rr, rear glass base c,
 *    roof height and width, pillars),
 *  - interior: seat, dash, steering wheel and camera eye positions,
 *  - wheel: rim style, colours, tyre profile,
 *  - build(b): lights, grille, bumpers, trim and aero using the builder in CarVisual.js.
 * Light outlines are given for the right side (x > 0) and mirrored.
 */
export const DESIGNS = {
  // ------------------------------------------------------------------ Starter: modern everyday sports coupe
  coupe: {
    body: {
      front: 2.2, rear: -2.18, hw: 0.89, noseP: 4.2, tailP: 5, sOpen: 0.72,
      shoulder: 0.78, crownExp: 2.2, lowerExp: 4, tumble: 0.1, tuck: 0.08,
      flare: { amount: 0.025, len: 0.5 },
      top: [[2.2, -0.02], [2.12, 0.08], [1.9, 0.17], [1.32, 0.24], [0.95, 0.26], [0.2, 0.28], [-0.8, 0.29], [-1.3, 0.3], [-1.6, 0.31], [-1.95, 0.29], [-2.12, 0.23], [-2.18, 0.15]],
      bottom: [[2.2, -0.25], [2.05, -0.4], [1.6, -0.44], [0, -0.45], [-1.7, -0.44], [-2.05, -0.38], [-2.18, -0.22]],
    },
    cabin: {
      a: 0.95, rf: 0.2, rr: -0.72, c: -1.62, roof: [[0.2, 0.69], [-0.25, 0.7], [-0.72, 0.67]], roofHW: 0.56, crownDrop: 0.05,
      aCurve: 1.25, cCurve: 1.5, bPillars: [-0.3], bWidth: 0.07, sideGlassEnd: -1.12, pillars: 'paint',
    },
    interior: {
      seatX: 0.37, seatF: 0.0, cushionY: -0.2, floorY: -0.36, eyeF: -0.12, eyeY: 0.5, dashF: 0.6, wheelF: 0.32, wheelY: 0.21,
      rear: 'seats', rearF: -0.78, rearY: -0.17, shelf: -1.12, seatStyle: 'sport', wheelStyle: 'round',
      seat: 0x26272c, insert: 0x3d4048, gaugeAccent: '#ff5a2a',
    },
    wheel: { style: 'spoke', rim: 0xb8bcc4, caliper: 0xd4a017, profile: 0.33 },
    grillePattern: 'honeycomb',
    build(b) {
      // Front
      b.bumper('front', 0.03);
      b.headlamp({
        outline: [[0.4, 0.075], [0.7, 0.05], [0.8, 0.07], [0.835, 0.115], [0.74, 0.14], [0.46, 0.128]],
        elements: [circle(0.53, 0.095, 0.028), circle(0.63, 0.09, 0.028)],
        drl: [[0.44, 0.114], [0.76, 0.12], [0.805, 0.104], [0.82, 0.114], [0.77, 0.13], [0.45, 0.124]],
      });
      b.indicator('front', [[0.7, 0.056], [0.785, 0.068], [0.795, 0.08], [0.71, 0.07]]);
      b.patch('front', [[-0.3, 0.035], [0.3, 0.035], [0.34, 0.075], [-0.34, 0.075]], 'grille', 0.01, { mirror: false, list: 'details' });
      b.patch('front', rrect(-0.46, -0.3, 0.46, -0.13, 0.05), 'grille', 0.011, { mirror: false, list: 'details' });
      b.patch('front', rrect(0.56, -0.28, 0.78, -0.16, 0.04), 'grille', 0.011, { list: 'details' });
      b.patch('front', circle(0.68, -0.22, 0.03), 'lampBack', 0.014, { list: 'details' });
      b.patch('front', rrect(-0.75, -0.25, 0.75, -0.235, 0.005), 'trim', 0.012, { mirror: false, list: 'details' });
      b.plate('front', -0.06, 0.44, 0.1);
      // Sides
      b.skirt(-0.5, -0.38, 'trim');
      b.doorLine(0.9);
      b.doorLine(-0.3);
      b.handle(-0.16, 0.12);
      b.mirror({ f: 0.8 });
      b.topLine([[0.62, 1.0], [0.62, 1.4], [0.6, 1.85]]);
      b.topLine([[-0.62, 1.0], [0, 1.0], [0.62, 1.0]], 0.005, 'trim', false);
      b.topLine([[-0.6, -1.66], [0, -1.66], [0.6, -1.66]], 0.005, 'trim', false);
      b.topLine([[0.6, -1.66], [0.6, -2.0]]);
      // Rear
      b.bumper('rear', 0.06);
      b.taillamp({
        outline: [[0.38, 0.13], [0.8, 0.12], [0.845, 0.165], [0.8, 0.205], [0.42, 0.2]],
        reverse: rrect(0.43, 0.14, 0.53, 0.165, 0.008),
        indicator: rrect(0.68, 0.14, 0.78, 0.165, 0.008),
      });
      b.patch('rear', rrect(-0.32, 0.17, 0.32, 0.19, 0.008), 'trim', 0.01, { mirror: false });
      b.plate('rear', 0.0);
      b.patch('rear', rrect(-0.62, -0.25, 0.62, -0.14, 0.03), 'dark', 0.011, { mirror: false, list: 'details' });
      b.exhaust(0.5, -0.19, 0.038);
      b.box(1.1, 0.016, 0.08, 'trim', 0, b.shape.topY(-2.05, 0) + 0.008, 2.05, { rot: [0.25, 0, 0] });
    },
  },

  // ------------------------------------------------------------------ Street Racer: aggressive street-performance car
  street: {
    accent: 0x16181d,
    body: {
      front: 2.12, rear: -2.1, hw: 0.9, noseP: 4, tailP: 6, sOpen: 0.72,
      shoulder: 0.78, crownExp: 2.2, lowerExp: 4, tumble: 0.12, tuck: 0.1,
      flare: { front: 0.045, rear: 0.065, len: 0.5 },
      top: [[2.12, -0.06], [2.05, 0.06], [1.85, 0.18], [1.28, 0.27], [0.9, 0.27], [0.2, 0.28], [-1.0, 0.29], [-1.28, 0.3], [-1.8, 0.3], [-2.02, 0.26], [-2.1, 0.17]],
      bottom: [[2.12, -0.25], [1.98, -0.44], [0, -0.45], [-1.9, -0.43], [-2.1, -0.26]],
    },
    cabin: {
      a: 0.9, rf: 0.12, rr: -0.62, c: -1.62, roof: [[0.12, 0.6], [-0.25, 0.61], [-0.62, 0.59]], roofHW: 0.54, crownDrop: 0.045,
      aCurve: 1.25, cCurve: 1.2, bPillars: [-0.28], bWidth: 0.07, sideGlassEnd: -1.0, pillars: 'trim', quarter: 'paint',
    },
    interior: {
      seatX: 0.37, seatF: 0.0, cushionY: -0.28, floorY: -0.38, eyeF: -0.12, eyeY: 0.42, dashF: 0.56, wheelF: 0.28, wheelY: 0.17,
      rear: null, bulkhead: -0.42, seatStyle: 'sport', wheelStyle: 'flat',
      seat: 0x1c1d21, insert: 0xa8231c, stitch: 0xe03a2a, gaugeAccent: '#ff2a2a',
    },
    wheel: { style: 'multi', rim: 0xc79a4a, caliper: 0xe02020, profile: 0.28 },
    grillePattern: 'mesh',
    build(b) {
      b.bumper('front', 0.0);
      b.headlamp({
        outline: [[0.36, 0.06], [0.66, 0.03], [0.82, 0.07], [0.85, 0.11], [0.62, 0.115], [0.4, 0.1]],
        elements: [rrect(0.46, 0.068, 0.52, 0.09, 0.008), rrect(0.55, 0.062, 0.61, 0.084, 0.008), rrect(0.64, 0.058, 0.7, 0.08, 0.008)],
        drl: [[0.38, 0.094], [0.62, 0.104], [0.82, 0.1], [0.83, 0.108], [0.62, 0.112], [0.4, 0.1]],
      });
      b.indicator('front', [[0.72, 0.064], [0.8, 0.074], [0.81, 0.084], [0.73, 0.078]]);
      // big trapezoid intake and side ducts
      b.patch('front', [[-0.5, -0.33], [0.5, -0.33], [0.42, -0.06], [-0.42, -0.06]], 'grille', 0.011, { mirror: false, list: 'details' });
      b.patch('front', [[0.58, -0.33], [0.8, -0.3], [0.78, -0.12], [0.6, -0.16]], 'grille', 0.011, { list: 'details' });
      b.patch('front', rrect(-0.86, -0.36, 0.86, -0.335, 0.008), 'carbon', 0.016, { mirror: false, list: 'details' });
      b.splitter(-0.44, { depth: 0.22, protrude: 0.05 });
      for (const sx of [1, -1]) b.box(0.2, 0.012, 0.12, 'carbon', sx * 0.78, -0.2, -(b.endF(0.78, -0.2, 1) - 0.02), { rot: [0, 0, sx * 0.25] }); // canards
      // hood vents and fender vents
      for (const sx of [1, -1]) {
        b.patch('top', rrect(sx * 0.18 - 0.12, 1.25, sx * 0.18 + 0.12, 1.55, 0.03), 'grille', 0.004, { mirror: false });
        b.patch('side', rrect(0.72, 0.02, 0.88, 0.12, 0.02), 'grille', 0.004, { sides: [sx] });
      }
      b.skirt(-0.5, -0.36, 'carbon', 0.016);
      b.doorLine(0.86);
      b.doorLine(-0.3);
      b.handle(-0.15, 0.15, 'trim');
      b.mirror({ f: 0.76, mat: 'trim' });
      b.topLine([[0.62, 0.95], [0.62, 1.3], [0.58, 1.84]]);
      b.topLine([[-0.62, 0.95], [0, 0.95], [0.62, 0.95]], 0.005, 'trim', false);
      // Rear
      b.bumper('rear', 0.04);
      b.taillamp({
        outline: [[0.32, 0.15], [0.82, 0.13], [0.86, 0.18], [0.36, 0.2]],
        inner: [[0.34, 0.155], [0.8, 0.138], [0.84, 0.176], [0.38, 0.193]],
        reverse: rrect(0.4, 0.158, 0.5, 0.178, 0.006),
        indicator: rrect(0.66, 0.146, 0.76, 0.168, 0.006),
      });
      b.patch('rear', rrect(-0.3, 0.165, 0.3, 0.185, 0.006), 'tail', 0.012, { mirror: false });
      b.plate('rear', -0.02);
      b.patch('rear', rrect(-0.7, -0.27, 0.7, -0.12, 0.02), 'carbon', 0.012, { mirror: false, list: 'details' });
      for (let k = -2; k <= 2; k++) b.box(0.012, 0.11, 0.16, 'carbon', k * 0.22, -0.24, -(b.endF(k * 0.22, -0.22, -1)) - 0.02);
      b.exhaust(0.1, -0.2, 0.05);
      b.wing({ f: -1.88, y: 0.5, span: 1.72, chord: 0.3, stalks: [0.48, -0.48], mat: 'accent' });
      b.box(0.22, 0.014, 0.02, 'brake', 0, 0.515, 1.74, { r: 0.005, list: null });
    },
  },

  // ------------------------------------------------------------------ Muscle Car: wide body, long hood, big rear tyres
  muscle: {
    accent: 0xf4f4f4,
    body: {
      front: 2.5, rear: -2.48, hw: 0.94, noseP: 8, tailP: 9, sOpen: 0.72,
      shoulder: 0.78, crownExp: 2.6, lowerExp: 5, tumble: 0.08, tuck: 0.06,
      flare: { front: 0.02, rear: 0.07, len: 0.6, height: 0.5 },
      top: [[2.5, 0.14], [2.44, 0.24], [2.2, 0.29], [1.48, 0.31], [0.55, 0.32], [0, 0.33], [-1.0, 0.34], [-1.42, 0.35], [-2.0, 0.35], [-2.36, 0.33], [-2.48, 0.25]],
      bottom: [[2.5, -0.18], [2.38, -0.38], [0, -0.42], [-2.3, -0.4], [-2.48, -0.2]],
    },
    cabin: {
      a: 0.58, rf: -0.12, rr: -0.95, c: -1.98, roof: [[-0.12, 0.73], [-0.5, 0.74], [-0.95, 0.72]], roofHW: 0.6, crownDrop: 0.04, crownExp: 2.6,
      aCurve: 1.15, cCurve: 1.6, bPillars: [], sideGlassEnd: -1.4, pillars: 'paint',
    },
    interior: {
      seatX: 0.38, seatF: -0.42, cushionY: -0.18, floorY: -0.32, eyeF: -0.55, eyeY: 0.53, dashF: 0.22, wheelF: -0.1, wheelY: 0.27,
      rear: 'bench', rearF: -1.25, rearY: -0.15, shelf: -1.55, seatStyle: 'sport', wheelStyle: 'round',
      seat: 0x5e4029, insert: 0x7a5636, stitch: 0xc9a77a, trim: 0x1a1513, gaugeAccent: '#ffb02a',
    },
    wheel: { style: 'five', rim: 0xd9dde3, caliper: 0x333333, rearWidthScale: 1.18, profile: 0.4 },
    grillePattern: 'bars',
    build(b) {
      // Front: full-width grille with twin round lamps, thin chrome bumper bar
      b.bumper('front', -0.06);
      b.patch('front', rrect(-0.9, -0.05, 0.9, 0.22, 0.03), 'chrome', 0.006, { mirror: false, list: 'details' });
      b.patch('front', rrect(-0.88, -0.035, 0.88, 0.205, 0.025), 'grille', 0.009, { mirror: false, list: 'details' });
      for (const x of [0.58, 0.78]) {
        b.patch('front', circle(x, 0.085, 0.08, 22), 'chrome', 0.012, { holes: [circle(x, 0.085, 0.066, 22).reverse()] });
        b.headlamp({ outline: circle(x, 0.085, 0.068, 22), elements: [circle(x, 0.085, 0.04, 18)] });
      }
      b.indicator('front', rrect(0.5, -0.13, 0.72, -0.09, 0.01));
      b.bar(1, -0.1, 0.035);
      b.plate('front', -0.21, 0.46, 0.1);
      b.patch('front', rrect(-0.6, -0.36, 0.6, -0.28, 0.02), 'dark', 0.01, { mirror: false, list: 'details' });
      // Hood scoop and stripes
      const hoodY = b.shape.topY(1.4, 0);
      b.box(0.5, 0.1, 0.8, 'accent', 0, hoodY + 0.035, -1.4, { r: 0.04, list: null, rot: [-0.03, 0, 0], shadow: true });
      b.box(0.4, 0.055, 0.03, 'trim', 0, hoodY + 0.05, -1.81, { r: 0.01, list: null });
      for (const sx of [1, -1]) {
        b.patch('top', rrect(sx * 0.15 - 0.08, 0.62, sx * 0.15 + 0.08, 2.4, 0.004), 'accent', 0.003, { mirror: false, seg: 0.06 });
        b.patch('roof', rrect(sx * 0.15 - 0.08, -0.95, sx * 0.15 + 0.08, -0.12, 0.004), 'accent', 0.003, { mirror: false, seg: 0.06 });
        b.patch('top', rrect(sx * 0.15 - 0.08, -2.42, sx * 0.15 + 0.08, -2.0, 0.004), 'accent', 0.003, { mirror: false, seg: 0.06 });
      }
      // Sides
      b.skirt(-0.47, -0.36, 'trim');
      b.doorLine(0.5);
      b.doorLine(-0.82);
      b.handle(-0.7, 0.15, 'chrome');
      b.mirror({ f: 0.42, mat: 'chrome' });
      b.sideLine([[2.3, 0.15], [0.5, 0.17], [-0.8, 0.18], [-2.3, 0.2]], 0.006, 'chrome');
      b.topLine([[0.7, 0.62], [0.72, 1.6], [0.7, 2.3]]);
      // Rear: full-width tail lamps, chrome bumper, twin pipes, ducktail
      b.bumper('rear', -0.04);
      b.taillamp({
        outline: rrect(0.08, 0.1, 0.86, 0.25, 0.02),
        inner: rrect(0.1, 0.11, 0.84, 0.24, 0.015),
        reverse: rrect(0.1, 0.16, 0.2, 0.2, 0.01),
        indicator: rrect(0.74, 0.16, 0.84, 0.2, 0.01),
        housing: 'chrome',
      });
      b.bar(-1, -0.06, 0.035);
      b.plate('rear', 0.03, 0.44, 0.1);
      b.exhaust(0.62, -0.3, 0.05);
      b.box(1.55, 0.04, 0.14, 'paint', 0, b.shape.topY(-2.36, 0) + 0.02, 2.36, { r: 0.015, rot: [0.18, 0, 0], shadow: true });
    },
  },

  // ------------------------------------------------------------------ Supercar: low, mid-engine, aerodynamic
  super: {
    body: {
      front: 2.32, rear: -2.36, hw: 0.94, noseP: 3.5, tailP: 7, sOpen: 0.7,
      shoulder: 0.8, crownExp: 2.2, lowerExp: 4, tumble: 0.14, tuck: 0.12,
      flare: { front: 0.045, rear: 0.085, len: 0.55 },
      top: [[2.32, -0.22], [2.25, -0.1], [2.0, 0.08], [1.6, 0.19], [1.38, 0.23], [1.0, 0.22], [0.3, 0.21], [-0.8, 0.23], [-1.32, 0.25], [-1.9, 0.24], [-2.25, 0.18], [-2.36, 0.06]],
      bottom: [[2.32, -0.36], [2.18, -0.5], [0, -0.51], [-2.2, -0.5], [-2.36, -0.3]],
    },
    archGap: 0.04,
    cabin: {
      a: 1.05, rf: 0.24, rr: -0.5, c: -1.88, roof: [[0.24, 0.45], [-0.15, 0.46], [-0.5, 0.44]], roofHW: 0.5, crownDrop: 0.045, crownExp: 2.2,
      aCurve: 1.3, cCurve: 1.0, bPillars: [], sideGlassEnd: -0.6, pillars: 'trim', quarter: 'paint',
    },
    interior: {
      seatX: 0.36, seatF: -0.05, cushionY: -0.4, floorY: -0.45, eyeF: -0.18, eyeY: 0.3, dashF: 0.64, wheelF: 0.3, wheelY: 0.07,
      rear: null, bulkhead: -0.45, seatStyle: 'sport', wheelStyle: 'flat',
      seat: 0x1a1b1f, insert: 0x2d2f35, stitch: 0xd62a20, gaugeAccent: '#ff3b2a',
    },
    wheel: { style: 'turbine', rim: 0x1c1d21, caliper: 0xe0201b, profile: 0.27 },
    grillePattern: 'honeycomb',
    build(b) {
      b.bumper('front', -0.12, 'paint');
      b.headlamp({
        outline: [[0.42, 0.02], [0.78, -0.01], [0.88, 0.04], [0.82, 0.065], [0.46, 0.055]],
        elements: [rrect(0.52, 0.02, 0.57, 0.042, 0.006), rrect(0.6, 0.015, 0.65, 0.037, 0.006), rrect(0.68, 0.012, 0.73, 0.034, 0.006)],
        drl: [[0.44, 0.048], [0.8, 0.056], [0.86, 0.04], [0.875, 0.047], [0.82, 0.064], [0.46, 0.057]],
      });
      b.indicator('front', [[0.78, 0.0], [0.86, 0.03], [0.87, 0.038], [0.79, 0.014]]);
      // Intakes and carbon splitter
      b.patch('front', [[0.32, -0.4], [0.86, -0.38], [0.84, -0.16], [0.4, -0.22]], 'grille', 0.011, { list: 'details' });
      b.patch('front', rrect(-0.26, -0.4, 0.26, -0.24, 0.03), 'grille', 0.011, { mirror: false, list: 'details' });
      b.splitter(-0.49, { depth: 0.24, protrude: 0.06 });
      // Hood vents, side intakes, engine louvres
      for (const sx of [1, -1]) b.patch('top', rrect(sx * 0.25 - 0.14, 1.7, sx * 0.25 + 0.14, 1.95, 0.03), 'grille', 0.004, { mirror: false });
      b.patch('side', [[-1.0, -0.22], [-0.45, -0.14], [-0.5, 0.1], [-0.95, 0.12]], 'grille', 0.004);
      b.sideLine([[-0.42, -0.14], [-0.48, 0.12], [-0.6, 0.2]], 0.01, 'trim');
      b.skirt(-0.52, -0.4, 'carbon', 0.014);
      b.doorLine(0.98, -0.3);
      b.doorLine(-0.36, -0.3);
      b.mirror({ f: 0.95, mat: 'paint', out: 0.17, scale: 0.9 });
      for (let k = 0; k < 6; k++) b.patch('roof', rrect(-0.38, -0.62 - k * 0.17, 0.38, -0.58 - k * 0.17, 0.008), 'trim', 0.004, { mirror: false });
      // Rear: light bar, diffuser, central quad exhaust, active wing
      b.bumper('rear', -0.1);
      b.taillamp({
        outline: [[0.02, 0.105], [0.8, 0.1], [0.9, 0.14], [0.86, 0.15], [0.02, 0.13]],
        inner: [[0.03, 0.11], [0.8, 0.106], [0.88, 0.138], [0.84, 0.144], [0.03, 0.125]],
        reverse: rrect(0.5, 0.11, 0.58, 0.124, 0.004),
        indicator: rrect(0.66, 0.108, 0.74, 0.122, 0.004),
      });
      b.patch('rear', rrect(-0.86, -0.08, 0.86, 0.06, 0.02), 'grille', 0.009, { mirror: false });
      b.patch('rear', rrect(-0.9, -0.4, 0.9, -0.16, 0.02), 'carbon', 0.011, { mirror: false, list: 'details' });
      for (let k = -3; k <= 3; k++) if (Math.abs(k) > 1) b.box(0.012, 0.16, 0.3, 'carbon', k * 0.2, -0.38, -(b.endF(k * 0.2, -0.3, -1)) - 0.06);
      b.exhaust(0.09, -0.28, 0.042);
      b.exhaust(0.21, -0.28, 0.042);
      b.plate('rear', -0.22, 0.4, 0.09);
      b.wing({ f: -2.1, y: 0.36, span: 1.62, chord: 0.28, thick: 0.04, stalks: [0.45, -0.45], mat: 'carbon' });
      b.patch('rear', rrect(-0.12, 0.15, 0.12, 0.162, 0.004), 'brake', 0.012, { mirror: false });
    },
  },

  // ------------------------------------------------------------------ Off-Road SUV: rugged, tall, big tyres
  suv: {
    body: {
      front: 2.42, rear: -2.4, hw: 0.93, noseP: 12, tailP: 14, sOpen: 0.72,
      shoulder: 0.75, crownExp: 4, lowerExp: 6, tumble: 0.05, tuck: 0.05,
      flare: { amount: 0.035, len: 0.6 },
      top: [[2.42, 0.3], [2.36, 0.4], [2.1, 0.46], [1.42, 0.49], [1.2, 0.5], [0, 0.52], [-2.0, 0.53], [-2.32, 0.52], [-2.4, 0.46]],
      bottom: [[2.42, -0.1], [2.32, -0.32], [1.9, -0.36], [0, -0.38], [-1.95, -0.36], [-2.32, -0.3], [-2.4, -0.08]],
    },
    archGap: 0.07,
    cabin: {
      a: 1.2, rf: 0.7, rr: -1.95, c: -2.28, roof: [[0.7, 1.04], [-0.8, 1.06], [-1.95, 1.05]], roofHW: 0.74, crownDrop: 0.03, crownExp: 4,
      aCurve: 1.1, cCurve: 1.0, bPillars: [0.0, -1.15], bWidth: 0.1, sideGlassEnd: -1.85, pillars: 'trim', quarter: 'trim',
    },
    interior: {
      seatX: 0.38, seatF: 0.25, cushionY: 0.1, floorY: -0.15, eyeF: 0.1, eyeY: 0.86, dashF: 0.85, wheelF: 0.52, wheelY: 0.6,
      rear: 'bench', rearF: -0.68, rearY: 0.13, seatStyle: 'comfort', wheelStyle: 'round', wheelR: 0.19,
      seat: 0x3a3833, insert: 0x4d4a43, stitch: 0x8a857a, gaugeAccent: '#7fd0ff',
    },
    wheel: { style: 'steel', rim: 0x8a8f96, caliper: 0x2a2a2a, profile: 0.45, tread: 'offroad' },
    grillePattern: 'bars',
    build(b) {
      b.bumper('front', 0.08, 'dark', { off: 0.012 });
      b.patch('front', rrect(-0.48, 0.12, 0.48, 0.4, 0.04), 'trim', 0.006, { mirror: false, list: 'details' });
      b.patch('front', rrect(-0.45, 0.14, 0.45, 0.38, 0.03), 'grille', 0.009, { mirror: false, list: 'details' });
      for (let k = 0; k < 3; k++) b.patch('front', rrect(-0.44, 0.19 + k * 0.07, 0.44, 0.205 + k * 0.07, 0.004), 'metal', 0.012, { mirror: false, list: 'details' });
      b.headlamp({
        outline: rrect(0.52, 0.2, 0.88, 0.38, 0.03),
        elements: [circle(0.62, 0.285, 0.05), circle(0.78, 0.285, 0.05)],
        drl: rrect(0.54, 0.345, 0.86, 0.362, 0.006),
      });
      b.indicator('front', rrect(0.56, 0.215, 0.86, 0.232, 0.006));
      b.patch('front', rrect(-0.5, -0.3, 0.5, -0.12, 0.03), 'metal', 0.016, { mirror: false, list: 'details' }); // skid plate
      for (const sx of [1, -1]) {
        b.patch('front', circle(sx * 0.7, -0.06, 0.05), 'lampBack', 0.016, { mirror: false, list: 'details' });
        b.patch('front', circle(sx * 0.7, -0.06, 0.03), 'head', 0.019, { mirror: false });
        b.box(0.05, 0.05, 0.1, 'accent', sx * 0.4, -0.2, -(b.endF(0.4, -0.2, 1)) - 0.03, { r: 0.01 }); // tow hooks
      }
      b.plate('front', 0.0, 0.44, 0.1);
      // Sides: black cladding, arch flares, steps, four doors
      b.skirt(-0.42, -0.1, 'dark', 0.014);
      b.doorLine(1.12, -0.08);
      b.doorLine(0.0, -0.08);
      b.doorLine(-1.12, -0.08);
      b.handle(0.25, 0.37, 'trim');
      b.handle(-0.9, 0.37, 'trim');
      b.mirror({ f: 1.08, scale: 1.35, mat: 'trim' });
      for (const sx of [1, -1]) b.box(0.12, 0.035, 1.7, 'metal', sx * (b.shape.spec.hw + 0.06), -0.32, 0.0, { list: null }); // side steps
      b.topLine([[0.66, 1.24], [0.68, 1.8], [0.66, 2.3]]);
      // Roof rails and crossbars
      for (const sx of [1, -1]) {
        b.box(0.045, 0.045, 2.5, 'metal', sx * 0.6, b.roofY(-0.6, 0.6) + 0.06, 0.6, { list: null, shadow: true });
        for (const f of [0.6, -1.8]) b.box(0.04, 0.05, 0.06, 'trim', sx * 0.6, b.roofY(f, 0.6) + 0.025, -f, { list: null });
      }
      for (const f of [0.1, -1.1]) b.box(1.26, 0.03, 0.05, 'trim', 0, b.roofY(f, 0) + 0.08, -f, { list: null });
      b.box(1.3, 0.04, 0.16, 'trim', 0, b.roofY(-1.95, 0) - 0.01, 1.98, { list: null, rot: [-0.1, 0, 0] }); // roof spoiler
      // Rear: vertical lamps, dark bumper, spare wheel
      b.bumper('rear', 0.05, 'dark', { off: 0.012 });
      b.taillamp({
        outline: rrect(0.76, 0.12, 0.9, 0.5, 0.03),
        reverse: rrect(0.78, 0.14, 0.88, 0.19, 0.01),
        indicator: rrect(0.78, 0.21, 0.88, 0.26, 0.01),
      });
      b.plate('rear', -0.05, 0.44, 0.1);
      b.exhaust(0.6, -0.3, 0.045);
      b.spareWheel(b.shape.rear - 0.02, 0.32, 0.36, 0.22);
      b.box(0.3, 0.018, 0.02, 'brake', 0, b.roofY(-1.95, 0) - 0.005, 2.07, { r: 0.005, list: null });
    },
  },
};
