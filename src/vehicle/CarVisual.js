import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DamageVisual } from './DamageVisual.js';

/** Panel shut lines (doors, hood, boot): 9 mm, so they still read at chase-camera distance (5 mm vanished). */
const SHUT_W = 0.009;
import { DESIGNS } from './CarDesigns.js';
import { restHeight } from './Cars.js';
import { circle, rrect, BodyShape, stations, buildBodyShell, buildGreenhouse, buildSubPanel, surfacePatch, ribbon, GeoBuilder, offsetGeo } from './CarBody.js';
import {
  makeMaterials, wheelGeometry, caliperGeometry, seatGeometry, steeringWheelGeometry, rbox, gaugeTexture, screenTexture,
  WHEEL_STYLES, WHEEL_FINISHES, initCarEnvironment, mergeParts, PAINT,
} from './CarParts.js';

export { WHEEL_STYLES, WHEEL_FINISHES, initCarEnvironment };

const DIRT_COLOR = new THREE.Color(0x6b5a44);
const lerp = (a, b, t) => a + (b - a) * t;

/** Side-profile extrusion (still used by the instanced traffic models). */
export function extrudeProfile(points, width, bevel = 0.04) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(Math.PI / 2); // shape +x -> forward (-z)
  geo.computeVertexNormals();
  return geo;
}

export { circle, rrect };

