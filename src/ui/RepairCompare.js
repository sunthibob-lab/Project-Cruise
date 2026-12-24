import * as THREE from 'three';

/**
 * Before / after comparison for a repair: two snapshots of the car (rendered with the game's own renderer,
 * so they look exactly like the game) side by side, with the list of what was fixed.
 */

/** Render `scene` from `camera` and return a small JPEG data URL (the next frame overwrites the canvas). */
export function snapshot(renderer, scene, camera, width = 420) {
  const src = renderer.domElement;
  if (!src.width || !src.height) return null;
  const size = renderer.getSize(new THREE.Vector2());
  if (camera.isPerspectiveCamera) {
    camera.aspect = size.x / size.y;
    camera.updateProjectionMatrix();
  }
  renderer.setRenderTarget(null);
  renderer.render(scene, camera);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round((width * src.height) / src.width);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.86);
}

/** A camera at the car's front-left three-quarter view (car space: -z forward, +x right). */
export function carCamera(position, quaternion, length = 4.4) {
  const cam = new THREE.PerspectiveCamera(36, 1.6, 0.1, 200);
  const d = 1.55 * length;
  const off = new THREE.Vector3(-0.62 * d, 0.36 * d, -0.78 * d).applyQuaternion(quaternion);
  cam.position.copy(position).add(off);
  cam.lookAt(position.x, position.y + 0.35, position.z);
  return cam;
}

export class RepairCompare {
  constructor(root) {
    this.el = root.querySelector('#repair-compare');
    this.before = this.el.querySelector('.rc-before img');
    this.after = this.el.querySelector('.rc-after img');
    this.list = this.el.querySelector('.rc-fixed');
    this.el.querySelector('.rc-close').onclick = () => this.hide();
    this.el.addEventListener('click', (e) => { if (e.target === this.el) this.hide(); });
    window.addEventListener('keydown', (e) => {
      if (!this.shown) return;
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.hide();
      }
    }, true);
    this.timer = 0;
  }

  get shown() {
    return this.el.classList.contains('show');
  }

  show(before, after, fixed = []) {
    if (!before || !after) return;
    this.before.src = before;
    this.after.src = after;
    this.list.innerHTML = fixed.length ? fixed.map((f) => `<li>${f}</li>`).join('') : '<li>Nothing to fix</li>';
    this.el.classList.add('show');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hide(), 12000);
  }

  hide() {
    clearTimeout(this.timer);
    this.el.classList.remove('show');
  }
}
