import { districtName } from '../world/Districts.js';
import { drawPlaceIcon, drawPlayerArrow, drawPin, drawRoute } from './MapRender.js';

/**
 * Minimap in the bottom-left corner of the HUD (a rounded rectangle). Heading-up: the map turns with
 * the car, which sits a little below the centre pointing up, so more of the road ahead is in view. It zooms out with speed, shows service places, the GPS route and destination
 * (pinned to the rim when off the map), and police cars with the area each of them can see.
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
    const frame = this.canvas.parentElement;
    const w = frame.clientWidth, h = frame.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (pw && ph && (pw !== this.canvas.width || ph !== this.canvas.height)) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.w = w;
    this.h = h;
    this.dpr = dpr;
  }

  /** Rounded-rectangle path of the map frame. */
  frame(g, inset = 0) {
    const r = 12;
    g.beginPath();
    g.roundRect(inset, inset, this.w - inset * 2, this.h - inset * 2, Math.max(0, r - inset));
  }

  /** Point (x, y) pulled back toward (cx, cy) so it sits inside the frame with a margin; also returns whether it moved. */
  clampToFrame(x, y, cx, cy, m) {
    const dx = x - cx, dy = y - cy;
    let t = 1;
    if (dx > 0) t = Math.min(t, (this.w - m - cx) / dx);
    if (dx < 0) t = Math.min(t, (m - cx) / dx);
    if (dy > 0) t = Math.min(t, (this.h - m - cy) / dy);
    if (dy < 0) t = Math.min(t, (m - cy) / dy);
    return t < 1 ? [cx + dx * t, cy + dy * t, true] : [x, y, false];
  }

  /** player: { x, z, yaw, speed }  nav: { points, dest }  police: [{ x, z, fx, fz, range, half, fan, chase, sees }]  dots: collectibles [{x, z}] */
  draw(dt, player, nav, police, dots) {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 1 / 30;
    this.resize();
    // Name of the district the player is in (only touches the DOM when it changes).
    const name = districtName(player.x, player.z);
    if (name !== this.district && this.districtEl) { this.district = name; this.districtEl.textContent = name; }
    const { g, base, w, h } = this;
    if (!w || !h) return;
    const dpr = this.dpr;
    const cx = w / 2, cy = h * 0.6; // the player
    // Zoom: about 110 m from the player to the nearest edge when slow, out to ~200 m at speed.
    const want = Math.min(cx, cy) / (110 + Math.min(90, player.speed * 2.2));
    this.zoom += (want - this.zoom) * Math.min(1, dt * 2);
    const k = this.zoom;
    const yaw = player.yaw;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    // World -> minimap CSS px (heading-up). Derivation: rotate the map by +yaw about the player.
    const toMini = (x, z) => {
      const dx = (x - player.x) * k, dz = (z - player.z) * k;
      return [cx + dx * cos - dz * sin, cy + dx * sin + dz * cos];
    };

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.save();
    this.frame(g);
    g.clip();
    g.fillStyle = '#16241c';
    g.fillRect(0, 0, w, h);
    // Base map, rotated about the player.
    g.save();
    g.translate(cx, cy);
    g.rotate(yaw);
    g.scale(k / base.s, k / base.s);
    g.translate(-(player.x + base.W) * base.s, -(player.z + base.W) * base.s);
    g.drawImage(base.canvas, 0, 0);
    g.restore();
    // Route.
    if (nav?.points) drawRoute(g, nav.points, toMini, Math.max(3, 7 * k));
    // Collectibles nearby: small gold dots.
    if (dots?.length) {
      g.fillStyle = '#ffd23d';
      const r2 = ((Math.max(w, h) / k) * 0.8) ** 2;
      for (const d of dots) {
        if ((d.x - player.x) ** 2 + (d.z - player.z) ** 2 > r2) continue;
        const [x, y] = toMini(d.x, d.z);
        g.beginPath();
        g.arc(x, y, 2.6, 0, Math.PI * 2);
        g.fill();
      }
    }
    // Places (upright icons).
    for (const p of this.places) {
      const [x, y] = toMini(p.x, p.z);
      if (x > 8 && x < w - 8 && y > 8 && y < h - 8) drawPlaceIcon(g, p, x, y, 7, nav?.dest?.placeId === p.id);
    }
    // Police.
    if (police?.length) {
      const on = (performance.now() / 250) % 2 < 1;
      // What each of them can see: a cone ahead of the car, cut off by buildings (red when you are in it).
      for (const c of police) {
        const [x, y] = toMini(c.x, c.z), r = c.range * k;
        if (x < -r || x > w + r || y < -r || y > h + r) continue;
        const [tx, ty] = toMini(c.x + c.fx, c.z + c.fz);
        const a = Math.atan2(ty - y, tx - x);
        g.beginPath();
        g.moveTo(x, y);
        const n = c.fan.length;
        for (let i = 0; i < n; i++) {
          const b = a + c.half * ((2 * i) / (n - 1) - 1);
          g.lineTo(x + Math.cos(b) * c.fan[i] * k, y + Math.sin(b) * c.fan[i] * k);
        }
        g.closePath();
        const rgb = c.sees ? '255,70,70' : '110,170,255';
        const fade = g.createRadialGradient(x, y, 0, x, y, r);
        fade.addColorStop(0, `rgba(${rgb},0.6)`);
        fade.addColorStop(1, `rgba(${rgb},0.12)`);
        g.fillStyle = fade;
        g.fill();
      }
      for (const c of police) {
        const [x, y] = toMini(c.x, c.z);
        g.beginPath();
        g.arc(x, y, 4, 0, Math.PI * 2);
        g.fillStyle = !c.chase ? '#7fb0ff' : on ? '#ff3b3b' : '#3b7bff';
        g.fill();
      }
    }
    g.restore();
    // Destination: on the map, or pinned to the edge in its direction.
    if (nav?.dest) {
      const [px, py] = toMini(nav.dest.x, nav.dest.z);
      const [x, y, off] = this.clampToFrame(px, py, cx, cy, 12);
      drawPin(g, x, y + (off ? 8 : 0), off ? 6 : 7);
    }
    drawPlayerArrow(g, cx, cy, 0, 8);
    // Frame edge and the north marker (world north, -z, on the edge).
    this.frame(g, 1);
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.stroke();
    const [nx, ny] = this.clampToFrame(cx + Math.sin(yaw) * 1000, cy - Math.cos(yaw) * 1000, cx, cy, 9);
    if (this.north) this.north.style.transform = `translate(${(nx - 7).toFixed(1)}px, ${(ny - 7).toFixed(1)}px)`;
  }
}
