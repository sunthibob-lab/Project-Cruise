import * as THREE from 'three';

/**
 * What the events put in the world: a marker at each event (glowing ring, light column and a floating
 * name card), checkpoint gates (two posts, a bar and a light curtain across the road, moved to the next
 * checkpoint and the one after), a drop-off beacon for deliveries, and the collectible tokens (one
 * instanced mesh). All unlit, no shadows, no physics: cheap to draw and impossible to crash into.
 */
export class EventVisuals {
  constructor(scene, events, tokens) {
    this.scene = scene;
    this.markers = new Map();
    for (const e of events) {
      const g = this.makeMarker(e);
      this.markers.set(e.id, g);
      scene.add(g);
    }
    this.gates = [this.makeGate(1), this.makeGate(0.35)];
    for (const g of this.gates) scene.add(g.group);
    this.drop = this.makeBeacon();
    scene.add(this.drop.group);

    // Tokens: one instanced mesh, spun and bobbed every frame (40 matrices).
    this.tokens = tokens;
    const geo = new THREE.OctahedronGeometry(0.75, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffe066, emissive: 0xffa31a, emissiveIntensity: 0.9, metalness: 0.4, roughness: 0.25 });
    this.tokenMesh = new THREE.InstancedMesh(geo, mat, tokens.length);
    this.tokenMesh.frustumCulled = false; // spread over the whole map; a single draw call either way
    this.tokenMesh.castShadow = false;
    scene.add(this.tokenMesh);
    this.collected = new Set();
    this.dummy = new THREE.Object3D();
    this.time = 0;
  }

  makeMarker(e) {
    const g = new THREE.Group();
    const color = new THREE.Color(e.color);
    const add = (mesh) => { mesh.renderOrder = 4; g.add(mesh); return mesh; };
    const ring = add(new THREE.Mesh(new THREE.RingGeometry(5, 6.4, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ toneMapped: false, color, transparent: true, opacity: 1, depthWrite: false, fog: false })));
    ring.position.y = 0.07;
    const disc = add(new THREE.Mesh(new THREE.CircleGeometry(5.2, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ toneMapped: false, color, transparent: true, opacity: 0.22, depthWrite: false, fog: false })));
    disc.position.y = 0.06;
    // Light column, brightest at the bottom (vertex colours fade it out toward the top).
    const beamGeo = new THREE.CylinderGeometry(5.7, 5.7, 12, 32, 4, true);
    const col = [], pos = beamGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) { const f = 1 - (pos.getY(i) + 6) / 12; col.push(f, f, f); }
    beamGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const beamMat = new THREE.MeshBasicMaterial({ toneMapped: false, color, vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const beam = add(new THREE.Mesh(beamGeo, beamMat));
    beam.position.y = 6;
    const label = this.makeLabel(e);
    if (label) { label.position.y = 8.6; add(label); }
    g.position.set(e.marker.x, 0, e.marker.z);
    g.userData = { ring, beam, label };
    return g;
  }

  /** Floating name card (canvas sprite). */
  makeLabel(e) {
    if (typeof document === 'undefined') return null;
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 200;
    const x = cv.getContext('2d');
    x.fillStyle = 'rgba(8,12,22,0.82)';
    x.beginPath();
    x.roundRect(8, 8, 496, 184, 26);
    x.fill();
    x.fillStyle = e.color;
    x.fillRect(8, 8, 14, 184);
    x.beginPath();
    x.arc(84, 100, 46, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#0a0f18';
    x.font = '900 56px Inter, system-ui, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(e.letter, 84, 103);
    x.textAlign = 'left';
    x.fillStyle = e.color;
    x.font = '800 26px Inter, system-ui, sans-serif';
    x.fillText(e.kindLabel.toUpperCase(), 150, 62);
    x.fillStyle = '#ffffff';
    const name = e.name.toUpperCase();
    let size = 44;
    do x.font = `900 ${size}px Inter, system-ui, sans-serif`; while (x.measureText(name).width > 340 && --size > 24);
    x.fillText(name, 150, 112);
    x.fillStyle = '#9fe870';
    x.font = '800 28px Inter, system-ui, sans-serif';
    x.fillText(rewardText(e), 150, 158);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    sp.scale.set(10, 3.9, 1);
    return sp;
  }

  makeGate(strength) {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xffd23d, transparent: strength < 1, opacity: strength < 1 ? 0.45 : 1, fog: false });
    const postGeo = new THREE.CylinderGeometry(0.28, 0.28, 6, 10).translate(0, 3, 0);
    const postL = new THREE.Mesh(postGeo, mat), postR = new THREE.Mesh(postGeo, mat);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.55, 0.35), mat);
    bar.position.y = 6;
    const curtainMat = new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xffd23d, transparent: true, opacity: 0.16 * strength, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(1, 6).translate(0, 3, 0), curtainMat);
    group.add(postL, postR, bar, curtain);
    for (const m of group.children) m.renderOrder = 4;
    group.visible = false;
    return { group, postL, postR, bar, curtain, mat, curtainMat };
  }

  /**
   * Show gate k (0 = next, 1 = the one after) at a track point. left / right: how far the posts stand to
   * either side of the line. kind: 'cp' | 'finish' | 'camera'.
   */
  showGate(k, p, left, right, kind = 'cp') {
    const G = this.gates[k];
    if (!p) { G.group.visible = false; return; }
    const color = kind === 'finish' ? 0xffffff : kind === 'camera' ? 0x3dffa0 : 0xffd23d;
    G.mat.color.setHex(color);
    G.curtainMat.color.setHex(kind === 'finish' ? 0xff3d6e : color);
    const w = left + right;
    G.group.position.set(p.x, 0, p.z);
    G.group.rotation.y = Math.atan2(-p.hx, -p.hz);
    // In the gate's own frame: +x = the car's right (for a car driving through it).
    const mid = (right - left) / 2;
    G.postL.position.set(-left, 0, 0);
    G.postR.position.set(right, 0, 0);
    G.bar.position.x = mid;
    G.bar.scale.x = w;
    G.curtain.position.x = mid;
    G.curtain.scale.x = w;
    G.group.visible = true;
  }

  hideGates() {
    for (const g of this.gates) g.group.visible = false;
  }

  makeBeacon() {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x3dc4ff, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.6, 4.4, 40).rotateX(-Math.PI / 2), mat);
    ring.position.y = 0.08;
    const beamMat = new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x3dc4ff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 40, 24, 1, true), beamMat);
    beam.position.y = 20;
    group.add(ring, beam);
    group.visible = false;
    return { group, ring, mat, beamMat };
  }

  showDrop(p, color = '#3dc4ff') {
    const d = this.drop;
    if (!p) { d.group.visible = false; return; }
    d.mat.color.set(color);
    d.beamMat.color.set(color);
    d.group.position.set(p.x, 0, p.z);
    d.group.visible = true;
  }

  setMarkersVisible(on, except = null) {
    for (const [id, g] of this.markers) g.visible = on || id === except;
  }

  setCollected(set) {
    this.collected = set;
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    // Marker pulse.
    const s = 1 + 0.05 * Math.sin(t * 3);
    for (const g of this.markers.values()) if (g.visible) g.userData.ring.scale.setScalar(s);
    if (this.drop.group.visible) this.drop.ring.scale.setScalar(1 + 0.1 * Math.sin(t * 4));
    for (const G of this.gates) if (G.group.visible) G.curtainMat.opacity = (G === this.gates[0] ? 0.14 : 0.06) + 0.06 * Math.sin(t * 5);
    // Tokens.
    const d = this.dummy;
    for (const tk of this.tokens) {
      if (this.collected.has(tk.id)) d.scale.setScalar(0);
      else d.scale.setScalar(1);
      d.position.set(tk.x, 1.4 + 0.25 * Math.sin(t * 2 + tk.id), tk.z);
      d.rotation.set(0, t * 2 + tk.id, 0);
      d.updateMatrix();
      this.tokenMesh.setMatrixAt(tk.id, d.matrix);
    }
    this.tokenMesh.instanceMatrix.needsUpdate = true;
  }
}

/** Reward line for a marker card / dialog. */
export function rewardText(e) {
  const r = e.rewards;
  const fmt = (n) => `$${n.toLocaleString('en-US')}`;
  if (Array.isArray(r)) return `WIN ${fmt(r[0])}`;
  if (r.gold) return `GOLD ${fmt(r.gold)}`;
  if (r.base) return `UP TO ${fmt(r.base + 900)}`;
  return '';
}
