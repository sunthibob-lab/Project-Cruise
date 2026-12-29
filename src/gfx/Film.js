import * as THREE from 'three';
import { pass } from './Bloom.js';
import { Velocity } from './Velocity.js';
import { GFX } from './WorldLight.js';
import { FrameTimes } from './FrameTimes.js';

/**
 * The film finish, the last thing done to the picture:
 *  1. motion blur. Playing: each pixel is smeared along the velocity buffer (Velocity.js). Recording: every video
 *     frame is the average of several pictures taken while the shutter is open (expose(), src/core/Recorder.js), and
 *     the velocity buffer only fills the small gaps between them. The player's car is never smeared;
 *  2. the glow of Bloom.js, and thin horizontal streaks on the brightest lamps;
 *  3. a filmic tone curve (deep blacks, soft highlights), warm highlights, slightly cool shadows;
 *  4. a light vignette and fine grain.
 * Works in linear light with lamps brighter than white, so a lamp smears into a bright line and not a grey one.
 * With "Film look" and "Motion blur" both off the frame goes through Bloom.js alone, as before.
 */
export const SHUTTER = 1 / 60; // seconds: half of a 30 fps video frame, the classic 180 degree shutter
const SHARP = 0.75, SHORT = 6; // pixels of movement: below the first a pixel is left alone, below the second four samples do

const LINEAR = /* glsl */`
uniform float uFilm;
// The scene picture as light: alpha holds how much a lamp glares (WorldLight.js), those become brighter than white.
vec4 light(vec4 c) {
  vec3 l = c.rgb * (c.rgb * (c.rgb * 0.305306011 + 0.682171111) + 0.012522878);
  float glare = 1.0 - min(c.a, 1.0);
  return vec4(l * (1.0 + uFilm * (0.5 * smoothstep(0.75, 1.0, max(c.r, max(c.g, c.b))) + 4.0 * glare)), glare);
}`;

