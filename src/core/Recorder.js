import * as THREE from 'three';
import { SHUTTER } from '../gfx/Film.js';
import { webm } from './WebM.js';

/**
 * Films a clip of the drive. Every video frame is SAMPLES pictures taken one after the other while the shutter is
 * open, averaged (Film.expose), then the game runs on for the time the shutter is closed. The game waits for the
 * pictures, so on a slower machine you drive in slow motion while filming; the clip itself plays at the right speed.
 * While the shutter is open the camera is fixed to the car, so only the street moves in the picture.
 * No sound, no HUD. Opening the pause menu ends the clip and saves it.
 */
export const FPS = 30, SAMPLES = 8;
const MAX_SECONDS = 60;
const CODECS = [['vp09.00.51.08', 'V_VP9'], ['vp8', 'V_VP8']];

export class Recorder {
  /** badge: the REC button over the game; onEnd(clip or null, message). */
  constructor(game, badge, onEnd) {
    this.game = game;
    this.badge = badge;
    this.onEnd = onEnd;
    this.active = false;
    this.samples = SAMPLES;
    this.shot = null; // { open, i, n } while a picture is taken
    this.last = null; // the last clip: { blob, name, frames, width, height, seconds }
    this._toCar = new THREE.Matrix4();
    this._car = new THREE.Matrix4();
    this._pos = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._one = new THREE.Vector3(1, 1, 1);
    badge.onclick = () => this.stop();
  }

  static get supported() { return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'; }

  async start() {
    if (this.active || !Recorder.supported) return false;
    const src = this.game.renderer.domElement, width = src.width & ~1, height = src.height & ~1;
    let config = null;
    for (const [codec, id] of CODECS) {
      const c = { codec, width, height, framerate: FPS, bitrate: Math.min(40e6, Math.max(6e6, width * height * FPS * 0.2)) };
      if ((await VideoEncoder.isConfigSupported(c).catch(() => null))?.supported) { config = c; this.codec = id; break; }
    }
    if (!config) return false;
    this.frames = [];
    this.count = 0;
    this.due = 0;
    this.width = width; this.height = height;
    this.encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        this.frames.push({ data, ms: chunk.timestamp / 1000, key: chunk.type === 'key' });
      },
      error: (e) => { this.failed = e.message; this.stop(); },
    });
    this.failed = '';
    this.encoder.configure(config);
    this.active = true;
    this.badge.hidden = false;
    this.label();
    return true;
  }

  label() {
    const s = Math.floor(this.count / FPS);
    this.badge.firstElementChild.textContent = `REC ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /** One video frame, if the encoder keeps up and it is not too early (never faster than real time). */
  run(now) {
    const g = this.game, src = g.renderer.domElement;
    if (g.paused || g.garage.isOpen || (src.width & ~1) !== this.width || (src.height & ~1) !== this.height || this.count >= MAX_SECONDS * FPS) { this.stop(); return; }
    if (this.encoder.encodeQueueSize > 3 || now < this.due - 4) return;
    this.due = Math.max(this.due + 1000 / FPS, now - 50);
    const n = this.samples;
    for (let i = 0; i < n && !g.paused; i++) {
      this.shot = { open: true, i, n };
      g.frame(SHUTTER / n);
    }
    if (!g.paused && this.active) {
      const frame = new VideoFrame(src, { timestamp: Math.round((this.count * 1e6) / FPS), visibleRect: { x: 0, y: 0, width: this.width, height: this.height } });
      this.encoder.encode(frame, { keyFrame: this.count % (FPS * 2) === 0 });
      frame.close();
      this.count++;
      this.label();
      this.shot = { open: false };
      g.frame(1 / FPS - SHUTTER);
    }
    this.shot = null;
  }

  /**
   * From the second picture on, put the camera where it was relative to the car in the first. From the driver's seat
   * it follows every movement of the car; behind it only the direction, or bumps would tip the horizon.
   */
  hold(camera, car, firstPerson) {
    const s = this.shot;
    if (!s?.open) return;
    if (firstPerson) this._quat.copy(car.quaternion);
    else this._quat.setFromEuler(this._e.set(0, this._e.setFromQuaternion(car.quaternion).y, 0));
    this._car.compose(car.position, this._quat, this._one);
    camera.updateMatrix();
    if (s.i === 0) { this._toCar.copy(this._car).invert().multiply(camera.matrix); return; }
    this._pos.copy(camera.position);
    s.rotation = camera.quaternion.clone();
    s.position = this._pos.clone();
    this._car.multiply(this._toCar).decompose(camera.position, camera.quaternion, this._pos);
  }

  /** Give the camera back to the camera rig. */
  release(camera) {
    const s = this.shot;
    if (!s?.position) return;
    camera.position.copy(s.position);
    camera.quaternion.copy(s.rotation);
  }

  async stop() {
    if (!this.active) return;
    this.active = false;
    this.badge.hidden = true;
    const enc = this.encoder;
    try { if (enc.state === 'configured') await enc.flush(); } catch (e) { this.failed ||= e.message; }
    if (enc.state !== 'closed') enc.close();
    if (!this.frames.length) { this.onEnd(null, this.failed || 'nothing was filmed'); return; }
    const { width, height } = this, seconds = this.frames.length / FPS;
    const blob = new Blob(webm(this.frames, { width, height, fps: FPS, codec: this.codec }), { type: 'video/webm' });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
    this.last = { blob, name: `project-cruise-${stamp}.webm`, frames: this.frames.length, width, height, seconds };
    this.frames = [];
    this.onEnd(this.last, '');
  }
}
