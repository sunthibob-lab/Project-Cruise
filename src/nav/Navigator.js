import * as THREE from 'three';
import { nextManeuver } from './RoadGraph.js';

const REROUTE_EVERY = 0.4; // s
const ARRIVE_RADIUS = 14; // m

/**
 * GPS: one destination at a time (a service place or a waypoint dropped on the map). Re-routes from the
 * car's position a few times a second (cheap: see RoadGraph), drives the guidance panel (next turn,
 * distance to it, distance to the destination) and a light beacon over the destination in the world.
 */
export class Navigator {
  constructor(scene, graph, root, settings) {
    this.graph = graph;
    this.settings = settings;
    this.dest = null; // { x, z, name, kind, placeId, color }
    this.route = null; // { points, length }
    this.timer = 0;
    this.onArrive = null;
    const el = (this.el = root.querySelector('#gps'));
    this.ui = {
      turn: el.querySelector('.gps-turn'),
      instr: el.querySelector('.gps-instr'),
      dist: el.querySelector('.gps-dist'),
      dest: el.querySelector('.gps-dest'),
      last: '',
    };
    this.root = root;

    // Beacon: a soft column of light and a ring on the ground. Unlit, no shadows, drawn above fog.
    const g = (this.beacon = new THREE.Group());
    const beamMat = new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x4fd1ff, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 90, 20, 1, true), beamMat);
    beam.position.y = 45;
    const ringMat = new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x4fd1ff, transparent: true, opacity: 0.75, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(4.2, 5, 40).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 0.06;
    g.add(beam, ring);
    g.visible = false;
    g.renderOrder = 5;
    this.beamMat = beamMat;
    this.ring = ring;
    scene.add(g);
  }

  get active() {
    return !!this.dest;
  }

  /** Set a destination: a place object ({ id, x, z, name, kind, color }) or a bare point. */
  setDestination(d) {
    const isPlace = !!d.id;
    this.dest = {
      x: d.x, z: d.z,
      name: d.name || 'Waypoint',
      kind: d.kind || 'waypoint',
      placeId: isPlace ? d.id : null,
      color: d.color || '#ff4d6d',
    };
    // A waypoint dropped off the road is reached at the nearest road point.
    if (!isPlace) {
      const s = this.graph.snap(d.x, d.z);
      if (s.dist > 10) { this.dest.x = s.x; this.dest.z = s.z; }
    }
    this.beamMat.color.set(this.dest.color);
    this.ring.material.color.set(this.dest.color);
    this.beacon.position.set(this.dest.x, 0, this.dest.z);
    this.beacon.visible = true;
    this.timer = 0;
    this.route = null;
    this.ui.last = '';
  }

  clear() {
    this.dest = null;
    this.route = null;
    this.beacon.visible = false;
    this.el.classList.remove('show');
    this.root.classList.remove('gps-on');
  }

  /** Route from an arbitrary position (for the full map while paused). */
  previewFrom(pos, heading) {
    if (!this.dest) return null;
    return this.graph.route(pos, this.dest, heading);
  }

  fmt(m) {
    const mph = this.settings.get('units') === 'mph';
    if (mph) {
      const ft = m * 3.281;
      return ft < 1000 ? `${Math.round(ft / 50) * 50} ft` : `${(m / 1609.34).toFixed(1)} mi`;
    }
    return m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`;
  }

  update(dt, vehicle, hidden = false) {
    if (!this.dest) return;
    const p = vehicle.position;
    // Beacon pulse.
    const t = (this.clock = (this.clock || 0) + dt);
    this.ring.scale.setScalar(1 + 0.08 * Math.sin(t * 3));
    const far = Math.hypot(p.x - this.dest.x, p.z - this.dest.z);
    this.beamMat.opacity = Math.min(0.32, 0.08 + far / 400);

    this.timer -= dt;
    if (this.timer <= 0 || !this.route) {
      this.timer = REROUTE_EVERY;
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(vehicle.quaternion);
      this.route = this.graph.route({ x: p.x, z: p.z }, this.dest, { x: f.x, z: f.z });
    } else {
      // Between re-routes, keep the first point glued to the car so the drawn line starts at it.
      this.route.points[0] = { x: p.x, z: p.z };
    }
    if (far < ARRIVE_RADIUS) {
      const d = this.dest;
      this.clear();
      this.onArrive?.(d);
      return;
    }
    const show = !hidden;
    this.el.classList.toggle('show', show);
    this.root.classList.toggle('gps-on', show);
    if (!show) return;
    const m = nextManeuver(this.route.points);
    const turn = m.turn === 'arrive' ? (m.dist < 60 ? 'arrive' : 'straight') : m.turn;
    const instr = turn === 'left' ? 'Turn left' : turn === 'right' ? 'Turn right' : turn === 'arrive' ? 'Arriving' : 'Continue';
    const dist = turn === 'straight' ? `for ${this.fmt(m.dist)}` : `in ${this.fmt(m.dist)}`;
    const dest = `${this.dest.name} · ${this.fmt(this.route.length)}`;
    const key = turn + dist + dest;
    if (key !== this.ui.last) {
      this.ui.last = key;
      this.ui.turn.dataset.turn = turn;
      this.ui.instr.textContent = instr;
      this.ui.dist.textContent = dist;
      this.ui.dest.textContent = dest;
    }
  }
}