// ---------------------------------------------------------------------------
//  Nitro exhaust flames
// ---------------------------------------------------------------------------
let glowTexture = null;
function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(160,210,255,0.8)');
  grd.addColorStop(0.6, 'rgba(255,120,40,0.25)');
  grd.addColorStop(1, 'rgba(255,80,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  glowTexture = new THREE.CanvasTexture(c);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

class ExhaustFlames {
  constructor(parent, exhausts, radius) {
    const fx = (color, opacity) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    this.outerMat = fx(0xff7a1a, 0.85);
    this.innerMat = fx(0x8fd0ff, 0.95);
    const outerGeo = new THREE.ConeGeometry(radius * 1.7, 0.75, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.375);
    const innerGeo = new THREE.ConeGeometry(radius * 1.0, 0.42, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.21);
    const glowMat = new THREE.SpriteMaterial({ map: getGlowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
    this.glowMat = glowMat;
    this.items = exhausts.map(([x, y, z]) => {
      const g = new THREE.Group();
      g.position.set(x, y, z + 0.02);
      const outer = new THREE.Mesh(outerGeo, this.outerMat);
      const inner = new THREE.Mesh(innerGeo, this.innerMat);
      const glow = new THREE.Sprite(glowMat);
      glow.scale.setScalar(0.5);
      g.add(outer, inner, glow);
      g.visible = false;
      parent.add(g);
      return { g, outer, inner, glow };
    });
  }

  update(level) {
    const on = level > 0.02;
    for (const it of this.items) {
      it.g.visible = on;
      if (!on) continue;
      const f = 0.75 + Math.random() * 0.5;
      it.outer.scale.set(0.8 + level * 0.3, 0.8 + level * 0.3, level * f);
      it.inner.scale.set(1, 1, level * (0.8 + Math.random() * 0.4));
      it.glow.scale.setScalar((0.35 + 0.35 * level) * (0.9 + Math.random() * 0.2));
    }
    this.outerMat.opacity = 0.55 + 0.35 * level;
    this.glowMat.opacity = level;
  }
}

// ---------------------------------------------------------------------------
//  Car
// ---------------------------------------------------------------------------
/**
 * Detailed procedural player car (also used for the garage previews). Built once from a
 * body design (CarDesigns.js) and the physics config, then driven purely by the physics
 * state: interpolated body transform, suspension length, wheel spin and steer, brake,
 * reverse gear and turn-signal state. Without a vehicle it shows a static pose.
 */
export class CarVisual {
  constructor(vehicle, color = 0xd8342c, cfgOverride = null) {
    this.vehicle = vehicle;
    const cfg = (this.cfg = cfgOverride || vehicle.cfg);
    const D = DESIGNS[cfg.design || 'coupe'];
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
    const m = (this.materials = makeMaterials(color, D));
    this.paint = m.paint;
    m.darkDS = m.dark.clone();
    m.darkDS.side = THREE.DoubleSide;
    m.liner.side = THREE.FrontSide;

    // ---- Wheels / arches ----
    const comp = Math.min(cfg.suspensionMaxCompression, (cfg.mass * 9.81) / 4 / cfg.springRate[0]);
    const wheelY = (mt) => mt[1] - (cfg.suspensionRestLength - comp);
    const wd = D.wheel;
    const wheels = [cfg.wheelMounts[0], cfg.wheelMounts[2]].map((mt, i) => ({ f: -mt[2], y: wheelY(mt), r: cfg.wheelRadius, x: Math.abs(mt[0]), w: cfg.wheelWidth * (i ? wd.rearWidthScale || 1 : 1) }));
    const shape = (this.shape = new BodyShape(D.body, wheels));
    const arches = wheels.map((w) => ({ f: w.f, y: w.y, R: w.r + (D.archGap ?? 0.05), xIn: w.x - w.w / 2 - 0.07 }));
    const cab = D.cabin;
    const extra = [cab.a, cab.rf, cab.rr, cab.c, cab.sideGlassEnd ?? cab.c + 0.3, cab.sideGlassStart ?? cab.a - 0.02];
    for (const fb of cab.bPillars || []) extra.push(fb - (cab.bWidth ?? 0.09) / 2, fb + (cab.bWidth ?? 0.09) / 2);
    const fs = stations(shape, D.body.stations ?? 76, extra);
    const sOpen = D.body.sOpen ?? 0.72;

    const parts = (this.parts = { details: [], mirrors: [], heads: [], tails: [], roofAcc: [], wing: [], windshield: null });
    this.indicatorMats = { L: indicatorMat(), R: indicatorMat() };
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d8, emissiveIntensity: 1.3 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x5a0606, emissive: 0xff1410, emissiveIntensity: 0.5, roughness: 0.3 });
    this.brakeMat = new THREE.MeshStandardMaterial({ color: 0x3a0505, emissive: 0xff1010, emissiveIntensity: 0, roughness: 0.3 });
    this.reverseMat = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.2 });
    this.drlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f2ff, emissiveIntensity: 2.2 });
    const lightMats = { head: this.headMat, tail: this.tailMat, brake: this.brakeMat, reverse: this.reverseMat, drl: this.drlMat };

    const matOf = (mat) => (typeof mat === 'string' ? lightMats[mat] || m[mat] : mat);
    // Every mesh is centred on its own geometry (the damage system finds bumpers, lights and mirrors by position).
    const mesh = (geo, mat, { list = null, shadow = false, side = null, parent = this.body } = {}) => {
      geo.computeBoundingBox();
      const c = geo.boundingBox.getCenter(new THREE.Vector3());
      geo.translate(-c.x, -c.y, -c.z);
      const me = new THREE.Mesh(geo, matOf(mat));
      me.position.copy(c);
      me.castShadow = shadow;
      me.userData.noTessellate = true;
      parent.add(me);
      if (list === 'details') parts.details.push(me);
      else if (list === 'heads') parts.heads.push(me);
      else if (list === 'tails') parts.tails.push(me);
      else if (list === 'mirror') parts.mirrors.push({ mesh: me, side });
      else if (list === 'roofAcc') parts.roofAcc.push(me); // roof rails, racks, scoops, light bars: bend and come off with the roof
      else if (list === 'wing') parts.wing.push(me); // rear wings and spoilers: bend and come off with the trunk
      return me;
    };

    // ---- Shell ----
    const shell = mesh(buildBodyShell(shape, { fs, sOpen, cabin: [cab.c, cab.a], arches }), 'paint', { shadow: true });
    shell.receiveShadow = true;
    const gh = (this.greenhouse = buildGreenhouse(shape, cab, fs, sOpen));
    this.cabin = gh.glass ? mesh(gh.glass, 'glass') : new THREE.Group();
    if (gh.paint) mesh(gh.paint, 'paint', { shadow: true });
    if (gh.trim) mesh(gh.trim, 'trim', { shadow: true });
    if (gh.roofglass) mesh(gh.roofglass, 'roofglass', { shadow: true });
    if (gh.liner) this.liner = mesh(gh.liner, 'liner');
    parts.windshield = gh.windshield;
    parts.glass = { windshield: gh.windshield, rearWindow: gh.rearWindow || null, windowL: gh.sideWindow(-1), windowR: gh.sideWindow(1) };

    // Arch liners (dark wheel wells) and lips.
    for (const a of arches) {
      const xOut = shape.spec.hw + 0.12;
      for (const sx of [-1, 1]) {
        const width = xOut - a.xIn;
        const liner = new THREE.CylinderGeometry(a.R, a.R, width, 24, 1, true, -0.45, Math.PI + 0.9).rotateZ(Math.PI / 2);
        liner.translate(sx * (a.xIn + width / 2), a.y, -a.f);
        // the outer edge stops just inside the body side (no black band outside the fender)
        const lp = liner.attributes.position;
        for (let i = 0; i < lp.count; i++) {
          if (Math.abs(lp.getX(i)) < a.xIn + width / 2) continue;
          const hw = shape.halfWidthAt(-lp.getZ(i), lp.getY(i));
          lp.setX(i, sx * (hw > 0 ? hw - 0.012 : shape.spec.hw - 0.02));
        }
        mesh(liner, 'darkDS');
        const wall = new THREE.CircleGeometry(a.R, 28, -0.45, Math.PI + 0.9).rotateY(Math.PI / 2);
        wall.translate(sx * a.xIn, a.y, -a.f);
        mesh(wall, 'darkDS');
      }
    }
    this.arches = arches;

    // ---- Builder API for the designs ----
    const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
    const endPt = (dir) => (u, v, off) => {
      const f = shape.endF(u, v, dir);
      const s = shape.sAtY(f, v);
      const n = shape.normal(f, s);
      const sx = u < 0 ? -1 : 1;
      return [u + sx * n.x * off, v + n.y * off, -f + n.z * off, sx * n.x, n.y, n.z];
    };
    const sidePt = (side) => (f, y, off) => {
      const s = shape.sAtY(f, y);
      const p = shape.point(f, s);
      const n = shape.normal(f, s);
      return [side * (p[0] + n.x * off), p[1] + n.y * off, -f + n.z * off, side * n.x, n.y, n.z];
    };
    const topPt = (x, f, off) => {
      const s = shape.sAtX(f, x);
      const p = shape.point(f, s);
      const n = shape.normal(f, s);
      const sx = x < 0 ? -1 : 1;
      return [sx * (p[0] + n.x * off), p[1] + n.y * off, -f + n.z * off, sx * n.x, n.y, n.z];
    };
    // Greenhouse crown height at (f, |x|) (roof stripes, racks).
    const roofY = (f, x) => {
      const sec = gh.section(f);
      const crown = sec.pts.slice(Math.round(sec.pts.length / 2) - 1);
      x = Math.abs(x);
      for (let k = 0; k < crown.length - 1; k++) {
        const [x0, y0] = crown[k], [x1, y1] = crown[k + 1];
        if (x <= x0 && x >= x1) return lerp(y0, y1, (x0 - x) / Math.max(1e-6, x0 - x1));
      }
      return crown[crown.length - 1][1];
    };
    const roofPt = (x, f, off) => [x, roofY(f, x) + off, -f, 0, 1, 0];
    const projectors = { front: endPt(1), rear: endPt(-1), side: sidePt(1), sideL: sidePt(-1), top: topPt, roof: roofPt };
    const mirrorOutline = (o) => o.map(([u, v]) => [-u, v]);
    const self = this;
    const b = (self.builder = {
      shape, gh, m, wheels, arches, cfg, fs, sOpen,
      V, endF: (x, y, dir) => shape.endF(x, y, dir),
      side: sidePt, top: topPt, roofY, front: endPt(1), rear: endPt(-1),
      mesh,
      /** Panel on the body: where = front | rear | side | top | roof. mirror: also the other side. */
      patch(where, outline, mat, off, { mirror = true, list = null, seg = 0.035, holes = [], sides = null } = {}) {
        const out = [];
        if (where === 'side') {
          for (const sd of sides || [1, -1]) {
            const pr = sidePt(sd);
            out.push(mesh(surfacePatch(outline, (u, v) => pr(u, v, off), { seg, holes }), mat, { list: typeof list === 'function' ? list(sd) : list, side: sd }));
          }
          return out;
        }
        const pr = projectors[where];
        out.push(mesh(surfacePatch(outline, (u, v) => pr(u, v, off), { seg, holes }), mat, { list }));
        if (mirror) out.push(mesh(surfacePatch(mirrorOutline(outline), (u, v) => pr(u, v, off), { seg, holes: holes.map(mirrorOutline) }), mat, { list }));
        return out;
      },
      /** Bumper cover over the nose or tail, up to height `top`. */
      bumper(end, top, mat = 'paint', { off = 0.007, bottom = -10 } = {}) {
        const fa = end === 'front' ? arches[0] : arches[1];
        const f0 = end === 'front' ? fa.f + fa.R + 0.03 : shape.rear + 1e-4;
        const f1 = end === 'front' ? shape.front - 1e-4 : fa.f - fa.R - 0.03;
        return mesh(buildSubPanel(shape, { f0, f1, y0: bottom, y1: top, side: 0, nF: 18, nS: 10, offset: off, arches }), mat, { list: 'details', shadow: true });
      },
      /** Side sill / cladding panel between the wheel arches. */
      skirt(y0, y1, mat = 'dark', off = 0.008, f0 = null, f1 = null) {
        const a = f0 ?? arches[1].f + arches[1].R + 0.02, c = f1 ?? arches[0].f - arches[0].R - 0.02;
        for (const sd of [1, -1]) mesh(buildSubPanel(shape, { f0: a, f1: c, y0, y1, side: sd, nF: 16, nS: 4, offset: off }), mat);
      },
      /** Thin line along the body side (door shuts) for both sides. pts: [[f, y]] */
      sideLine(pts, w = 0.005, mat = 'trim') {
        if (mat === 'trim') w = Math.max(w, SHUT_W);
        for (const sd of [1, -1]) {
          const pr = sidePt(sd);
          mesh(ribbon(pts.map(([f, y]) => V(pr(f, y, 0.0025))), w, new THREE.Vector3(sd, 0, 0)), mat);
        }
      },
      /** Thin line on the top surface (hood / boot shuts). pts: [[x, f]] */
      topLine(pts, w = 0.005, mat = 'trim', mirror = true) {
        if (mat === 'trim') w = Math.max(w, SHUT_W);
        for (const sx of mirror ? [1, -1] : [1]) mesh(ribbon(pts.map(([x, f]) => V(topPt(sx * x, f, 0.0025))), w, new THREE.Vector3(0, 1, 0)), mat);
      },
      /** Vertical door shut from the sill to the beltline at f. */
      doorLine(f, y0 = null) {
        const yb = shape.bottom(f) + 0.05;
        const yTop = shape.point(f, sOpen)[1] - 0.008;
        const pts = [];
        for (let k = 0; k <= 10; k++) pts.push([f, lerp(y0 ?? yb, yTop, k / 10)]);
        b.sideLine(pts);
      },
      handle(f, y, mat = 'paint') {
        for (const sd of [1, -1]) {
          const p = sidePt(sd)(f, y, 0.012);
          const g = rbox(0.024, 0.026, 0.14, 0.011);
          g.translate(p[0], p[1], p[2]);
          mesh(g, mat);
          b.patch('side', rrect(f - 0.085, y - 0.022, f + 0.085, y + 0.022, 0.02), 'trim', 0.003, { sides: [sd] });
        }
      },
      mirror({ f, dy = 0.07, out = 0.15, scale = 1, mat = 'paint' }) {
        const base = gh.section(f).base;
        for (const sd of [1, -1]) {
          const side = sd;
          const cx = sd * (base[0] + out * scale), cy = base[1] + dy, cz = -f + 0.06;
          const housing = new THREE.SphereGeometry(1, 18, 12, Math.PI, Math.PI).scale(0.09 * scale, 0.062 * scale, 0.11 * scale);
          housing.translate(cx, cy, cz);
          mesh(housing, mat, { list: 'mirror', side, shadow: true });
          const glass = new THREE.CircleGeometry(1, 20).scale(0.082 * scale, 0.055 * scale, 1);
          glass.translate(cx, cy, cz + 0.001);
          mesh(glass, 'chrome', { list: 'mirror', side });
          const stalkLen = out * scale;
          const stalk = rbox(stalkLen, 0.03, 0.06, 0.012);
          stalk.translate(sd * (base[0] + stalkLen / 2), base[1] + 0.035, -f + 0.05);
          mesh(stalk, 'trim', { list: 'mirror', side });
          const rep = rbox(0.05 * scale, 0.012, 0.05 * scale, 0.005);
          rep.translate(cx + sd * 0.06 * scale, cy - 0.022 * scale, cz - 0.07 * scale);
          const r = mesh(rep, self.indicatorMats[sd < 0 ? 'L' : 'R'], { list: 'mirror', side });
          self.indicators.push(r);
        }
      },
      indicator(where, outline, off = 0.011) {
        for (const [o, sd] of [[outline, 1], [mirrorOutline(outline), -1]]) {
          const pr = projectors[where];
          const me = mesh(surfacePatch(o, (u, v) => pr(u, v, off)), self.indicatorMats[sd < 0 ? 'L' : 'R']);
          self.indicators.push(me);
        }
      },
      /** Headlamp: reflector housing, lit elements (`list: heads`), clear lens. */
      headlamp({ outline, elements = [], drl = null, housing = 'lampBack' }) {
        b.patch('front', outline, housing, 0.004);
        for (const e of elements) b.patch('front', e, 'head', 0.008, { list: 'heads' });
        if (drl) b.patch('front', drl, 'drl', 0.009, { list: 'heads' });
        b.patch('front', outline, 'lens', 0.013);
      },
      /** Tail lamp: red lens (brake / tail, `list: tails`), optional reverse and indicator inserts. */
      taillamp({ outline, inner = null, reverse = null, indicator = null, housing = 'trim' }) {
        b.patch('rear', outline, housing, 0.004);
        b.patch('rear', inner || outline, 'tail', 0.008, { list: 'tails' });
        if (reverse) b.patch('rear', reverse, 'reverse', 0.011);
        if (indicator) b.indicator('rear', indicator, 0.011);
        b.patch('rear', outline, 'lens', 0.014);
      },
      plate(end, y, w = 0.52, h = 0.115) {
        b.patch(end, rrect(-w / 2 - 0.012, y - h / 2 - 0.012, w / 2 + 0.012, y + h / 2 + 0.012, 0.015), 'trim', 0.009, { mirror: false, list: 'details' });
        b.patch(end, rrect(-w / 2, y - h / 2, w / 2, y + h / 2, 0.01), 'plate', 0.013, { mirror: false, list: 'details' });
      },
      exhaust(x, y, r, { len = 0.16, oval = 1 } = {}) {
        for (const sx of x === 0 ? [1] : [1, -1]) {
          const f = shape.endF(sx * x, y, -1);
          const tube = new THREE.CylinderGeometry(r, r * 0.95, len, 22, 1, true).rotateX(Math.PI / 2).scale(oval, 1, 1);
          tube.translate(sx * x, y, -f + 0.02);
          mesh(tube, 'chrome', { list: 'details' });
          const lip = new THREE.TorusGeometry(r, 0.006, 6, 22).scale(oval, 1, 1);
          lip.translate(sx * x, y, -f + 0.02 + len / 2);
          mesh(lip, 'chrome', { list: 'details' });
          const inner = new THREE.CircleGeometry(r * 0.92, 18).scale(oval, 1, 1);
          inner.translate(sx * x, y, -f + 0.02 + len / 2 - 0.05);
          mesh(inner, 'trim', { list: 'details' });
          self.exhausts.push([sx * x, y, -f + 0.02 + len / 2]);
        }
        self.exhaustRadius = r;
      },
      /** Rounded box at a body-space position: rot = [rx, ry, rz]. */
      box(w, h, d, mat, x, y, z, { r = 0.012, rot = [0, 0, 0], list = 'details', mirror = false, shadow = false } = {}) {
        const out = [];
        for (const sx of mirror ? [1, -1] : [1]) {
          const g = rbox(w, h, d, r, 1);
          g.rotateX(rot[0]);
          g.rotateY(rot[1] * sx);
          g.rotateZ(rot[2] * sx);
          g.translate(sx * x, y, z);
          out.push(mesh(g, mat, { list, shadow }));
        }
        return out;
      },
      /** Flat plate that follows the plan outline of the nose (dir 1) or tail (dir -1) at height y: splitters, diffusers. */
      splitter(y, { depth = 0.25, protrude = 0.04, thick = 0.022, dir = 1, mat = 'carbon', inset = 0.03 } = {}) {
        const fa = dir > 0 ? arches[0] : arches[1];
        const xm = Math.max(0.2, shape.halfWidthAt(fa.f + dir * (fa.R + 0.06), Math.max(y, shape.bottom(fa.f + dir * (fa.R + 0.06)) + 0.01)) - inset);
        const n = 16;
        const front = [], back = [];
        for (let k = 0; k <= n; k++) {
          const x = lerp(-xm, xm, k / n);
          const f = shape.endF(x, y + 0.02, dir);
          front.push([x, f + dir * protrude]);
          back.push([x, f - dir * depth]);
        }
        const sh = new THREE.Shape([...front, ...back.reverse()].map(([x, f]) => new THREE.Vector2(x, f)));
        const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false });
        g.rotateX(-Math.PI / 2);
        g.translate(0, y - thick / 2, 0);
        g.computeVertexNormals();
        return mesh(g, mat, { list: 'details', shadow: true });
      },
      /** Round bar wrapped around the nose or tail at height y (bumper bars, bull bars). */
      bar(dir, y, r = 0.035, mat = 'chrome', { out = 0.04, xMax = null } = {}) {
        const fa = dir > 0 ? arches[0] : arches[1];
        const xm = xMax ?? shape.halfWidthAt(fa.f + dir * (fa.R + 0.05), y) - 0.02;
        const pts = [];
        for (let k = 0; k <= 16; k++) {
          const x = lerp(-xm, xm, k / 16);
          const f = shape.endF(x, y, dir);
          const s0 = shape.sAtY(f, y);
          const nn = shape.normal(f, s0);
          pts.push(new THREE.Vector3(x + Math.sign(x) * nn.x * out, y, -f + nn.z * out));
        }
        const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, r, 8, false);
        return mesh(g, mat, { list: 'details', shadow: true });
      },
      /** Rear wing: airfoil across the car on stalks. */
      wing({ f, y, span, chord, thick = 0.045, aoa = 0.08, stalks = [], stalkBase = null, mat = 'accent', plates = true }) {
        const s = new THREE.Shape();
        const n = 14;
        for (let k = 0; k <= n; k++) {
          const t = k / n, xx = chord * (1 - t);
          s.lineTo(xx - chord / 2, thick * 0.5 * (1 - Math.pow(2 * t - 1, 2)) + 0.002);
        }
        for (let k = n; k >= 0; k--) {
          const t = k / n, xx = chord * (1 - t);
          s.lineTo(xx - chord / 2, -thick * 0.25 * (1 - Math.pow(2 * t - 1, 2)));
        }
        const g = new THREE.ExtrudeGeometry(s, { depth: span, bevelEnabled: false });
        g.translate(0, 0, -span / 2);
        g.rotateY(Math.PI / 2);
        g.rotateX(aoa);
        g.translate(0, y, -f);
        g.computeVertexNormals();
        mesh(g, mat, { shadow: true, list: 'wing' });
        for (const sx of stalks) {
          const yb = stalkBase ?? shape.topY(f, sx);
          const h = y - yb;
          const st = rbox(0.05, h, chord * 0.55, 0.012); // sturdy enough to read as holding the wing up
          st.translate(sx, yb + h / 2, -f + 0.02);
          mesh(st, mat, { list: 'wing' });
        }
        if (plates) {
          for (const sx of [1, -1]) {
            const p = rbox(0.012, thick * 3.2, chord * 1.05, 0.006);
            p.translate(sx * (span / 2 + 0.006), y + 0.02, -f);
            mesh(p, 'trim', { list: 'wing' });
          }
        }
      },
      spareWheel(f, y, r, w) {
        const g = wheelGeometry('steel', r, w, { profile: 0.42, tread: 'offroad' });
        const grp = new THREE.Group();
        for (const [k, mat] of [['tire', self.tireMat], ['rim', self.rimMat], ['dark', m.trim], ['disc', m.metal]]) grp.add(new THREE.Mesh(g[k], mat));
        grp.rotation.y = -Math.PI / 2;
        grp.position.set(0, y, -f + w / 2);
        grp.traverse((o) => (o.userData.noTessellate = true));
        self.body.add(grp);
      },
      roofPatch(outline, mat, off = 0.004, mirror = false) {
        return b.patch('roof', outline, mat, off, { mirror });
      },
    });
    this.indicators = [];
    this.exhausts = [];
    this.exhaustRadius = 0.05;
    this.tireMat = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.9, metalness: 0 });
    this.rimMat = new THREE.MeshStandardMaterial({ color: wd.rim, roughness: 0.25, metalness: 0.85, envMap: m.paint.envMap });

    // Design-specific exterior (lights, bumpers, grille, trim, aero...).
    D.build(b);
    this.flames = new ExhaustFlames(this.body, this.exhausts, this.exhaustRadius);

    // ---- Interior (visible through the glass and from the cockpit camera) ----
    this.interior = new THREE.Group();
    this.body.add(this.interior);
    this.buildInterior(D.interior, gh, shape);

    // Camera anchors (body space).
    const it = D.interior;
    this.driverEye = new THREE.Vector3(-it.seatX, it.eyeY, -it.eyeF);
    const hf = lerp(cab.a, cab.rf, 0.55);
    this.hoodEye = new THREE.Vector3(0, roofY(hf, 0) - 0.03, -hf);
    const roofTop = Math.max(...gh.fs.map((f) => roofY(f, 0)));
    this.dims = { length: shape.front - shape.rear, roofY: roofTop, groundY: -restHeight(cfg), halfWidth: shape.spec.hw + 0.03 };
    // Compatibility profile for the damage system (front / rear reach, width, beltline, windshield base).
    const beltA = shape.point(cab.a, sOpen)[1];
    this.design = {
      ...D,
      lower: [[shape.front, 0], [shape.rear, 0]],
      lowerWidth: (shape.spec.hw + (D.body.flare?.amount ?? 0)) * 2,
      cabin: [[cab.a, beltA], [cab.rf, roofTop], [cab.rr, roofTop], [cab.c, shape.point(cab.c, sOpen)[1]]],
    };

    // ---- Wheels ----
    const r = cfg.wheelRadius;
    this.wheelOpts = { profile: wd.profile ?? 0.32, tread: wd.tread };
    const geos = {};
    const getGeo = (w) => (geos[w] ||= wheelGeometry(wd.style, r, w, this.wheelOpts));
    const caliperMat = new THREE.MeshStandardMaterial({ color: wd.caliper, roughness: 0.35, metalness: 0.2 });
    this.discMat = new THREE.MeshStandardMaterial({ color: 0x80858c, roughness: 0.45, metalness: 0.9, envMap: m.paint.envMap });
    this.wheelWidths = [];
    this.wheelPivots = cfg.wheelMounts.map((mount, i) => {
      const isFront = i < 2, isLeft = i % 2 === 0;
      const w = cfg.wheelWidth * (isFront ? 1 : wd.rearWidthScale || 1);
      const g = getGeo(w);
      const pivot = new THREE.Group();
      const spin = new THREE.Group();
      if (isLeft) spin.scale.x = -1; // the rim face points outwards on both sides
      const tire = new THREE.Mesh(g.tire, this.tireMat);
      tire.castShadow = true;
      const rimMesh = new THREE.Mesh(g.rim, this.rimMat), darkMesh = new THREE.Mesh(g.dark, m.trim), disc = new THREE.Mesh(g.disc, this.discMat);
      rimMesh.castShadow = true;
      spin.add(tire, rimMesh, darkMesh, disc);
      pivot.add(spin);
      this.wheelWidths.push(w);
      const dr = r * (1 - this.wheelOpts.profile) * 0.78;
      const caliper = new THREE.Mesh(caliperGeometry(dr, 0.05), caliperMat);
      caliper.position.x = (isLeft ? -1 : 1) * (w / 2 - 0.09);
      caliper.rotation.x = isFront ? -2.5 : -0.6;
      pivot.add(caliper);
      this.group.add(pivot);
      return { pivot, spin, tire, rim: rimMesh, dark: darkMesh, disc };
    });
    this.wheelStyle = wd.style;
    // Fewer draw calls: merge the static shell pieces and the interior per material (lights, mirrors,
    // bumpers and other parts the damage system moves stay separate meshes).
    const keep = new Set([...parts.details, ...parts.heads, ...parts.tails, ...parts.mirrors.map((p) => p.mesh), ...parts.roofAcc, ...parts.wing, ...this.indicators]);
    mergeByMaterial(this.body, (o) => !keep.has(o) && o.parent === this.body);
    mergeByMaterial(this.interior, (o) => o.parent === this.interior && o !== this.steeringWheel && !o.material.map);
    this.staticPose();
    this._q = new THREE.Quaternion();
    this.blinkT = 0;
    this.damage = new DamageVisual(this, parts);
    const dmg = vehicle?.damage;
    if (dmg) this.damage.apply(dmg, dmg.revision);
  }

  /** Cabin: dashboard with gauges, centre console, seats, steering wheel, door cards, floor, rear seats. */
  buildInterior(it, gh, shape) {
    const m = this.materials;
    const grp = this.interior;
    const add = (geo, mat, cast = false) => {
      const me = new THREE.Mesh(geo, mat);
      me.castShadow = cast;
      grp.add(me);
      return me;
    };
    const fs = gh.fs.filter((f) => f > gh.fs[0] + 1e-6 && f < gh.fs[gh.fs.length - 1] - 1e-6);
    const fA = gh.fs[gh.fs.length - 1], fC = gh.fs[0];
    const floorY = it.floorY;
    // Door cards: a strip from the window sill down to the floor, following the body opening.
    const B = new GeoBuilder();
    const rows = [];
    for (const f of [fC + 0.01, ...fs, fA - 0.01]) {
      const [xo, yo] = gh.section(f).base;
      const prof = [[xo + 0.006, yo + 0.004], [xo - 0.04, yo - 0.004], [xo - 0.05, yo - 0.09], [xo - 0.075, yo - 0.13], [xo - 0.085, floorY]];
      rows.push(prof.map(([x, y]) => [x, y, -f]));
    }
    for (const sd of [1, -1]) {
      const idx = rows.map((row) => row.map(([x, y, z]) => B.v(sd * x, y, z)));
      for (let i = 0; i < idx.length - 1; i++) {
        for (let k = 0; k < idx[i].length - 1; k++) {
          const a = idx[i][k], b = idx[i + 1][k], c = idx[i + 1][k + 1], d = idx[i][k + 1];
          if (sd > 0) B.quad(a, b, c, d);
          else B.quad(a, d, c, b);
        }
      }
    }
    add(B.build(), m.cabin);
    const halfIn = (f) => gh.section(f).base[0] - 0.085;
    // Floor and rear bulkhead / boot floor.
    const wFloor = halfIn((fA + fC) / 2) * 2;
    add(new THREE.PlaneGeometry(wFloor, fA - fC).rotateX(-Math.PI / 2).translate(0, floorY, -(fA + fC) / 2), m.cabin);
    const yC = gh.section(fC + 0.02).base[1];
    add(new THREE.PlaneGeometry(halfIn(fC + 0.03) * 2, yC - floorY + 0.02).rotateY(Math.PI).translate(0, (yC + floorY) / 2, -(fC + 0.03)), m.cabin);
    if (it.shelf) add(new THREE.PlaneGeometry(halfIn(it.shelf) * 2, it.shelf - fC).rotateX(-Math.PI / 2).translate(0, gh.section(it.shelf).base[1] - 0.03, -(it.shelf + fC) / 2), m.cabin);
    if (it.bulkhead) add(new THREE.PlaneGeometry(halfIn(it.bulkhead) * 2, gh.section(it.bulkhead).base[1] - floorY).rotateY(Math.PI).translate(0, (gh.section(it.bulkhead).base[1] + floorY) / 2, -it.bulkhead), m.cabin);

    // Dashboard: top surface tucked under the windshield, a face towards the driver, lower dash to the floor.
    const dashF = it.dashF;
    const D = new GeoBuilder();
    const nx = 18, nf = 6;
    const grid = [];
    for (let j = 0; j <= nf; j++) {
      const f = lerp(fA + 0.03, dashF, j / nf);
      const hw = Math.min(halfIn(Math.min(f, fA - 0.02)), halfIn(dashF)) + 0.02;
      const row = [];
      for (let i = 0; i <= nx; i++) {
        const x = lerp(-hw, hw, i / nx);
        const yTop = Math.max(shape.topY(fA, Math.min(Math.abs(x), shape.spec.hw * 0.95)), gh.section(fA).base[1]) - 0.018 - 0.05 * (j / nf) ** 1.5;
        row.push(D.v(x, yTop, -f));
      }
      grid.push(row);
    }
    for (let j = 0; j < nf; j++) for (let i = 0; i < nx; i++) D.quad(grid[j][i], grid[j + 1][i], grid[j + 1][i + 1], grid[j][i + 1]);
    // face and lower dash
    const last = grid[nf];
    const prof = [[0, 0], [0.03, -0.06], [0.02, -0.2], [0.14, -0.32], [0.3, null]];
    let prev = last;
    for (const [df, dy] of prof.slice(1)) {
      const row = last.map((id) => {
        const x = D.pos[id * 3], y0 = D.pos[id * 3 + 1];
        return D.v(x, dy === null ? floorY : y0 + dy, -(dashF - df));
      });
      for (let i = 0; i < nx; i++) D.quad(prev[i], row[i], row[i + 1], prev[i + 1]);
      prev = row;
    }
    const dashGeo = D.build();
    add(dashGeo, m.cabin, true);
    const dashTop = (x) => Math.max(shape.topY(fA, Math.min(Math.abs(x), shape.spec.hw * 0.95)), gh.section(fA).base[1]) - 0.068;
    // Instrument binnacle and gauges in front of the driver.
    const dx = -it.seatX;
    const yBin = dashTop(dx);
    add(rbox(0.36, 0.08, 0.2, 0.03).translate(dx, yBin + 0.02, -(dashF + 0.07)), m.cabin);
    const gauges = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.11), new THREE.MeshBasicMaterial({ map: gaugeTexture(it.gaugeAccent), toneMapped: false }));
    gauges.position.set(dx, yBin - 0.03, -(dashF - 0.035));
    gauges.rotation.x = -0.25;
    grp.add(gauges);
    // Centre screen and vents.
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.13), new THREE.MeshBasicMaterial({ map: screenTexture(), toneMapped: false }));
    scr.position.set(0, dashTop(0) - 0.08, -(dashF - 0.04));
    scr.rotation.x = -0.15;
    grp.add(scr);
    for (const x of [-0.5, -0.16, 0.16, 0.5]) add(rbox(0.1, 0.035, 0.02, 0.008).translate(x * (wFloor / 1.3), dashTop(x) - 0.03, -(dashF - 0.03)), m.trim);
    // Centre console with the gear lever.
    const cy0 = floorY + 0.1;
    add(rbox(0.2, 0.2, 0.75, 0.04).translate(0, cy0, -(dashF - 0.45)), m.cabin, true);
    add(rbox(0.16, 0.06, 0.32, 0.03).translate(0, cy0 + 0.12, -(it.seatF - 0.05)), m.seat);
    add(new THREE.CylinderGeometry(0.008, 0.01, 0.12, 8).translate(0, cy0 + 0.16, -(dashF - 0.38)), m.chrome);
    add(new THREE.SphereGeometry(0.025, 12, 8).translate(0, cy0 + 0.22, -(dashF - 0.38)), m.trim);
    // Front seats.
    const seat = seatGeometry(it.seatStyle || 'sport', it.seatW ?? 0.5);
    for (const sx of [-1, 1]) {
      const s1 = add(seat.seat.clone(), m.seat, true), s2 = add(seat.insert.clone(), m.seatInsert);
      for (const s of [s1, s2]) s.position.set(sx * it.seatX, it.cushionY, -it.seatF);
    }
    // Rear seats.
    if (it.rear) {
      const rs = seatGeometry(it.rear === 'bench' ? 'bench' : 'sport', it.rear === 'bench' ? halfIn(it.rearF) * 2 - 0.1 : 0.44);
      for (const sx of it.rear === 'bench' ? [0] : [-1, 1]) {
        const s1 = add(rs.seat.clone(), m.seat), s2 = add(rs.insert.clone(), m.seatInsert);
        for (const s of [s1, s2]) s.position.set(sx * it.seatX, it.rearY ?? it.cushionY + 0.05, -it.rearF);
      }
    }
    // Armrests on the door cards.
    for (const sx of [-1, 1]) add(rbox(0.06, 0.05, 0.4, 0.02).translate(sx * (halfIn(it.seatF) - 0.01), it.cushionY + 0.22, -(it.seatF + 0.15)), m.seat);
    // Steering column and wheel.
    const sw = steeringWheelGeometry(it.wheelR ?? 0.18, it.wheelStyle || 'round');
    this.steeringWheel = new THREE.Group();
    this.steeringWheel.add(new THREE.Mesh(sw.rim, m.trim), new THREE.Mesh(sw.hub, m.cabin));
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.04), new THREE.MeshBasicMaterial({ color: it.gaugeAccent ? new THREE.Color(it.gaugeAccent) : 0xff5522 }));
    mark.position.y = (it.wheelR ?? 0.18);
    this.steeringWheel.add(mark);
    this.steeringWheel.position.set(dx, it.wheelY, -it.wheelF);
    this.steeringWheel.rotation.x = -0.32;
    grp.add(this.steeringWheel);
    const colLen = Math.max(0.1, dashF - it.wheelF);
    const col = new THREE.CylinderGeometry(0.035, 0.045, colLen, 10).rotateX(Math.PI / 2 - 0.32);
    col.translate(dx, it.wheelY + Math.sin(0.32) * colLen * 0.5, -(it.wheelF + colLen / 2));
    add(col, m.cabin);
    // Pedals.
    for (const k of [-1, 0, 1]) add(rbox(0.05, 0.08, 0.015, 0.005).translate(dx + k * 0.1, floorY + 0.12, -(dashF - 0.18)), m.metal);
    grp.traverse((o) => (o.userData.noTessellate = true));
  }

  setColor(hex) {
    this.paint.color.setHex(hex);
    this.baseColor = this.paint.color.clone();
    if (this.dirt) this.setDirt(this.dirt);
  }

  /** Change the rims: style ('stock' or a WHEEL_STYLES id) and finish ('stock' or a WHEEL_FINISHES id). Visual only. */
  setWheels(style = 'stock', finish = 'stock') {
    const wd = this.design.wheel;
    const st = style === 'stock' || !WHEEL_STYLES.some(([id]) => id === style) ? wd.style : style;
    const fin = WHEEL_FINISHES.find(([id]) => id === finish);
    this.rimMat.color.setHex(fin && fin[2] !== null ? fin[2] : wd.rim);
    this.rimMat.metalness = finish === 'black' || finish === 'white' ? 0.3 : finish === 'chrome' ? 1 : 0.85;
    this.rimMat.roughness = finish === 'chrome' ? 0.06 : 0.25;
    if (st === this.wheelStyle) return;
    this.wheelStyle = st;
    const r = this.cfg.wheelRadius;
    const geos = {};
    const old = new Set();
    this.wheelPivots.forEach((wp, i) => {
      const w = this.wheelWidths[i];
      const g = (geos[w] ||= wheelGeometry(st, r, w, { ...this.wheelOpts, tread: st === 'steel' ? 'offroad' : this.wheelOpts.tread }));
      for (const [mesh, geo] of [[wp.tire, g.tire], [wp.rim, g.rim], [wp.dark, g.dark], [wp.disc, g.disc]]) {
        old.add(mesh.geometry);
        mesh.geometry = geo;
      }
    });
    for (const geo of old) geo.dispose();
  }

  /** Road grime, 0 (clean) .. 1 (filthy): dulls and browns the paint. */
  setDirt(d) {
    this.dirt = d;
    this.baseColor ||= this.paint.color.clone();
    const k = Math.min(1, d);
    this.paint.color.copy(this.baseColor).lerp(DIRT_COLOR, k * 0.6);
    this.paint.roughness = PAINT.roughness + 0.5 * k;
    this.paint.metalness = PAINT.metalness * (1 - 0.8 * k);
    this.paint.clearcoat = 1 - 0.85 * k;
  }

  /** Wheels at static ride height (for previews, or before the first physics step). */
  staticPose() {
    const cfg = this.cfg;
    const comp = Math.min(cfg.suspensionMaxCompression, (cfg.mass * 9.81) / 4 / cfg.springRate[0]);
    cfg.wheelMounts.forEach((mt, i) => {
      this.wheelPivots[i].pivot.position.set(mt[0], mt[1] - (cfg.suspensionRestLength - comp), mt[2]);
    });
  }

  setCockpitMode(on) {
    // Glass is single-sided (clear from inside); the headliner and pillar trims frame the view.
    this.cockpit = on;
  }

  /** Turn-signal lamps: the vehicle's blink state (set by the game's TurnSignals), or a local blink for previews. */
  updateIndicators(dt) {
    const v = this.vehicle;
    let lit = v?.indicatorLit;
    if (!lit) {
      const state = this.indicatorState ?? 0;
      if (state) this.blinkT += dt;
      else this.blinkT = 0;
      const on = state !== 0 && this.blinkT % 0.68 < 0.36;
      lit = { L: on && (state === -1 || state === 2), R: on && (state === 1 || state === 2) };
    }
    this.indicatorMats.L.emissiveIntensity = lit.L ? 3.2 : 0;
    this.indicatorMats.R.emissiveIntensity = lit.R ? 3.2 : 0;
    this.blinkOn = lit;
  }

  /** World position of wheel i's centre (as drawn). */
  wheelWorldPosition(i, out = new THREE.Vector3()) {
    return this.wheelPivots[i].spin.getWorldPosition(out);
  }

  update(alpha, dt = 1 / 60) {
    const v = this.vehicle;
    this.group.position.lerpVectors(v.prevPosition, v.position, alpha);
    this.group.quaternion.slerpQuaternions(v.prevQuaternion, v.quaternion, alpha);

    for (let i = 0; i < v.wheels.length; i++) {
      const w = v.wheels[i];
      const { pivot, spin } = this.wheelPivots[i];
      pivot.position.set(w.mount.x, w.mount.y - w.length, w.mount.z);
      pivot.rotation.y = w.steer;
      spin.rotation.x = -w.spin;
    }
    this.steeringWheel.rotation.z = (v.steerAngle / v.cfg.maxSteerAngle) * 2.4;

    const braking = v.brake > 0.05;
    this.tailMat.emissiveIntensity = braking ? 3.0 : 0.55;
    this.brakeMat.emissiveIntensity = braking ? 3.2 : 0;
    this.reverseMat.emissiveIntensity = v.drivetrain.gear === -1 ? 2.2 : 0;
    this.updateIndicators(dt);
    this.flames.update(v.nitro.level);
    if (v.damage) this.damage.apply(v.damage, v.damage.revision);
    this.damage.update();
  }

  /** Triangles in the car (body, details, interior and wheels). */
  get triangleCount() {
    let n = 0;
    this.group.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const g = o.geometry;
      n += (g.index ? g.index.count : g.attributes.position.count) / 3;
    });
    return Math.round(n);
  }

  dispose() {
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material.dispose) o.material.dispose();
    });
  }
}

/** Merge the matching meshes under `parent` into one mesh per material (geometry baked into the parent's space). */
function mergeByMaterial(parent, pick) {
  const groups = new Map();
  for (const o of [...parent.children]) {
    if (!o.isMesh || !pick(o)) continue;
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material).push(o);
  }
  for (const [mat, list] of groups) {
    if (list.length < 2) continue;
    const geos = list.map((o) => {
      o.updateMatrix();
      let g = o.geometry.clone().applyMatrix4(o.matrix);
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
      return g;
    });
    const merged = mergeGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const me = new THREE.Mesh(merged, mat);
    me.castShadow = list.some((o) => o.castShadow);
    me.receiveShadow = list.some((o) => o.receiveShadow);
    me.userData.noTessellate = true;
    for (const o of list) {
      parent.remove(o);
      o.geometry.dispose();
    }
    parent.add(me);
  }
}

function indicatorMat() {
  return new THREE.MeshStandardMaterial({ color: 0xd98a1c, emissive: 0xffa020, emissiveIntensity: 0, roughness: 0.3 });
}

export { offsetGeo, mergeParts };
