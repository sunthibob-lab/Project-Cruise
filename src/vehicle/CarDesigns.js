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
      b.wing({ f: -1.88, y: 0.45, span: 1.66, chord: 0.28, stalks: [0.46, -0.46], mat: 'accent' });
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
        b.box(0.045, 0.045, 2.5, 'metal', sx * 0.6, b.roofY(-0.6, 0.6) + 0.06, 0.6, { list: 'roofAcc', shadow: true });
        for (const f of [0.6, -1.8]) b.box(0.04, 0.05, 0.06, 'trim', sx * 0.6, b.roofY(f, 0.6) + 0.025, -f, { list: 'roofAcc' });
      }
      for (const f of [0.1, -1.1]) b.box(1.26, 0.03, 0.05, 'trim', 0, b.roofY(f, 0) + 0.08, -f, { list: 'roofAcc' });
      b.box(1.3, 0.04, 0.16, 'trim', 0, b.roofY(-1.95, 0) - 0.01, 1.98, { list: 'wing', rot: [-0.1, 0, 0] }); // roof spoiler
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
      b.box(0.3, 0.018, 0.02, 'brake', 0, b.roofY(-1.95, 0) - 0.005, 2.07, { r: 0.005, list: 'wing' });
    },
  },
  // ------------------------------------------------------------------ City Hatch: friendly modern hatchback, tall roof, short overhangs
  hatch: {
    body: {
      front: 1.96, rear: -1.86, hw: 0.87, noseP: 4.5, tailP: 9, sOpen: 0.72,
      shoulder: 0.78, crownExp: 2.4, lowerExp: 4.5, tumble: 0.1, tuck: 0.07,
      flare: { amount: 0.03, len: 0.48 },
      top: [[1.96, 0.0], [1.89, 0.12], [1.62, 0.25], [1.12, 0.33], [0.98, 0.34], [0.2, 0.37], [-1.0, 0.39], [-1.55, 0.4], [-1.78, 0.38], [-1.86, 0.28]],
      bottom: [[1.96, -0.2], [1.84, -0.34], [1.5, -0.37], [0, -0.38], [-1.55, -0.37], [-1.8, -0.32], [-1.86, -0.18]],
    },
    cabin: {
      a: 0.98, rf: 0.12, rr: -1.48, c: -1.76, roof: [[0.12, 0.93], [-0.7, 0.95], [-1.48, 0.92]], roofHW: 0.62, crownDrop: 0.04, crownExp: 2.6,
      aCurve: 1.2, cCurve: 1.0, bPillars: [-0.42], bWidth: 0.08, sideGlassEnd: -1.38, pillars: 'paint', quarter: 'paint',
    },
    interior: {
      seatX: 0.36, seatF: -0.06, cushionY: -0.08, floorY: -0.25, eyeF: -0.18, eyeY: 0.65, dashF: 0.6, wheelF: 0.3, wheelY: 0.33,
      rear: 'seats', rearF: -0.95, rearY: -0.06, shelf: -1.42, seatStyle: 'comfort', wheelStyle: 'round',
      seat: 0x33363d, insert: 0x2fa3b8, stitch: 0x7fd6e3, gaugeAccent: '#3fd0e8',
    },
    wheel: { style: 'five', rim: 0x2b2d31, caliper: 0x8a8f96, profile: 0.4 },
    grillePattern: 'honeycomb',
    build(b) {
      // Front: slim swept lamps joined by a gloss-black band, wide lower intake
      b.bumper('front', 0.0);
      b.headlamp({
        outline: [[0.42, 0.06], [0.7, 0.05], [0.79, 0.08], [0.8, 0.13], [0.7, 0.15], [0.44, 0.12]],
        elements: [circle(0.6, 0.095, 0.03), circle(0.7, 0.1, 0.024)],
        drl: [[0.46, 0.113], [0.7, 0.135], [0.78, 0.125], [0.785, 0.133], [0.7, 0.146], [0.46, 0.122]],
      });
      b.indicator('front', [[0.71, 0.058], [0.77, 0.07], [0.78, 0.085], [0.72, 0.074]]);
      b.patch('front', rrect(-0.42, 0.06, 0.42, 0.11, 0.02), 'dark', 0.008, { mirror: false, list: 'details' });
      b.patch('front', rrect(-0.5, -0.29, 0.5, -0.12, 0.05), 'grille', 0.011, { mirror: false, list: 'details' });
      b.patch('front', rrect(0.58, -0.25, 0.76, -0.15, 0.04), 'dark', 0.011, { list: 'details' });
      b.patch('front', circle(0.67, -0.2, 0.026), 'lampBack', 0.014, { list: 'details' });
      b.plate('front', -0.03, 0.44, 0.1);
      // Sides: contrast mirror caps, rising shoulder line, two doors
      b.skirt(-0.42, -0.33, 'dark');
      b.doorLine(0.94);
      b.doorLine(-0.48);
      b.handle(-0.34, 0.24, 'paint');
      b.mirror({ f: 0.82, mat: 'dark' });
      b.sideLine([[1.5, 0.2], [0.2, 0.24], [-1.5, 0.3]], 0.005, 'trim');
      b.topLine([[0.6, 1.05], [0.6, 1.45], [0.56, 1.8]]);
      // Rear: tall lamps wrapping the corners, black lower bumper, roof spoiler over the hatch glass
      b.bumper('rear', -0.02, 'paint');
      b.taillamp({
        outline: [[0.52, 0.18], [0.84, 0.16], [0.86, 0.34], [0.6, 0.36]],
        inner: [[0.54, 0.19], [0.82, 0.175], [0.84, 0.33], [0.61, 0.345]],
        reverse: rrect(0.6, 0.2, 0.7, 0.23, 0.008),
        indicator: rrect(0.72, 0.2, 0.82, 0.23, 0.008),
      });
      b.patch('rear', rrect(-0.36, 0.2, 0.36, 0.23, 0.01), 'trim', 0.01, { mirror: false });
      b.plate('rear', 0.06, 0.44, 0.1);
      b.patch('rear', rrect(-0.78, -0.24, 0.78, -0.08, 0.03), 'dark', 0.011, { mirror: false, list: 'details' });
      b.exhaust(0.45, -0.22, 0.032);
      b.box(1.2, 0.035, 0.2, 'paint', 0, b.roofY(-1.48, 0) + 0.0, 1.56, { r: 0.012, rot: [-0.12, 0, 0], shadow: true, list: 'wing' });
      b.box(0.22, 0.014, 0.02, 'brake', 0, b.roofY(-1.48, 0) + 0.02, 1.66, { r: 0.005, list: 'wing' });
    },
  },

  // ------------------------------------------------------------------ Sport Sedan: four doors, long roof, short boot
  sedan: {
    body: {
      front: 2.42, rear: -2.4, hw: 0.92, noseP: 5, tailP: 6, sOpen: 0.72,
      shoulder: 0.78, crownExp: 2.3, lowerExp: 4.5, tumble: 0.1, tuck: 0.07,
      flare: { amount: 0.028, len: 0.55 },
      top: [[2.42, -0.02], [2.34, 0.09], [2.1, 0.19], [1.5, 0.27], [1.12, 0.29], [0.3, 0.31], [-1.0, 0.33], [-1.6, 0.34], [-1.95, 0.35], [-2.26, 0.33], [-2.36, 0.26], [-2.4, 0.16]],
      bottom: [[2.42, -0.24], [2.28, -0.4], [1.8, -0.43], [0, -0.44], [-1.9, -0.43], [-2.28, -0.38], [-2.4, -0.22]],
    },
    cabin: {
      a: 1.12, rf: 0.34, rr: -1.02, c: -1.66, roof: [[0.34, 0.79], [-0.35, 0.81], [-1.02, 0.77]], roofHW: 0.6, crownDrop: 0.045,
      aCurve: 1.25, cCurve: 1.35, bPillars: [-0.3], bWidth: 0.08, sideGlassEnd: -1.38, pillars: 'paint',
    },
    interior: {
      seatX: 0.38, seatF: 0.14, cushionY: -0.18, floorY: -0.34, eyeF: 0.02, eyeY: 0.57, dashF: 0.74, wheelF: 0.46, wheelY: 0.25,
      rear: 'bench', rearF: -0.78, rearY: -0.15, shelf: -1.5, seatStyle: 'comfort', wheelStyle: 'round',
      seat: 0x2a2420, insert: 0x6b4a33, stitch: 0xb08a63, trim: 0x2a2b30, gaugeAccent: '#ffffff',
    },
    wheel: { style: 'multi', rim: 0x9ba1a8, caliper: 0x1f5fbf, profile: 0.32 },
    grillePattern: 'mesh',
    build(b) {
      // Front: wide upright grille with a chrome surround, slim lamps, deep air dam
      b.bumper('front', 0.02);
      b.patch('front', rrect(-0.36, -0.02, 0.36, 0.17, 0.03), 'chrome', 0.006, { mirror: false, list: 'details' });
      b.patch('front', rrect(-0.34, 0.0, 0.34, 0.155, 0.025), 'grille', 0.009, { mirror: false, list: 'details' });
      b.headlamp({
        outline: [[0.42, 0.07], [0.78, 0.06], [0.86, 0.1], [0.82, 0.15], [0.44, 0.14]],
        elements: [rrect(0.5, 0.085, 0.6, 0.12, 0.012), rrect(0.63, 0.082, 0.73, 0.117, 0.012)],
        drl: [[0.44, 0.13], [0.82, 0.14], [0.84, 0.125], [0.85, 0.133], [0.82, 0.148], [0.44, 0.138]],
      });
      b.indicator('front', [[0.78, 0.065], [0.85, 0.095], [0.855, 0.105], [0.79, 0.078]]);
      b.patch('front', rrect(-0.62, -0.34, 0.62, -0.16, 0.04), 'grille', 0.011, { mirror: false, list: 'details' });
      b.patch('front', [[0.66, -0.32], [0.86, -0.3], [0.84, -0.16], [0.68, -0.18]], 'grille', 0.011, { list: 'details' });
      b.splitter(-0.42, { depth: 0.16, protrude: 0.025, mat: 'dark' });
      b.plate('front', -0.07, 0.44, 0.1);
      // Sides: four doors, chrome window line, side sill
      b.skirt(-0.48, -0.38, 'trim');
      b.doorLine(1.06);
      b.doorLine(-0.3);
      b.doorLine(-1.42);
      b.handle(-0.18, 0.2, 'chrome');
      b.handle(-1.3, 0.22, 'chrome');
      b.mirror({ f: 0.95 });
      b.sideLine([[1.1, 0.3], [0, 0.315], [-1.62, 0.335]], 0.006, 'chrome');
      b.sideLine([[2.0, 0.08], [0.6, 0.1], [-2.0, 0.14]], 0.005, 'trim');
      b.topLine([[0.62, 1.2], [0.62, 1.65], [0.58, 2.15]]);
      // Rear: wide lamps joined by a light strip, diffuser, quad exhaust, lip spoiler
      b.bumper('rear', 0.04);
      b.taillamp({
        outline: [[0.42, 0.13], [0.84, 0.12], [0.88, 0.17], [0.84, 0.22], [0.44, 0.205]],
        inner: [[0.44, 0.14], [0.82, 0.13], [0.86, 0.17], [0.82, 0.21], [0.46, 0.198]],
        reverse: rrect(0.46, 0.145, 0.56, 0.17, 0.008),
        indicator: rrect(0.7, 0.14, 0.8, 0.165, 0.008),
      });
      b.patch('rear', rrect(-0.42, 0.175, 0.42, 0.19, 0.006), 'tail', 0.012, { mirror: false });
      b.plate('rear', 0.0);
      b.patch('rear', rrect(-0.74, -0.27, 0.74, -0.13, 0.03), 'dark', 0.011, { mirror: false, list: 'details' });
      for (const x of [0.5, 0.64]) b.exhaust(x, -0.21, 0.036);
      b.box(1.2, 0.016, 0.07, 'paint', 0, b.shape.topY(-2.3, 0) + 0.008, 2.3, { rot: [0.28, 0, 0] });
    },
  },

  // ------------------------------------------------------------------ Hypercar: very low, long tail, central fin, active wing
  hyper: {
    accent: 0x0d0e10,
    body: {
      front: 2.38, rear: -2.52, hw: 0.98, noseP: 3.2, tailP: 5.5, sOpen: 0.68,
      shoulder: 0.82, crownExp: 2.1, lowerExp: 4, tumble: 0.16, tuck: 0.13,
      flare: { front: 0.06, rear: 0.1, len: 0.55 },
      top: [[2.38, -0.27], [2.3, -0.16], [2.05, 0.02], [1.7, 0.13], [1.45, 0.17], [1.1, 0.16], [0.3, 0.15], [-0.8, 0.19], [-1.36, 0.23], [-2.0, 0.23], [-2.38, 0.16], [-2.52, 0.04]],
      bottom: [[2.38, -0.4], [2.22, -0.52], [0, -0.53], [-2.3, -0.52], [-2.52, -0.3]],
    },
    archGap: 0.04,
    cabin: {
      a: 1.12, rf: 0.28, rr: -0.42, c: -1.82, roof: [[0.28, 0.41], [-0.07, 0.42], [-0.42, 0.4]], roofHW: 0.48, crownDrop: 0.05, crownExp: 2.1,
      aCurve: 1.35, cCurve: 0.9, bPillars: [], sideGlassEnd: -0.5, pillars: 'trim', quarter: 'trim', glassRoof: true, rearGlass: false,
    },
    interior: {
      seatX: 0.36, seatF: -0.08, cushionY: -0.42, floorY: -0.47, eyeF: -0.2, eyeY: 0.26, dashF: 0.66, wheelF: 0.3, wheelY: 0.04,
      rear: null, bulkhead: -0.48, seatStyle: 'sport', wheelStyle: 'flat',
      seat: 0x101114, insert: 0x00a3c4, stitch: 0x37d6f0, gaugeAccent: '#37d6f0',
    },
    wheel: { style: 'turbine', rim: 0xb9bec6, caliper: 0x00a3c4, profile: 0.26 },
    grillePattern: 'honeycomb',
    build(b) {
      // Front: thin lamp blades, huge side intakes, carbon splitter with fences
      b.bumper('front', -0.14, 'paint');
      b.headlamp({
        outline: [[0.44, 0.0], [0.82, -0.04], [0.9, 0.0], [0.84, 0.03], [0.48, 0.03]],
        elements: [rrect(0.56, -0.008, 0.62, 0.012, 0.006), rrect(0.66, -0.016, 0.72, 0.004, 0.006)],
        drl: [[0.46, 0.02], [0.84, 0.016], [0.88, 0.0], [0.895, 0.006], [0.85, 0.028], [0.47, 0.03]],
      });
      b.indicator('front', [[0.8, -0.035], [0.88, -0.008], [0.885, 0.0], [0.81, -0.022]]);
      b.patch('front', [[0.28, -0.44], [0.9, -0.4], [0.88, -0.12], [0.36, -0.2]], 'grille', 0.011, { list: 'details' });
      b.patch('front', rrect(-0.22, -0.42, 0.22, -0.26, 0.03), 'grille', 0.011, { mirror: false, list: 'details' });
      b.splitter(-0.5, { depth: 0.28, protrude: 0.08 });
      for (const sx of [1, -1]) b.box(0.012, 0.12, 0.26, 'carbon', sx * 0.62, -0.44, -(b.endF(0.62, -0.42, 1)) - 0.02); // splitter fences
      // Hood ducts, roof scoop, central fin
      b.patch('top', rrect(-0.32, 1.55, 0.32, 1.95, 0.05), 'carbon', 0.004, { mirror: false });
      b.patch('top', rrect(-0.26, 1.6, 0.26, 1.9, 0.04), 'grille', 0.006, { mirror: false });
      b.box(0.26, 0.06, 0.42, 'carbon', 0, b.roofY(-0.22, 0) + 0.02, 0.22, { r: 0.025, list: 'roofAcc', shadow: true }); // roof scoop
      b.box(0.2, 0.04, 0.012, 'grille', 0, b.roofY(-0.02, 0) + 0.03, 0.01, { r: 0.006, list: 'roofAcc' });
      b.box(0.014, 0.14, 1.3, 'carbon', 0, b.shape.topY(-1.4, 0) + 0.07, 1.4, { list: null, shadow: true });
      // Sides: deep intake ahead of the rear wheel, carbon sills, dihedral door cut
      b.patch('side', [[-1.02, -0.26], [-0.4, -0.18], [-0.46, 0.08], [-0.96, 0.12]], 'grille', 0.004);
      b.sideLine([[-0.36, -0.2], [-0.42, 0.1], [-0.6, 0.2]], 0.012, 'carbon');
      b.skirt(-0.53, -0.42, 'carbon', 0.016);
      b.doorLine(1.02, -0.34);
      b.doorLine(-0.32, -0.34);
      b.mirror({ f: 0.98, mat: 'carbon', out: 0.19, scale: 0.85 });
      // Engine cover louvres
      for (let k = 0; k < 7; k++) b.patch('top', rrect(-0.36, -0.7 - k * 0.15, 0.36, -0.66 - k * 0.15, 0.008), 'carbon', 0.004, { mirror: false });
      // Rear: full-width light blade, open mesh, big diffuser, twin high exhausts, swan-neck wing
      b.bumper('rear', -0.12);
      b.taillamp({
        outline: [[0.0, 0.08], [0.86, 0.07], [0.94, 0.1], [0.9, 0.11], [0.0, 0.1]],
        inner: [[0.01, 0.083], [0.86, 0.075], [0.92, 0.1], [0.88, 0.105], [0.01, 0.097]],
        reverse: rrect(0.4, 0.082, 0.5, 0.095, 0.004),
        indicator: rrect(0.66, 0.078, 0.76, 0.092, 0.004),
      });
      b.patch('rear', rrect(-0.88, -0.14, 0.88, 0.04, 0.02), 'grille', 0.009, { mirror: false });
      b.patch('rear', rrect(-0.94, -0.44, 0.94, -0.18, 0.02), 'carbon', 0.011, { mirror: false, list: 'details' });
      b.exhaust(0.16, 0.0, 0.05, { oval: 1.4 });
      b.plate('rear', -0.24, 0.4, 0.09);
      b.wing({ f: -2.12, y: 0.36, span: 1.76, chord: 0.3, thick: 0.035, aoa: 0.1, stalks: [0.3, -0.3], mat: 'carbon' });
      b.patch('rear', rrect(-0.1, 0.12, 0.1, 0.13, 0.004), 'brake', 0.012, { mirror: false });
    },
  },

  // ------------------------------------------------------------------ Pickup Truck: tall square nose, crew cab, covered load bed
  pickup: {
    body: {
      front: 2.66, rear: -2.76, hw: 1.0, noseP: 14, tailP: 18, sOpen: 0.72,
      shoulder: 0.75, crownExp: 4.5, lowerExp: 6, tumble: 0.04, tuck: 0.05,
      flare: { amount: 0.05, len: 0.62, height: 0.45 },
      top: [[2.66, 0.38], [2.6, 0.5], [2.36, 0.57], [1.6, 0.62], [1.3, 0.63], [0.2, 0.64], [-0.7, 0.65], [-2.6, 0.66], [-2.72, 0.62], [-2.76, 0.52]],
      bottom: [[2.66, -0.06], [2.56, -0.28], [2.1, -0.33], [0, -0.35], [-2.2, -0.33], [-2.66, -0.26], [-2.76, -0.04]],
    },
    archGap: 0.08,
    cabin: {
      a: 1.32, rf: 0.86, rr: -0.62, c: -0.7, roof: [[0.86, 1.2], [0.1, 1.22], [-0.62, 1.21]], roofHW: 0.78, crownDrop: 0.03, crownExp: 4.5,
      aCurve: 1.1, cCurve: 1.0, bPillars: [0.04], bWidth: 0.1, sideGlassEnd: -0.52, pillars: 'trim', quarter: 'trim',
    },
    interior: {
      seatX: 0.4, seatF: 0.48, cushionY: 0.24, floorY: -0.02, eyeF: 0.32, eyeY: 0.98, dashF: 1.08, wheelF: 0.74, wheelY: 0.72,
      rear: 'bench', rearF: -0.34, rearY: 0.27, seatStyle: 'comfort', wheelStyle: 'round', wheelR: 0.2,
      seat: 0x3b3a36, insert: 0x55524a, stitch: 0x8a857a, gaugeAccent: '#ffb02a',
    },
    wheel: { style: 'steel', rim: 0x2a2c30, caliper: 0x2a2a2a, profile: 0.46, tread: 'offroad' },
    grillePattern: 'bars',
    build(b) {
      // Front: tall grille block, square lamps, steel bumper with tow hooks
      b.bumper('front', 0.12, 'dark', { off: 0.012 });
      b.patch('front', rrect(-0.56, 0.16, 0.56, 0.5, 0.04), 'chrome', 0.006, { mirror: false, list: 'details' });
      b.patch('front', rrect(-0.53, 0.18, 0.53, 0.48, 0.03), 'grille', 0.009, { mirror: false, list: 'details' });
      for (let k = 0; k < 2; k++) b.patch('front', rrect(-0.52, 0.27 + k * 0.1, 0.52, 0.29 + k * 0.1, 0.005), 'chrome', 0.012, { mirror: false, list: 'details' });
      b.headlamp({
        outline: rrect(0.6, 0.26, 0.94, 0.48, 0.03),
        elements: [rrect(0.65, 0.33, 0.77, 0.43, 0.02), rrect(0.8, 0.33, 0.91, 0.43, 0.02)],
        drl: [[0.62, 0.3], [0.92, 0.3], [0.92, 0.315], [0.62, 0.315]],
      });
      b.indicator('front', rrect(0.64, 0.27, 0.9, 0.292, 0.006));
      b.patch('front', rrect(-0.6, -0.26, 0.6, -0.08, 0.03), 'dark', 0.016, { mirror: false, list: 'details' });
      for (const sx of [1, -1]) {
        b.patch('front', circle(sx * 0.76, -0.04, 0.05), 'lampBack', 0.018, { mirror: false, list: 'details' });
        b.patch('front', circle(sx * 0.76, -0.04, 0.032), 'head', 0.021, { mirror: false });
        b.box(0.06, 0.06, 0.12, 'accent', sx * 0.42, -0.18, -(b.endF(0.42, -0.18, 1)) - 0.04, { r: 0.012 }); // tow hooks
      }
      b.plate('front', 0.02, 0.44, 0.1);
      // Sides: crew-cab doors, black arch cladding and sills, steps, big mirrors
      b.skirt(-0.34, -0.12, 'dark', 0.016);
      b.doorLine(1.24, -0.1);
      b.doorLine(0.04, -0.1);
      b.doorLine(-0.68, -0.1);
      b.handle(0.2, 0.5, 'chrome');
      b.handle(-0.55, 0.5, 'chrome');
      b.mirror({ f: 1.18, scale: 1.5, mat: 'trim', out: 0.2 });
      for (const sx of [1, -1]) b.box(0.13, 0.04, 2.0, 'metal', sx * (b.shape.spec.hw + 0.07), -0.3, -0.25, { list: null }); // side steps
      b.topLine([[0.7, 1.34], [0.72, 1.9], [0.7, 2.5]]);
      // Load bed: soft tonneau cover, bed rails, cab-back light bar
      b.patch('top', rrect(-0.8, -2.6, 0.8, -0.84, 0.03), 'dark', 0.008, { mirror: false, list: 'details' });
      for (const sx of [1, -1]) b.box(0.07, 0.04, 1.86, 'trim', sx * 0.92, 0.68, 1.72, { list: null, shadow: true });
      b.box(1.5, 0.05, 0.06, 'trim', 0, b.roofY(-0.6, 0) + 0.02, 0.62, { list: 'roofAcc' });
      b.box(0.3, 0.02, 0.02, 'brake', 0, b.roofY(-0.6, 0) + 0.025, 0.66, { r: 0.005, list: 'roofAcc' });
      // Rear: tall lamps, tailgate handle, steel step bumper
      b.bumper('rear', 0.0, 'dark', { off: 0.012 });
      b.taillamp({
        outline: rrect(0.82, 0.2, 0.97, 0.6, 0.02),
        reverse: rrect(0.84, 0.3, 0.95, 0.36, 0.01),
        indicator: rrect(0.84, 0.22, 0.95, 0.28, 0.01),
      });
      b.patch('rear', rrect(-0.14, 0.5, 0.14, 0.56, 0.015), 'trim', 0.012, { mirror: false });
      b.patch('rear', rrect(-0.74, 0.04, 0.74, 0.06, 0.005), 'trim', 0.01, { mirror: false });
      b.plate('rear', -0.1, 0.44, 0.1);
      b.exhaust(0.7, -0.3, 0.05);
    },
  },
};
