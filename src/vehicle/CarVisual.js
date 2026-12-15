import * as THREE from 'three';

export function extrudeProfile(points, width, bevel = 0.04) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(Math.PI / 2); // shape +x -> forward (-z)
  geo.computeVertexNormals();
  return geo;
}

/**
 * Low-poly car model with interior, driven purely by the physics state
 * (interpolated body transform, suspension length, wheel spin and steer).
 */
export class CarVisual {
  constructor(vehicle, color = 0xd8342c) {
    this.vehicle = vehicle;
    const cfg = vehicle.cfg;
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);

    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.3, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.8 });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x223344, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.55, flatShading: true,
    });
    const trim = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.6, metalness: 0.2 });
    this.paint = paint;

    // ---- Shell ----
    const lower = new THREE.Mesh(
      extrudeProfile([
        [-2.15, -0.3], [2.08, -0.3], [2.18, -0.04], [2.02, 0.13], [1.0, 0.24],
        [-1.7, 0.27], [-2.14, 0.22], [-2.2, -0.06],
      ], 1.78, 0.05),
      paint,
    );
    lower.castShadow = true;
    lower.receiveShadow = true;
    this.body.add(lower);

    this.cabin = new THREE.Mesh(
      extrudeProfile([[1.0, 0.23], [0.3, 0.64], [-0.72, 0.66], [-1.62, 0.27]], 1.5, 0.03),
      glass,
    );
    this.cabin.castShadow = true;
    this.body.add(this.cabin);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.05, 1.0), paint);
    roof.position.set(0, 0.665, 0.2);
    roof.castShadow = true;
    this.body.add(roof);
    // A-pillars and B-pillars
    const pillarGeo = new THREE.BoxGeometry(0.06, 0.52, 0.06);
    for (const sx of [-1, 1]) {
      const a = new THREE.Mesh(pillarGeo, paint);
      a.position.set(sx * 0.72, 0.44, -0.64);
      a.rotation.x = -0.58;
      this.body.add(a);
      const b = new THREE.Mesh(pillarGeo, paint);
      b.position.set(sx * 0.73, 0.44, 0.15);
      this.body.add(b);
    }
    // Bumpers, grille, side skirts
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, 0.04), dark);
    grille.position.set(0, -0.1, -2.21);
    this.body.add(grille);
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.16, 0.1), trim);
    rearBumper.position.set(0, -0.2, 2.2);
    this.body.add(rearBumper);
    for (const sx of [-1, 1]) {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.1), paint);
      mirror.position.set(sx * 0.95, 0.33, -0.55);
      this.body.add(mirror);
    }
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 0.22), trim);
    spoiler.position.set(0, 0.36, 1.98);
    this.body.add(spoiler);

    // ---- Lights ----
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d0, emissiveIntensity: 1.2 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1010, emissiveIntensity: 0.4 });
    this.reverseMat = new THREE.MeshStandardMaterial({ color: 0x777777, emissive: 0xffffff, emissiveIntensity: 0 });
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.06), this.headMat);
      hl.position.set(sx * 0.64, 0.06, -2.135);
      hl.rotation.x = -0.4;
      this.body.add(hl);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.05), this.tailMat);
      tl.position.set(sx * 0.6, 0.1, 2.215);
      this.body.add(tl);
      const rl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.05), this.reverseMat);
      rl.position.set(sx * 0.25, 0.1, 2.22);
      this.body.add(rl);
    }

    // ---- Interior (visible from the cockpit camera) ----
    this.interior = new THREE.Group();
    const dashMat = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.9 });
    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.16, 0.42), dashMat);
    dash.position.set(0, 0.2, -0.72);
    this.interior.add(dash);
    const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.2), dashMat);
    binnacle.position.set(-0.38, 0.31, -0.62);
    this.interior.add(binnacle);
    const console_ = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.8), dashMat);
    console_.position.set(0, -0.02, -0.25);
    this.interior.add(console_);
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x2b2b30, roughness: 1 });
    for (const sx of [-1, 1]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), seatMat);
      base.position.set(sx * 0.38, -0.08, 0.15);
      this.interior.add(base);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.1), seatMat);
      back.position.set(sx * 0.38, 0.22, 0.45);
      back.rotation.x = 0.18;
      this.interior.add(back);
    }
    // Steering wheel
    this.steeringWheel = new THREE.Group();
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.018, 6, 20), rimMat);
    this.steeringWheel.add(rim);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.02), rimMat);
    this.steeringWheel.add(spoke);
    const spoke2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.02), rimMat);
    spoke2.position.y = -0.08;
    this.steeringWheel.add(spoke2);
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.025), new THREE.MeshBasicMaterial({ color: 0xff5522 }));
    marker.position.y = 0.17;
    this.steeringWheel.add(marker);
    this.steeringWheel.position.set(-0.38, 0.26, -0.42);
    this.steeringWheel.rotation.x = -0.35;
    this.interior.add(this.steeringWheel);
    // Headliner (seen from the cockpit instead of the painted roof underside).
    const headliner = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.3), new THREE.MeshStandardMaterial({ color: 0x3a3c42, roughness: 1 }));
    headliner.rotation.x = Math.PI / 2;
    headliner.position.set(0, 0.635, 0.1);
    this.interior.add(headliner);
    this.body.add(this.interior);

    // Driver head position (for cockpit camera), body space.
    this.driverEye = new THREE.Vector3(-0.38, 0.5, 0.1);

    // ---- Wheels ----
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.95, flatShading: true });
    const rimMetal = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.3, metalness: 0.8, flatShading: true });
    const r = cfg.wheelRadius, wdt = cfg.wheelWidth;
    const tireGeo = new THREE.CylinderGeometry(r, r, wdt, 18);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(r * 0.66, r * 0.66, wdt + 0.012, 10);
    rimGeo.rotateZ(Math.PI / 2);
    const spokeGeo = new THREE.BoxGeometry(wdt + 0.02, r * 1.2, 0.06);
    const hubGeo = new THREE.CylinderGeometry(0.05, 0.05, wdt + 0.03, 6);
    hubGeo.rotateZ(Math.PI / 2);
    const brakeGeo = new THREE.BoxGeometry(0.06, 0.14, 0.16);
    this.wheelPivots = vehicle.wheels.map((w) => {
      const pivot = new THREE.Group();
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      spin.add(tire);
      spin.add(new THREE.Mesh(rimGeo, rimMetal));
      for (let k = 0; k < 3; k++) {
        const s = new THREE.Mesh(spokeGeo, rimMetal);
        s.rotation.x = (k * Math.PI) / 3;
        spin.add(s);
      }
      spin.add(new THREE.Mesh(hubGeo, trim));
      pivot.add(spin);
      // Brake caliper doesn't spin.
      const caliper = new THREE.Mesh(brakeGeo, new THREE.MeshStandardMaterial({ color: 0xd4a017 }));
      caliper.position.set(w.isLeft ? 0.02 : -0.02, 0.1, w.isFront ? 0.12 : -0.12);
      pivot.add(caliper);
      this.group.add(pivot);
      return { pivot, spin };
    });

    this._q = new THREE.Quaternion();
  }

  setCockpitMode(on) {
    // Hide the shell parts that would block the cockpit view.
    this.cabin.visible = !on;
  }

  update(alpha) {
    const v = this.vehicle;
    this.group.position.lerpVectors(v.prevPosition, v.position, alpha);
    this.group.quaternion.slerpQuaternions(v.prevQuaternion, v.quaternion, alpha);

    for (let i = 0; i < v.wheels.length; i++) {
      const w = v.wheels[i];
      const { pivot, spin } = this.wheelPivots[i];
      pivot.position.set(w.mount.x, w.mount.y - w.length, w.mount.z);
      pivot.rotation.y = w.steer;
      spin.rotation.x = -w.spin;
    }
    this.steeringWheel.rotation.z = (v.steerAngle / v.cfg.maxSteerAngle) * 2.4;

    const braking = v.brake > 0.05;
    this.tailMat.emissiveIntensity = braking ? 3.0 : 0.5;
    this.reverseMat.emissiveIntensity = v.drivetrain.gear === -1 ? 2.0 : 0;
  }
}