export class Film {
  constructor(renderer, bloom) {
    this.renderer = renderer;
    this.bloom = bloom;
    this.velocity = new Velocity(renderer);
    this.times = bloom.times = new FrameTimes(renderer);
    this.look = true; // "Film look"
    this.blur = true; // "Motion blur"
    const half = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.frame = half({ samples: 4, colorSpace: THREE.SRGBColorSpace, depthBuffer: true });
    this.frame.texture.internalFormat = 'RGBA16F'; // see Bloom.js; 16 bits, so the dark night sky shows no bands
    this.frame.isXRRenderTarget = true;
    this.frame.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.linear = half();
    this.smeared = half();
    this.sum = half();
    this.streaks = [half(), half()];

    const film = (this.filmOn = { value: 1 });
    // A smear is made in two steps of four samples: first over a quarter of its length, then four of those side by
    // side. That is as smooth as sixteen samples. at: the colour of a sample; part: share of the smear this step covers.
    const SMEAR = (at, part) => `
      uniform sampler2D tVel;
      vec4 smear(vec4 c, vec4 v, float len, float j) {
        float n = 0.02; c *= n;
        for (int i = 0; i < 4; i++) {
          float t = ((float(i) + j) * 0.25 - 0.5) * ${part};
          vec2 uv = vUv + v.xy * t;
          vec4 o = texture2D(tVel, uv);
          // Not the player's car, and nothing in front that itself moves too little to reach this pixel.
          float w = o.z > 0.0 ? 0.0 : o.w < v.w * 0.95 ? clamp(length(o.xy / uPx) / (2.0 * abs(t) * len + 0.5), 0.0, 1.0) : 1.0;
          c += w * ${at}; n += w;
        }
        return c / n;
      }`;
    this.smear = pass(`${LINEAR}${SMEAR('light(texture2D(tMap, uv))', '0.25')}
      uniform float uSeed;
      void main() {
        vec4 c = light(texture2D(tMap, vUv)); gl_FragColor = c;
        vec4 v = texture2D(tVel, vUv);
        float len = length(v.xy / uPx);
        if (v.z > 0.01 || len < ${SHORT.toFixed(1)}) return;
        gl_FragColor = smear(c, v, len, fract(52.9829189 * fract(dot(gl_FragCoord.xy + uSeed * 5.588, vec2(0.06711056, 0.00583715)))));
      }`, { uFilm: film, tVel: { value: this.velocity.target.texture }, uSeed: { value: 0 } });
    this.motion = pass(`${SMEAR('texture2D(tMap, uv)', '1.0')}
      void main() {
        vec4 c = texture2D(tMap, vUv); gl_FragColor = c;
        vec4 v = texture2D(tVel, vUv);
        float len = length(v.xy / uPx);
        if (v.z > 0.01 || len < ${SHARP.toFixed(2)}) return;
        // the edge of the car, one pixel wide, stays as it was drawn
        if (max(max(texture2D(tVel, vUv + vec2(uPx.x, 0.0)).z, texture2D(tVel, vUv - vec2(uPx.x, 0.0)).z), max(texture2D(tVel, vUv + vec2(0.0, uPx.y)).z, texture2D(tVel, vUv - vec2(0.0, uPx.y)).z)) > 0.01) return;
        gl_FragColor = smear(c, v, len, 0.5);
      }`, { tVel: { value: this.velocity.target.texture } });
    this.lit = pass(`${LINEAR} void main() { gl_FragColor = light(texture2D(tMap, vUv)); }`, { uFilm: film });
    this.add = pass('uniform float uWeight; void main() { gl_FragColor = texture2D(tMap, vUv) * uWeight; }', { uWeight: { value: 1 } },
      { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, transparent: true });
    this.streakPick = pass(`void main() { vec3 s = vec3(0.0);
        for (int k = 0; k < 4; k++) { vec4 c = texture2D(tMap, vUv + vec2(float(k) - 1.5, 0.0) * uPx); s += min(c.rgb, 6.0) * smoothstep(0.6, 1.0, c.a); }
        gl_FragColor = vec4(s * 0.25, 1.0); }`);
    this.streakBlur = pass(`uniform float uStep; void main() { vec3 s = vec3(0.0); float n = 0.0;
        for (int k = -3; k <= 3; k++) { float w = exp(-0.7 * abs(float(k))); s += w * texture2D(tMap, vUv + vec2(float(k) * uStep, 0.0)).rgb; n += w; }
        gl_FragColor = vec4(s / n, 1.0); }`, { uStep: { value: 0 } });
    this.grade = pass(`uniform sampler2D tGlow, tStreak; uniform float uFilm, uGlow, uStreak, uSeed, uAspect, uGrain;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      vec3 curve(vec3 x) {
        x = 0.18 * pow(x * 1.2 / 0.18, vec3(1.05));                // a little more contrast round mid grey
        x = x * x / (x + 0.0014);                                    // toe: real blacks
        return mix(x, 0.55 + 0.45 * (1.0 - exp((0.55 - x) / 0.45)), step(0.55, x)); // shoulder: highlights roll off
      }
      void main() {
        vec3 c = texture2D(tMap, vUv).rgb + texture2D(tGlow, vUv).rgb * uGlow;
        if (uFilm > 0.5) {
          c += texture2D(tStreak, vUv).rgb * vec3(0.78, 0.9, 1.12) * uStreak;
          vec2 d = (vUv - 0.5) * vec2(min(uAspect, 1.9) / 1.6, 1.0);
          c *= 1.0 - 0.36 * smoothstep(0.12, 0.75, dot(d, d) * 1.35); // vignette, before the curve like a lens
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(curve(c), c * curve(vec3(l)) / max(l, 1e-5), 0.5);   // partly by brightness alone: colours stay themselves
          l = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
          c *= mix(vec3(0.90, 0.985, 1.12), vec3(1.0), smoothstep(0.0, 0.16, l)); // cool shadows
          c *= mix(vec3(1.0), vec3(1.06, 0.99, 0.87), smoothstep(0.25, 0.9, l));   // warm highlights
        }
        c = clamp(c, 0.0, 1.0);
        c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        if (uFilm > 0.5) {
          vec2 g = floor(gl_FragCoord.xy / uGrain) + uSeed * vec2(17.0, 59.0);
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          c += (hash(g) + hash(g + 71.7) - 1.0) * 0.034 * smoothstep(0.0, 0.12, l) * (1.0 - 0.65 * l);
        }
        gl_FragColor = vec4(c, 1.0);
      }`, { uFilm: film, tGlow: { value: null }, tStreak: { value: this.streaks[0].texture }, uGlow: { value: 0 }, uStreak: { value: 0 }, uSeed: { value: 0 }, uAspect: { value: 1 }, uGrain: { value: 1 } });
    this.draw = (material, from, to) => bloom.draw(material, from, to);
    this.size = new THREE.Vector2();
    this.seed = 0;
  }

