import * as THREE from 'three';
import { GeoBuilder, buildWell, innerSkin } from './CarBody.js';
import { rbox } from './CarParts.js';

/**
 * What sits behind a car's removable panels, so a missing door, hood or bumper shows a real car underneath:
 * door frames, the engine bay with an engine, a boot, and the crash structure behind the bumpers.
 * Every function returns [{ geo, mat }] in body space (mat = a key of makeMaterials()).
 */

/** The painted frame round a door opening: sill, front and rear posts. */
export function doorJamb(shape, { g0, g1, s0, s1, floorY, inner, side }) {
  const B = new GeoBuilder();
  const strip = (rows) => {
    for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < rows[i].length - 1; k++) {
      const q = [rows[i][k], rows[i + 1][k], rows[i + 1][k + 1], rows[i][k + 1]].map(([x, y, z]) => B.v(side * x, y, z));
      B.quad(...q);
    }
  };
  // Sill: from the skin inward, a small step, then down to the floor.
  const sill = [];
  for (let i = 0; i <= 10; i++) {
    const g = g0 + ((g1 - g0) * i) / 10, p = shape.point(g, s0);
    const xi = Math.min(inner(g), p[0] - 0.06);
    sill.push([[p[0] - 0.02, p[1] - 0.004, -p[2]], [p[0] - 0.05, p[1] + 0.012, -p[2]], [xi + 0.015, p[1] + 0.012, -p[2]], [xi, p[1], -p[2]], [xi, floorY, -p[2]]]);
  }
  strip(sill);
  for (const [g, d] of [[g0, 1], [g1, -1]]) {
    const rows = [];
    for (let i = 0; i <= 8; i++) {
      const p = shape.point(g, s0 + ((s1 - s0) * i) / 8);
      const xi = Math.min(inner(g), p[0] - 0.05);
      rows.push([[p[0] - 0.02, p[1], -p[2]], [p[0] - 0.045, p[1], -(p[2] + d * 0.012)], [xi, p[1], -(p[2] + d * 0.02)]]);
    }
    strip(rows);
  }
  return [{ geo: B.build(), mat: 'jamb' }];
}

/** The inside of a door: a card with a pull and a speaker, a little in from the skin. */
export function doorCard(skin, depth) {
  return [{ geo: innerSkin(skin, depth), mat: 'card' }];
}

const cyl = (r, h, seg = 14) => new THREE.CylinderGeometry(r, r, h, seg);

