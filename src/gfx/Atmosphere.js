import * as THREE from 'three';
import { SKY_ORDER } from './DrawOrder.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { setGlow } from './Glow.js';
import { GFX, HAZE_GLSL } from './WorldLight.js';

/**
 * Sky, sun and time of day. One directional light is the sun by day and the moon by night; the sky dome is a
 * shader (gradient, sun or moon disc, stars, drifting clouds) and is also rendered into the environment map that
 * lights the shadows and shows in paint, windows and wet roads. The map keeps one texture for the whole run, so
 * materials can hold on to it (this.envMap) and it is redrawn only when the light has changed enough to notice.
 */

/** Clock hours for the fixed settings; 'cycle' runs on its own. */
export const TIMES = { day: 13, sunset: 18.55, night: 22.5 };
const START_HOUR = 16.9;
const HOUR_SECONDS = 75; // real seconds per game hour: a whole day takes 30 minutes
const CITY_EDGE = 380;
const RISE = 6.2, SET = 19.2;

// Looks by the sun's height in degrees. Sky colours are sRGB, scaled by `sky`; `sun` is the light's strength.
const KEYS = [
  { e: -18, top: 0x070c1e, mid: 0x0e1733, hor: 0x232c4c, gnd: 0x0c0f18, sky: 0.7, col: 0xa9c0ee, sun: 0.5, glow: 0.0, cloud: 0x1c2540, exp: 2.3 },
  { e: -7, top: 0x101c44, mid: 0x3b3a6a, hor: 0x9a5a5c, gnd: 0x1a1a24, sky: 0.8, col: 0xa9c0ee, sun: 0.12, glow: 0.3, cloud: 0x6a4668, exp: 1.9 },
  { e: 0, top: 0x2e4678, mid: 0x9c8088, hor: 0xffa066, gnd: 0x4a3a3a, sky: 1.0, col: 0xff8a48, sun: 1.4, glow: 0.9, cloud: 0xffa48a, exp: 1.45 },
  { e: 7, top: 0x3c629a, mid: 0xb0a6a8, hor: 0xffc692, gnd: 0x6a5a50, sky: 1.12, col: 0xffa860, sun: 4.0, glow: 1.1, cloud: 0xffd6b0, exp: 1.15 },
  { e: 24, top: 0x2a66b4, mid: 0x7faadb, hor: 0xd3deea, gnd: 0x6f6b64, sky: 1.05, col: 0xffe6c6, sun: 4.6, glow: 0.5, cloud: 0xffffff, exp: 0.95 },
  { e: 60, top: 0x205cb0, mid: 0x659fe0, hor: 0xc6dbef, gnd: 0x74716a, sky: 1.1, col: 0xfff5e6, sun: 5.0, glow: 0.35, cloud: 0xffffff, exp: 0.92 },
];
const COLS = ['top', 'mid', 'hor', 'gnd', 'cloud'];
for (const k of KEYS) for (const c of [...COLS, 'col']) { k[c] = new THREE.Color(k[c]); if (c !== 'col') k[c].multiplyScalar(k.sky); }

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Direction to the sun at a clock hour (it sets in the south-west, over the sea). */
export function sunDirection(hour, out = new THREE.Vector3()) {
  const a = ((hour - RISE) / (SET - RISE)) * Math.PI;
  return out.set(Math.cos(a), Math.sin(a) * 0.92, 0.42 + 0.25 * Math.sin(a)).normalize();
}

