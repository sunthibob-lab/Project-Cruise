import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { applyWorldLight } from '../gfx/WorldLight.js';
import { SURF, SURF_GLSL, SURF_UNIFORMS } from '../gfx/Surfaces.js';

/**
 * Trees and palms: a few smooth clumps or arched fronds whose leafy texture and ragged edges are drawn in the
 * shader (no leaf textures, no transparency sorting). Each comes in a full version and a light one for the distance.
 */

const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/** { trunk, crown } for a round tree about 5.4 m tall. far = the light version. */
export function treeGeometry(far = false) {
  const trunk = new THREE.CylinderGeometry(0.14, 0.27, 2.9, far ? 5 : 8, 1).translate(0, 1.45, 0);
  const blobs = far ? [[0, 3.7, 0, 1.85]] : [[0, 4.1, 0, 1.35], [1.05, 3.55, 0.35, 0.95], [-0.8, 3.7, 0.8, 1.0], [-0.35, 3.35, -1.05, 0.95], [0.45, 5.05, -0.2, 0.95], [-0.75, 4.75, -0.35, 0.8], [0.6, 4.2, -1.0, 0.75]];
  const parts = blobs.map(([x, y, z, r], k) => {
    const g = new THREE.IcosahedronGeometry(r, far ? 1 : 2), p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const a = Math.round(p.getX(i) * 50), b = Math.round(p.getY(i) * 50), c = Math.round(p.getZ(i) * 50);
      const s = 0.8 + 0.36 * hash(a * 1.3 + b * 2.7 + c * 3.9 + k * 17);
      const px = p.getX(i) * s + x, py = p.getY(i) * s * 0.9 + y, pz = p.getZ(i) * s + z;
      p.setXYZ(i, px, py, pz);
      // light the crown half as one mass, half clump by clump
      const l = Math.hypot(px, py - 3.4, pz) || 1, nx = px / l + n.getX(i), ny = (py - 3.4) / l + n.getY(i), nz = pz / l + n.getZ(i), m = Math.hypot(nx, ny, nz) || 1;
      n.setXYZ(i, nx / m, ny / m, nz / m);
    }
    return g;
  });
  return { trunk, crown: mergeGeometries(parts) };
}

/** { trunk, crown } for a palm about 7.5 m tall, leaning a little. */
export function palmGeometry(far = false) {
  const lean = (y) => 0.012 * y * y, H = 7.2;
  const trunk = new THREE.CylinderGeometry(0.14, 0.27, H, far ? 5 : 9, far ? 3 : 8).translate(0, H / 2, 0);
  const tp = trunk.attributes.position;
  for (let k = 0; k < tp.count; k++) { const y = tp.getY(k); tp.setX(k, tp.getX(k) + lean(y)); }
  trunk.computeVertexNormals();
  const N = far ? 7 : 11, S = far ? 3 : 7, pos = [], nor = [], uv = [], idx = [];
  for (let f = 0; f < N; f++) {
    const a = (f / N) * Math.PI * 2 + hash(f) * 0.4, up = 0.25 + 0.55 * hash(f + 9), len = 3 + hash(f + 3) * 0.9, base = pos.length / 3;
    for (let i = 0; i <= S; i++) {
      const t = i / S, d = t * len, y = H + up * d - 0.24 * d * d, w = 0.5 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) + 0.05, droop = 0.42 * w;
      for (const s of [-1, 0, 1]) {
        pos.push(lean(H) + Math.cos(a) * d - Math.sin(a) * w * s, y - droop * Math.abs(s), Math.sin(a) * d + Math.cos(a) * w * s);
        const nx = Math.cos(a) * (0.48 * d - up) * 0.6 - Math.sin(a) * s * 0.4, nz = Math.sin(a) * (0.48 * d - up) * 0.6 + Math.cos(a) * s * 0.4, l = Math.hypot(nx, 1, nz);
        nor.push(nx / l, 1 / l, nz / l);
        uv.push(s, t + f * 2);
      }
      if (i) for (const o of [0, 1]) { const q = base + i * 3 + o, p = q - 3; idx.push(p, p + 1, q + 1, p, q + 1, q); }
    }
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  crown.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  crown.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  crown.setIndex(idx);
  return { trunk, crown };
}