  /** The camera and cars of this game frame, drawn or not (see Velocity.track). */
  track(camera, cars, alpha, dt) { this.velocity.track(camera, cars, alpha, dt); }

  /** One picture to the screen. car: the player's CarVisual, kept sharp. */
  render(scene, camera, car, firstPerson) {
    const moving = this.blur && this.velocity.moving;
    this.times.begin();
    if (!this.look && !moving) { this.bloom.render(scene, camera); this.times.end(); return; }
    this.quietly(() => {
      this.shoot(scene, camera, car, firstPerson, moving ? SHUTTER : 0);
      this.finish(this.linear, camera);
    });
    this.times.end();
  }

  /** Recording: picture `i` of `n` taken with the shutter open. The last one puts the finished frame on the screen. */
  expose(scene, camera, car, firstPerson, i, n) {
    this.quietly(() => {
      this.shoot(scene, camera, car, firstPerson, this.velocity.moving ? SHUTTER / n : 0);
      this.add.blending = i ? THREE.CustomBlending : THREE.NoBlending; // the first replaces the frame before
      this.add.uniforms.uWeight.value = 1 / n;
      this.draw(this.add, this.linear, this.sum);
      if (i === n - 1) this.finish(this.sum, camera);
    });
  }

  /** The passes add to the figures of the scene, and clear nothing by themselves. */
  quietly(fn) {
    const r = this.renderer, count = r.info.autoReset, clear = r.autoClear;
    r.info.reset();
    r.info.autoReset = r.autoClear = false;
    try { fn(); } finally {
      r.setRenderTarget(null);
      r.info.autoReset = count;
      r.autoClear = clear;
    }
  }

  /** Scene -> this.linear: light, blurred over `shutter` seconds. */
  shoot(scene, camera, car, firstPerson, shutter) {
    const r = this.renderer, { x: w, y: h } = r.getDrawingBufferSize(this.size);
    if (this.frame.width !== w || this.frame.height !== h) {
      for (const t of [this.frame, this.linear, this.smeared, this.sum]) t.setSize(w, h);
      for (const t of this.streaks) t.setSize(Math.max(2, w >> 2), Math.max(2, Math.min(h, 900)));
    }
    const lamps = GFX.uNight.value > 0.02;
    this.filmOn.value = this.look ? 1 : 0;
    GFX.uGlare.value = lamps ? r.toneMappingExposure : 0;
    r.setRenderTarget(this.frame);
    r.clear();
    r.render(scene, camera);
    GFX.uGlare.value = 0;
    this.times.mark('Motion blur');
    this.seed = (this.seed + (this.velocity.dt > 0 ? 1 : 0)) % 64; // a paused picture holds still
    if (!shutter) { this.draw(this.lit, this.frame, this.linear); return; }
    this.velocity.render(this.draw, this.frame, camera, shutter, car, firstPerson);
    this.smear.uniforms.uSeed.value = this.seed;
    this.draw(this.smear, this.frame, this.smeared);
    this.draw(this.motion, this.smeared, this.linear);
  }

  /** Light -> screen: glow, streaks, tone curve, vignette, grain. */
  finish(from, camera) {
    const u = this.grade.uniforms, night = GFX.uNight.value, lamps = night > 0.02;
    this.bloom.on = this.bloom.enabled && lamps;
    if (this.bloom.on) this.times.mark('Glow around lights');
    u.uGlow.value = this.bloom.on ? this.bloom.strength * night : 0;
    u.tGlow.value = this.bloom.on ? this.bloom.pyramid(from, true) : from.texture;
    u.uStreak.value = this.look && lamps ? this.streak * night : 0;
    if (u.uStreak.value) {
      const [a, b] = this.streaks;
      this.times.mark('Light streaks');
      this.draw(this.streakPick, from, a);
      [0.002, 0.007, 0.022].forEach((step, i) => {
        this.streakBlur.uniforms.uStep.value = step;
        this.draw(this.streakBlur, i % 2 ? b : a, i % 2 ? a : b);
      });
      u.tStreak.value = b.texture;
    }
    this.times.mark('Tone curve, vignette and grain');
    u.uSeed.value = this.seed;
    u.uAspect.value = camera.aspect;
    u.uGrain.value = Math.max(1, Math.round(from.height / 1080));
    this.draw(this.grade, from, null);
  }
}
Film.prototype.streak = 1.3; // strength of the streaks
