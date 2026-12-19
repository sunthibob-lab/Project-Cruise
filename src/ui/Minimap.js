import { districtName } from '../world/Districts.js';
import { drawPlaceIcon, drawPlayerArrow, drawPin, drawRoute } from './MapRender.js';

/**
 * Round minimap in the corner of the HUD. Heading-up: the map turns with the car, which stays in the
 * centre pointing up. It zooms out with speed, shows service places, the GPS route and destination
 * (pinned to the rim when off the map), and police cars during a pursuit.
 * Redrawn at most ~30 times a second.
 */
export class Minimap {
  constructor(root, base, places) {
    this.root = root;
    this.base = base;
    this.places = places;
    this.canvas = root.querySelector('canvas');
    this.north = root.querySelector('.mm-n');
    this.districtEl = root.querySelector('.mm-district');
    this.district = '';
    this.g = this.canvas.getContext('2d');
    this.zoom = 1.0; // px per metre (CSS px)
    this.timer = 0;
    this.size = 0;
  }

  resize() {
    const css = this.root.clientWidth;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(css * dpr);
    if (px && px !== this.canvas.width) {
      this.canvas.width = this.canvas.height = px;
    }
    this.css = css;
    this.dpr = dpr;
  }

  /** player: { x, z, yaw, speed }  nav: { points, dest }  police: [{x, z}] */
  draw(dt, player, nav, police) {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 1 / 30;
    this.resize();
    // Name of the district the player is in (only touches the DOM when it changes).
    const name = districtName(player.x, player.z);
    if (name !== this.district && this.districtEl) { this.district = name; this.districtEl.textContent = name; }
    const { g, base } = this;
    const css = this.css;
    if (!css) return;
    const dpr = this.dpr;
    const R = css / 2;
    // Zoom: about 110 m radius when slow, out to ~200 m at speed.
    const want = R / (110 + Math.min(90, player.speed * 2.2));
    this.zoom += (want - this.zoom) * Math.min(1, dt * 2);
    const k = this.zoom;
    const yaw = player.yaw;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    // World -> minimap CSS px (heading-up). Derivation: rotate the map by +yaw about the player.
    const toMini = (x, z) => {
      const dx = (x - player.x) * k, dz = (z - player.z) * k;
      return [R + dx * cos - dz * sin, R + dx * sin + dz * cos];
    };

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, css, css);
    g.save();
    g.beginPath();
    g.arc(R, R, R - 1, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#16241c';
    g.fillRect(0, 0, css, css);
    // Base map, rotated about the player.
    g.save();
    g.translate(R, R);
    g.rotate(yaw);
    g.scale(k / base.s, k / base.s);
    g.translate(-(player.x + base.W) * base.s, -(player.z + base.W) * base.s);
    g.drawImage(base.canvas, 0, 0);
    g.restore();
    // Route.
    if (nav?.points) drawRoute(g, nav.points, toMini, Math.max(3, 7 * k));
    // Places (upright icons).
    for (const p of this.places) {
      const [x, y] = toMini(p.x, p.z);
      if (Math.hypot(x - R, y - R) < R - 8) drawPlaceIcon(g, p, x, y, 7, nav?.dest?.placeId === p.id);
    }
    // Police.
    if (police?.length) {
      const on = (performance.now() / 250) % 2 < 1;
      for (const c of police) {
        const [x, y] = toMini(c.x, c.z);
        g.beginPath();
        g.arc(x, y, 4, 0, Math.PI * 2);
        g.fillStyle = on ? '#ff3b3b' : '#3b7bff';
        g.fill();
      }
    }
    g.restore();
    // Destination: on the map, or pinned to the rim in its direction.
    if (nav?.dest) {
      let [x, y] = toMini(nav.dest.x, nav.dest.z);
      const d = Math.hypot(x - R, y - R);
      const lim = R - 12;
      const off = d > lim;
      if (off) { x = R + ((x - R) / d) * lim; y = R + ((y - R) / d) * lim; }
      drawPin(g, x, y + (off ? 8 : 0), off ? 6 : 7);
    }
    drawPlayerArrow(g, R, R, 0, 8);
    // Rim and the north marker.
    g.beginPath();
    g.arc(R, R, R - 1, 0, Math.PI * 2);
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.stroke();
    const nx = R + Math.sin(yaw) * (R - 9), ny = R - Math.cos(yaw) * (R - 9); // world north (-z) on the rim
    if (this.north) this.north.style.transform = `translate(${nx - 7}px, ${ny - 7}px)`;
  }
}