const VARY = 'varying vec3 vLeafP, vLeafN; varying vec2 vLeafUv; varying float vLeafId;';

/** kind: 'leaf' (round crowns), 'frond' (palms) or 'bark'. Tinted per instance. */
export function foliageMaterial(kind, { rings = false, ...opts } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side: kind === 'frond' ? THREE.DoubleSide : THREE.FrontSide, ...opts });
  m.onBeforeCompile = (sh) => {
    applyWorldLight(sh);
    Object.assign(sh.uniforms, SURF_UNIFORMS);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VARY}`).replace('#include <project_vertex>', `#include <project_vertex>
      vLeafP = position; vLeafN = normalize(normal); vLeafUv = uv; vLeafId = 0.0;
      #ifdef USE_INSTANCING
        vLeafId = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);
      #endif`);
    const common = `#include <dithering_pars_fragment>\n${VARY}\n${SURF_GLSL}`;
    const tone = {
      leaf: `
        vec3 w = abs(vLeafN); w /= w.x + w.y + w.z;
        vec2 q = w.y > max(w.x, w.z) ? vLeafP.xz : w.x > w.z ? vLeafP.zy : vLeafP.xy;
        vec4 a = texture(uSurfA, vec3(q / 0.95 + vLeafId, ${SURF.gravel}.0)); vec4 b = texture(uSurfB, vec3(q / 0.95 + vLeafId, ${SURF.gravel}.0));
        float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
        if (length(vViewPosition) < 140.0 && b.b < 0.86 - 2.4 * facing) discard; // gaps between leaves at the edge
        leafN = (b.rg * 2.0 - 1.0) * 0.9; leafAO = (0.35 + 0.65 * b.b) * (0.62 + 0.38 * smoothstep(2.3, 4.6, vLeafP.y));
        diffuseColor.rgb *= (0.75 + 0.9 * a.r) * mix(vec3(1.0), vec3(1.25, 1.02, 0.6), 0.6 * vLeafId * a.g) * leafAO;`,
      frond: `
        float t = fract(vLeafUv.y * 0.5) * 2.0, s = abs(vLeafUv.x), k = fwidth(t) * 30.0;
        float comb = abs(fract(t * 30.0 - s * 1.6) - 0.5) * 2.0;
        if (k < 0.7 && s > 0.12 && comb > 1.25 - 0.75 * s) discard; // leaflets
        leafN = vec2(0.0); leafAO = 0.62 + 0.38 * s;
        diffuseColor.rgb *= (0.8 + 0.35 * (1.0 - comb)) * mix(vec3(1.0), vec3(1.5, 1.1, 0.5), smoothstep(0.75, 1.05, t) * 0.7 + 0.25 * vLeafId) * leafAO;`,
      bark: `
        float an = atan(vLeafP.z, vLeafP.x) / 6.2832, ring = ${rings ? '0.5 + 0.5 * sin(vLeafP.y * 26.0)' : '1.0'};
        vec4 a = texture(uSurfA, vec3(vLeafP.y / 1.6, an * 2.0, ${SURF.wood}.0));
        leafN = (texture(uSurfB, vec3(vLeafP.y / 1.6, an * 2.0, ${SURF.wood}.0)).gr * 2.0 - 1.0); leafAO = 0.6 + 0.4 * ring;
        diffuseColor.rgb *= a.rgb * 2.0 * leafAO;`,
    }[kind];
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <dithering_pars_fragment>', common)
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec2 leafN; float leafAO = 1.0; {${tone}}`)
      .replace('#include <normal_fragment_maps>', kind === 'frond' ? '' : 'normal = normalize(normal + (viewMatrix * vec4(leafN.x, leafN.y, leafN.x * 0.5, 0.0)).xyz * 0.6);')
      // light through the leaves
      .replace('#include <emissivemap_fragment>', kind === 'bark' ? '' : 'float leafT = max(0.0, dot(normalize(cameraPosition - vGfxW), -uSunDir)); totalEmissiveRadiance += diffuseColor.rgb * vec3(1.1, 1.3, 0.4) * uFogCol * (0.10 + 0.5 * leafT * leafT);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= leafAO; reflectedLight.indirectSpecular *= leafAO * 0.5;');
  };
  m.customProgramCacheKey = () => `foliage-${kind}${rings ? 'r' : ''}`;
  return m;
}