function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, gnd: { value: new THREE.Color() }, cloud: { value: new THREE.Color() },
      sunCol: { value: new THREE.Color() }, moonDir: { value: new THREE.Vector3(0, 1, 0) }, moon: { value: 0 }, disc: { value: 1 },
      uFogCol: GFX.uFogCol, uFogSun: GFX.uFogSun, uSunDir: GFX.uSunDir, uTime: GFX.uTime,
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.999999; }',
    fragmentShader: `uniform vec3 top, mid, gnd, cloud, sunCol, moonDir; uniform float moon, disc, uTime;
      varying vec3 vDir;
      ${HAZE_GLSL}
      float hash(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int k = 0; k < 5; k++){ v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 hz = hazeColor(d);
        vec3 c = h > 0.0 ? mix(mix(hz, mid, smoothstep(0.0, 0.2, h)), top, smoothstep(0.08, 0.75, h)) : mix(hz, gnd, smoothstep(0.0, 0.25, -h));
        float sd = max(0.0, dot(d, uSunDir));
        c += sunCol * (pow(sd, 60.0) * 0.10 + pow(sd, 8.0) * 0.05);
        if (moon > 0.01 && h > 0.0) {
          vec2 g = d.xz / (h + 0.35) * 170.0, id = floor(g);
          float s = hash(id), r = length(fract(g) - 0.5 - 0.35 * (vec2(hash(id + 7.1), hash(id + 3.7)) - 0.5));
          c += vec3(0.8, 0.88, 1.0) * step(0.988, s) * smoothstep(0.16, 0.02, r) * (0.3 + 60.0 * (s - 0.988)) * moon * smoothstep(0.02, 0.3, h);
          float md = dot(d, moonDir);
          c += vec3(0.75, 0.85, 1.0) * (smoothstep(0.99955, 0.9997, md) * 2.2 * disc * (0.75 + 0.25 * noise(d.xy * 90.0)) + pow(max(0.0, md), 180.0) * 0.12) * moon;
        }
        float clear = 1.0;
        if (h > 0.0) {
          vec2 uv = d.xz / (h + 0.14) * 1.25 + vec2(uTime * 0.0011, uTime * 0.0004);
          float n = fbm(uv + 3.1);
          float cl = smoothstep(0.47, 0.72, n) * smoothstep(0.01, 0.16, h);
          float thick = smoothstep(0.55, 0.85, n + 0.12 * (fbm(uv + uSunDir.xz * 0.12 + 3.1) - n));
          vec3 lit = cloud + sunCol * 0.05 + sunCol * pow(sd, 6.0) * 0.12;
          c = mix(c, mix(lit, mix(mid, cloud, 0.45) * 0.72, thick), cl * 0.85);
          clear = 1.0 - cl * 0.9;
        }
        c += sunCol * smoothstep(0.99985, 0.99993, sd) * 14.0 * disc * clear * smoothstep(-0.01, 0.01, h);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** What else shows in reflections besides the sky: a ring of plain building blocks and the dark street. */
function reflectionScene(sky) {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), sky));
  let s = 5;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const geos = [];
  for (let k = 0; k < 46; k++) {
    const a = (k / 46) * Math.PI * 2 + r() * 0.08, d = 80 + r() * 50, h = 6 + r() * r() * 46, w = 6 + r() * 8;
    const g = new THREE.BoxGeometry(w, h, w).translate(0, h / 2 - 2, 0).rotateY(-a).translate(Math.cos(a) * d, 0, Math.sin(a) * d);
    const c = new Float32Array(g.attributes.position.count * 3), tone = 0.35 + r() * 0.5;
    for (let i = 0; i < c.length; i += 3) { c[i] = tone; c[i + 1] = tone * (0.94 + r() * 0.02); c[i + 2] = tone * 0.88; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    geos.push(g);
  }
  const g0 = new THREE.CircleGeometry(400, 24).rotateX(-Math.PI / 2).translate(0, -2, 0);
  g0.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g0.attributes.position.count * 3).fill(0.24), 3));
  const mat = new THREE.ShaderMaterial({
    vertexColors: true,
    uniforms: { sunCol: sky.uniforms.sunCol, mid: sky.uniforms.mid, uSunDir: GFX.uSunDir, uNight: GFX.uNight, uFogCol: GFX.uFogCol },
    vertexShader: 'varying vec3 vC, vN, vP; void main(){ vC = color; vN = normal; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vC, vN, vP; uniform vec3 sunCol, mid, uSunDir, uFogCol; uniform float uNight;
      float h1(vec2 p){ return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
      void main(){
        vec3 n = normalize(vN);
        vec3 c = vC * (sunCol * 0.24 * max(0.0, dot(n, uSunDir)) + 0.55 * mix(uFogCol, mid, 0.5));
        if (n.y < 0.5) {
          vec2 q = vec2(dot(vP.xz, vec2(-n.z, n.x)), vP.y) / vec2(3.0, 3.2), id = floor(q), f = fract(q);
          float win = step(0.2, f.x) * step(0.25, f.y) * step(f.y, 0.85);
          c = mix(c, c * 0.45, win);
          c += win * step(0.6, h1(id + floor(vP.x * 0.02))) * vec3(1.0, 0.72, 0.4) * 0.55 * uNight;
        } else c += vec3(1.0, 0.75, 0.5) * 0.035 * uNight;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.userData.skyline = new THREE.Mesh(mergeGeometries(geos), mat);
  scene.add(scene.userData.skyline, new THREE.Mesh(g0, mat));
  return scene;
}

export class Atmosphere {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.mode = 'cycle';
    this.hour = START_HOUR;
    this.wetMode = 'auto';
    this.sunOffset = new THREE.Vector3(); // from the shadow target to the light
    this.shadowSpan = 85;

    const mat = skyMaterial();
    this.uniforms = mat.uniforms;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), mat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = SKY_ORDER; // last, and only where nothing else was drawn
    scene.fog = new THREE.Fog(0xffffff, 220, 1100);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x808080, 0.2); // a little bounce light, so nothing goes fully black
    const sun = (this.sun = new THREE.DirectionalLight(0xffffff, 4));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const S = this.shadowSpan;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 10, far: 520 });
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.05;
    sun.shadow.radius = 2.2;
    scene.add(this.sky, this.hemi, sun, sun.target);

    this.envScene = reflectionScene(mat);
    this.cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
    this.cubeCam = new THREE.CubeCamera(0.5, 900, this.cube);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envTarget = null;
    this.envKey = new THREE.Vector4(1e9);
    this.apply();
    this.renderEnvironment();
    scene.environment = this.envMap;
    scene.environmentIntensity = 1.35; // stands in for light bouncing between the buildings
  }

  get envMap() { return this.envTarget.texture; }

  /** 'cycle' (the day passes by itself), 'day', 'sunset' or 'night'. */
  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    if (TIMES[mode] !== undefined) this.hour = TIMES[mode];
    this.apply();
    this.renderEnvironment();
  }

  setTime(hour) {
    this.hour = ((hour % 24) + 24) % 24;
    this.apply();
    this.renderEnvironment();
  }

  /** 'auto' (dew-damp at night and dawn), 'dry' or 'wet'. Looks only: the grip never changes. */
  setWetness(mode) {
    this.wetMode = mode;
    this.apply();
  }

  /** Work out every colour and strength for the current hour. */
  apply() {
    const dir = sunDirection(this.hour, (this._dir ||= new THREE.Vector3()));
    const el = THREE.MathUtils.radToDeg(Math.asin(dir.y));
    let i = 0;
    while (i < KEYS.length - 2 && el > KEYS[i + 1].e) i++;
    const a = KEYS[i], b = KEYS[i + 1], t = Math.min(1, Math.max(0, (el - a.e) / (b.e - a.e)));
    const u = this.uniforms, mix = (k) => a[k] + (b[k] - a[k]) * t;
    u.top.value.lerpColors(a.top, b.top, t);
    u.mid.value.lerpColors(a.mid, b.mid, t);
    u.gnd.value.lerpColors(a.gnd, b.gnd, t);
    u.cloud.value.lerpColors(a.cloud, b.cloud, t);
    GFX.uFogCol.value.lerpColors(a.hor, b.hor, t);
    // The light: the sun until it is just under the horizon, then the moon (each fades out before the switch).
    const moon = el < -4.5;
    const fade = moon ? smooth(-4.5, -9, el) : smooth(-3.5, 2, el);
    const key = moon ? KEYS[0] : null;
    this.sun.color.copy(moon ? key.col : this._c || (this._c = new THREE.Color()));
    if (!moon) this.sun.color.lerpColors(el < 0 ? KEYS[2].col : a.col, b.col, el < 0 ? 0 : t);
    this.sun.intensity = moon ? key.sun * fade : Math.max(0.05, el < 0 ? KEYS[2].sun : mix('sun')) * fade;
    const m = u.moonDir.value.set(0.45, 0.62, 0.35).normalize();
    GFX.uSunDir.value.copy(dir);
    u.moon.value = smooth(-3, -10, el);
    const glow = mix('glow') * smooth(-10, 0, el);
    u.sunCol.value.copy(moon ? KEYS[2].col : this.sun.color).multiplyScalar(moon ? glow : 1 + this.sun.intensity * 0.55 * fade);
    GFX.uFogSun.value.copy(moon ? KEYS[2].col : this.sun.color).multiplyScalar(glow * 0.55);
    // Keep the shadows a sensible length when the sun is on the horizon.
    const L = (this._light ||= new THREE.Vector3()).copy(moon ? m : dir);
    L.y = Math.max(L.y, 0.2);
    this.sunOffset.copy(L.normalize()).multiplyScalar(300);
    this.hemi.color.copy(u.mid.value);
    this.hemi.groundColor.copy(u.gnd.value);
    this.hemi.intensity = 0.5;
    this.exposure = mix('exp');
    this.renderer.toneMappingExposure = this.exposure;
    GFX.uNight.value = smooth(5, -4, el);
    GFX.uLampOn.value = GFX.uNight.value * 2.9;
    setGlow(GFX.uNight.value);
    GFX.uWet.value = this.wetMode === 'wet' ? 1 : this.wetMode === 'dry' ? 0 : 0.32 * smooth(4, -8, el);
    this.scene.fog.color.setRGB(...displayColor(GFX.uFogCol.value, this.exposure), THREE.LinearSRGBColorSpace);
    this.elevation = el;
  }

  /** Redraw the reflections for the current light (a few milliseconds; done rarely). */
  renderEnvironment() {
    const r = this.renderer, u = this.uniforms;
    const rt = r.getRenderTarget(), auto = r.shadowMap.autoUpdate;
    u.disc.value = 0; // the sun itself is the directional light
    r.shadowMap.autoUpdate = false;
    this.cubeCam.update(r, this.envScene);
    this.envTarget = this.pmrem.fromCubemap(this.cube.texture, this.envTarget);
    u.disc.value = 1;
    r.shadowMap.autoUpdate = auto;
    r.setRenderTarget(rt);
    this.envKey.set(GFX.uFogCol.value.r, u.mid.value.g, u.top.value.b, this.sun.intensity);
  }

  /** Per frame. focus: what the player is looking at (the car); running: false freezes the clock. */
  update(dt, camera, focus, running = true) {
    // Out of town there are no buildings to mirror (with some slack, so driving along the edge doesn't flip it).
    const sky = this.envScene.userData.skyline, out = Math.max(Math.abs(focus.x), Math.abs(focus.z));
    if (out > CITY_EDGE + (sky.visible ? 40 : 10) === sky.visible) { sky.visible = !sky.visible; this.renderEnvironment(); }
    if (running) {
      GFX.uTime.value += dt;
      if (this.mode === 'cycle') {
        this.hour = (this.hour + dt / HOUR_SECONDS) % 24;
        this.apply();
        const k = this.envKey, u = this.uniforms;
        const moved = Math.abs(GFX.uFogCol.value.r - k.x) + Math.abs(u.mid.value.g - k.y) + Math.abs(u.top.value.b - k.z) + 0.1 * Math.abs(this.sun.intensity - k.w);
        if (moved > 0.08) this.renderEnvironment();
      }
    }
    this.sky.position.copy(camera.position); // the sky dome follows the camera, so it also works far from the city
    // The shadow box sits ahead of the camera and moves in whole shadow texels, so edges don't crawl.
    const S = this.shadowSpan, sun = this.sun, texel = (2 * S) / sun.shadow.mapSize.x;
    const f = (this._f ||= new THREE.Vector3()), t = sun.target.position;
    camera.getWorldDirection(f);
    f.y = 0;
    if (f.lengthSq() > 1e-4) f.normalize();
    t.copy(focus).addScaledVector(f, S * 0.55);
    const z = (this._z ||= new THREE.Vector3()).copy(this.sunOffset).normalize();
    const x = (this._x ||= new THREE.Vector3()).set(0, 1, 0).cross(z).normalize(), y = (this._y ||= new THREE.Vector3()).copy(z).cross(x);
    const px = t.dot(x), py = t.dot(y);
    t.addScaledVector(x, Math.round(px / texel) * texel - px).addScaledVector(y, Math.round(py / texel) * texel - py);
    sun.position.copy(t).add(this.sunOffset);
  }
}

/** The haze colour as it ends up on screen, for materials that mix fog in after tone mapping (signs, particles). */
function displayColor(c, exposure) {
  // the same curve as three's NeutralToneMapping
  let v = [c.r * exposure, c.g * exposure, c.b * exposure];
  const lo = Math.min(...v), off = lo < 0.08 ? lo - 6.25 * lo * lo : 0.04;
  v = v.map((x) => x - off);
  const peak = Math.max(...v);
  if (peak < 0.76) return v;
  const d = 0.24, q = 1 - (d * d) / (peak + d - 0.76), g = 1 - 1 / (0.15 * (peak - q) + 1);
  return v.map((x) => ((x * q) / peak) * (1 - g) + q * g);
}
