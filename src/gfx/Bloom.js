import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { GFX } from './WorldLight.js';

/**
 * Bloom for the brightest things only: lamp heads, neon tubes, head and tail lights. At night the frame is drawn
 * into an off-screen picture with exactly the colours it would have on screen; opaque materials also note in its
 * alpha channel how far their light is above GLARE (see WorldLight.js). Only those pixels are blurred, in a few
 * ever smaller copies, and laid over the picture. Everything else is left untouched. By day the frame goes
 * straight to the screen.
 */
const LEVELS = 5;
const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export const pass = (fragmentShader, uniforms, o = {}) => new THREE.ShaderMaterial({
  uniforms: { tMap: { value: null }, uPx: { value: new THREE.Vector2() }, ...uniforms }, vertexShader,
  fragmentShader: `varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx;\n${fragmentShader}`, depthTest: false, depthWrite: false, toneMapped: false, ...o,
});

export class Bloom {
  constructor(renderer) {
    this.renderer = renderer;
    this.strength = 1.1;
    this.frame = new THREE.WebGLRenderTarget(4, 4, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    this.frame.texture.internalFormat = 'RGBA8'; // the same for the anti-aliased buffer and the texture, or the copy between them fails
    this.frame.isXRRenderTarget = true; // three then draws into it with the screen's tone mapping and colours
    const small = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.levels = Array.from({ length: LEVELS }, small);
    this.pick = pass(`uniform float uLinear;
      vec3 glare(vec2 o) { vec4 c = texture2D(tMap, vUv + o * uPx); vec3 g = c.rgb * c.rgb;
        if (uLinear > 0.5) { g = max(c.rgb, 0.0); g /= 1.0 + 0.8 * max(g.r, max(g.g, g.b)); g *= 1.25; c.a = 1.0 - c.a; } // light from Film.js
        float lo = min(g.r, min(g.g, g.b)), hi = max(g.r, max(g.g, g.b)); // coloured light glows in its pure colour
        return (g - 0.85 * lo * (1.0 - lo / max(hi, 1e-4))) * (1.0 - min(c.a, 1.0)); }
      void main() { gl_FragColor = vec4(0.25 * (glare(vec2(-0.5)) + glare(vec2(0.5)) + glare(vec2(0.5, -0.5)) + glare(vec2(-0.5, 0.5))), 1.0); }`, { uLinear: { value: 0 } });
    this.down = pass(`void main() { vec3 c = 0.5 * texture2D(tMap, vUv).rgb;
      for (int k = 0; k < 4; k++) c += 0.125 * texture2D(tMap, vUv + (vec2(k & 1, k >> 1) * 2.0 - 1.0) * uPx).rgb;
      gl_FragColor = vec4(c, 1.0); }`);
    this.up = pass(`void main() { vec3 c = 0.25 * texture2D(tMap, vUv).rgb;
      for (int k = 0; k < 4; k++) { vec2 d = (vec2(k & 1, k >> 1) * 2.0 - 1.0) * uPx, e = k < 2 ? vec2(k == 0 ? 1.0 : -1.0, 0.0) * uPx : vec2(0.0, k == 2 ? 1.0 : -1.0) * uPx;
        c += 0.0625 * texture2D(tMap, vUv + d).rgb + 0.125 * texture2D(tMap, vUv + e).rgb; }
      gl_FragColor = vec4(c, 1.0); }`, {}, { blending: THREE.AdditiveBlending, transparent: true });
    this.final = pass(`uniform sampler2D tGlow; uniform float uStrength;
      void main() { vec3 c = texture2D(tMap, vUv).rgb, g = texture2D(tGlow, vUv).rgb * uStrength; g = sqrt(g / (1.0 + max(g.r, max(g.g, g.b))));
        gl_FragColor = vec4(c + (1.0 - c) * g, 1.0); }`, { tGlow: { value: null }, uStrength: { value: 1 } });
    this.quad = new FullScreenQuad(this.pick);
    this.size = new THREE.Vector2();
    this.enabled = true; // the "Glow around lights" setting
    this.on = false;
  }

  /** A picture without glow (garage, photos), smoothed like the others: the canvas itself has no anti-aliasing. */
  plain(scene, camera) {
    const keep = this.enabled;
    this.enabled = false;
    this.render(scene, camera);
    this.enabled = keep;
  }

  render(scene, camera) {
    const r = this.renderer, night = GFX.uNight.value;
    this.on = this.enabled && night > 0.02;
    r.getDrawingBufferSize(this.size);
    const { x: w, y: h } = this.size;
    if (this.frame.width !== w || this.frame.height !== h) this.frame.setSize(w, h);
    GFX.uGlare.value = this.on ? r.toneMappingExposure : 0;
    r.setRenderTarget(this.frame);
    r.render(scene, camera);
    GFX.uGlare.value = 0;
    const count = r.info.autoReset, clear = r.autoClear;
    r.info.autoReset = false; // the figures stay those of the scene, plus these few passes
    r.autoClear = false;
    if (this.on) {
      this.times?.mark('Glow around lights');
      this.final.uniforms.tGlow.value = this.pyramid(this.frame);
    }
    this.final.uniforms.uStrength.value = this.on ? this.strength * night : 0;
    this.draw(this.final, this.frame, null);
    r.info.autoReset = count;
    r.autoClear = clear;
  }

  /** The glow of a picture, as a texture. linear: light with the glare in alpha (Film.js) instead of screen colours. */
  pyramid(from, linear = false) {
    const L = this.levels, w = from.width >> 1, h = from.height >> 1;
    if (L[0].width !== Math.max(2, w) || L[0].height !== Math.max(2, h)) L.forEach((t, i) => t.setSize(Math.max(2, w >> i), Math.max(2, h >> i)));
    this.pick.uniforms.uLinear.value = linear ? 1 : 0;
    this.draw(this.pick, from, L[0]);
    for (let i = 1; i < LEVELS; i++) this.draw(this.down, L[i - 1], L[i]);
    for (let i = LEVELS - 1; i > 0; i--) this.draw(this.up, L[i], L[i - 1]);
    return L[0].texture;
  }

  draw(material, from, to) {
    material.uniforms.tMap.value = from.texture;
    material.uniforms.uPx.value.set(1 / from.width, 1 / from.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }
}