/** An engine and its ancillaries filling a bay: centred on f, w x d footprint, base at y. */
export function engine({ f, y, w = 0.9, d = 0.8, h = 0.3, style = 'inline', z = -f }) {
  const o = [];
  const add = (geo, mat, x, yy, zz) => o.push({ geo: geo.translate(x, y + yy, z + zz), mat });
  const v8 = style === 'v8';
  add(rbox(v8 ? 0.42 : 0.3, h * 0.7, d * 0.7, 0.03, 2), 'metal', 0, h * 0.35, 0); // block
  if (v8) {
    for (const s of [-1, 1]) {
      const c = rbox(0.15, 0.09, d * 0.64, 0.025, 2).rotateZ(s * -0.55);
      add(c, 'engine', s * 0.2, h * 0.78, 0); // valve covers
      for (let k = 0; k < 4; k++) add(cyl(0.02, 0.16, 10).rotateZ(s * 1.1), 'chrome', s * 0.3, h * 0.5, (k - 1.5) * d * 0.16); // headers
    }
    add(cyl(0.15, 0.06, 28), 'chrome', 0, h * 1.02, 0); // air cleaner
    add(cyl(0.03, 0.05, 12), 'metal', 0, h * 1.08, 0);
  } else {
    add(rbox(0.36, 0.06, d * 0.66, 0.025, 2), 'engine', 0, h * 0.86, 0); // cover
    for (let k = 0; k < 4; k++) add(rbox(0.3, 0.012, 0.03, 0.005), 'metal', 0, h * 0.86 + 0.034, (k - 1.5) * d * 0.15);
    for (let k = 0; k < 4; k++) add(cyl(0.022, 0.2, 10).rotateZ(Math.PI / 2), 'metal', 0.25, h * 0.62, (k - 1.5) * d * 0.15); // intake runners
    add(cyl(0.05, d * 0.6, 14).rotateX(Math.PI / 2), 'metal', 0.36, h * 0.62, 0); // plenum
  }
  // Battery, reservoirs, filter box, hoses
  if (w > 0.75) {
    add(rbox(0.2, 0.16, 0.24, 0.015, 2), 'trim', -w * 0.4, h * 0.6, d * 0.22);
    add(cyl(0.012, 0.03, 8), 'metal', -w * 0.4 - 0.05, h * 0.6 + 0.09, d * 0.22);
    add(cyl(0.012, 0.03, 8), 'metal', -w * 0.4 + 0.05, h * 0.6 + 0.09, d * 0.22);
    add(cyl(0.055, 0.12, 16), 'plate', w * 0.42, h * 0.62, d * 0.28);
    add(cyl(0.04, 0.02, 16), 'trim', w * 0.42, h * 0.62 + 0.07, d * 0.28);
    add(rbox(0.24, 0.14, 0.28, 0.03, 2), 'dark', -w * 0.38, h * 0.58, -d * 0.2);
  }
  const hose = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.18, y + h * 0.7, z - d * 0.3), new THREE.Vector3(-0.1, y + h * 0.95, z - d * 0.45), new THREE.Vector3(0.16, y + h * 0.7, z - d * 0.55)]);
  o.push({ geo: new THREE.TubeGeometry(hose, 14, 0.022, 8), mat: 'trim' });
  return o;
}

/** The bay itself plus a cross brace and a radiator panel at the open end. */
export function bay(shape, { g0, g1, floorY, xIn, mat = 'well', brace = true, lip = 0.06 }) {
  const out = [{ geo: buildWell(shape, { g0, g1, floorY, xIn, lip }), mat }];
  if (brace) {
    const p = shape.point(g1 - 0.05, 0.72);
    out.push({ geo: rbox(p[0] * 1.7, 0.03, 0.05, 0.01).translate(0, p[1] - lip, -(p[2] - 0.03)), mat: 'metal' });
  }
  return out;
}

/** Behind a bumper cover: a dark inner skin, a steel crash beam on two horns and (at the front) a radiator. */
export function crashStructure(shape, skin, dir, yMid, { radiator = dir > 0 } = {}) {
  const inner = innerSkin(skin, 0.055);
  // face outwards again: it is seen from outside once the cover is gone
  const idx = inner.index.array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  const n = inner.attributes.normal;
  for (let i = 0; i < n.array.length; i++) n.array[i] *= -1;
  const out = [{ geo: inner, mat: 'dark' }];
  const pts = [];
  const xm = shape.spec.hw * 0.74;
  for (let k = 0; k <= 12; k++) {
    const x = -xm + (2 * xm * k) / 12;
    // half sunk in the dark backing: measured along the skin's normal, so it stays under a sloping nose too
    const { g, s, p } = shape.onEnd(x, yMid, dir), nn = shape.normal(g, s), sx = x < 0 ? -1 : 1;
    pts.push(new THREE.Vector3(sx * (p[0] - nn.x * 0.052), p[1] - nn.y * 0.052, -p[2] - nn.z * 0.052));
  }
  out.push({ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.03, 8), mat: 'metal' });
  if (radiator && shape.endF(0, yMid - 0.05, dir) - shape.endF(0, yMid - 0.15, dir) > -0.03) out.push({ geo: rbox(shape.spec.hw * 0.95, 0.1, 0.02, 0.006).translate(0, yMid - 0.1, -(Math.min(shape.endF(0, yMid - 0.05, dir), shape.endF(0, yMid - 0.15, dir)) - dir * 0.05)), mat: 'grille' });
  return out;
}
