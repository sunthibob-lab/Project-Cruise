/**
 * Draws the big surfaces near-to-far, so a pixel's expensive shading runs once: anything behind a building is then
 * thrown away by the depth test before it is shaded. (three.js sorts by material before distance, and the merged
 * world meshes all have their origin at 0,0,0, so it can't do this by itself.) Order: cars, props and plants (0),
 * walls and pavements by distance, roads, markings, land, water, and the sky last, only where nothing else is.
 */
const LATE = { 'gfx-road': 500, 'gfx-marking': 501, 'gfx-terrain': 502, 'gfx-water': 503 };
export const SKY_ORDER = 600;

export class DrawOrder {
  constructor(scene) {
    this.near = [];
    scene.traverse((o) => {
      const key = o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material) && !o.material.transparent ? o.material.customProgramCacheKey?.() : null;
      if (LATE[key]) o.renderOrder = LATE[key];
      else if (key === 'gfx-world') {
        o.geometry.computeBoundingSphere();
        this.near.push({ mesh: o, c: o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld), r: o.geometry.boundingSphere.radius, d: 0 });
      }
    });
    this.x = this.z = Infinity;
  }

  /** Re-sort when the camera has moved a few metres. */
  update(camera) {
    const p = camera.position;
    if (Math.abs(p.x - this.x) + Math.abs(p.z - this.z) < 8) return;
    this.x = p.x; this.z = p.z;
    for (const n of this.near) n.d = Math.hypot(p.x - n.c.x, p.z - n.c.z) - n.r * 0.5;
    this.near.sort((a, b) => a.d - b.d);
    this.near.forEach((n, i) => { n.mesh.renderOrder = 1 + i; });
  }
}
