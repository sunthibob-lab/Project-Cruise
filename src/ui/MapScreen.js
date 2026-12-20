import { drawPlaceIcon, drawPlayerArrow, drawPin, drawRoute, COLORS } from './MapRender.js';
import { KINDS } from '../world/Places.js';

/**
 * Full city map (M, D-pad down, or "Map & GPS" in the pause menu). North-up. Pick a destination by
 * clicking a place icon or the place list, or drop a waypoint anywhere: click with the mouse, or move
 * the cursor with the arrow keys / D-pad / left stick and press Enter / A. X / Delete clears the route.
 */
export class MapScreen {
  constructor(root, base, places, handlers) {
    this.root = root;
    this.base = base;
    this.places = places;
    this.h = handlers; // getPlayer(), getNav(), setDestination(d), clearDestination(), onSound(k)
    this.canvas = root.querySelector('#map-canvas');
    this.g = this.canvas.getContext('2d');
    this.cursor = { x: 0, z: 0 };
    this.hover = null;
    this.destName = root.querySelector('#map-dest-name');
    this.destDist = root.querySelector('#map-dest-dist');

    // Place list, grouped by kind (services, then the events).
    const list = root.querySelector('.map-places');
    for (const [kind, k] of Object.entries(handlers.kinds || KINDS)) {
      const items = places.filter((p) => p.kind === kind);
      if (!items.length) continue;
      const h = document.createElement('h3');
      h.textContent = k.label + (items.length > 1 ? 's' : '');
      list.appendChild(h);
      for (const p of items) {
        const b = document.createElement('button');
        b.className = 'map-place';
        b.dataset.place = p.id;
        b.innerHTML = `<i style="background:${p.color}">${p.letter}</i><span>${p.name}</span><small></small>`;
        b.onclick = () => this.pick(p);
        b.addEventListener('focus', () => { this.cursor = { x: p.x, z: p.z }; this.draw(); });
        list.appendChild(b);
      }
    }

    // Mouse.
    this.canvas.addEventListener('pointermove', (e) => {
      const w = this.toWorld(e.offsetX, e.offsetY);
      this.cursor = w;
      this.hover = this.placeAt(e.offsetX, e.offsetY);
      this.canvas.style.cursor = this.hover ? 'pointer' : 'crosshair';
      this.draw();
    });
    this.canvas.addEventListener('click', (e) => {
      const p = this.placeAt(e.offsetX, e.offsetY);
      if (p) this.pick(p);
      else this.dropWaypoint(this.toWorld(e.offsetX, e.offsetY));
    });
    this.canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); this.clear(); });
    this.canvas.addEventListener('focus', () => this.draw());
    this.canvas.addEventListener('blur', () => this.draw());
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen() || document.activeElement !== this.canvas) return;
      if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); this.clear(); }
      if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); this.confirmCursor(); }
    });
    window.addEventListener('resize', () => { if (this.isOpen()) this.layout(); });
  }

  isOpen() {
    return this.root.classList.contains('show');
  }

  open() {
    const pl = this.h.getPlayer();
    this.cursor = { x: pl.x, z: pl.z };
    requestAnimationFrame(() => { this.layout(); });
    this.layout();
  }

  layout() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const css = Math.max(120, Math.floor(Math.min(box.width, box.height)));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.style.width = this.canvas.style.height = `${css}px`;
    this.canvas.width = this.canvas.height = Math.round(css * dpr);
    this.css = css;
    this.dpr = dpr;
    this.draw();
  }

  // The map shows the base map's full extent.
  get k() {
    return this.css / (this.base.W * 2);
  }

  toScreen(x, z) {
    return [(x + this.base.W) * this.k, (z + this.base.W) * this.k];
  }

  toWorld(sx, sy) {
    return { x: sx / this.k - this.base.W, z: sy / this.k - this.base.W };
  }

  placeAt(sx, sy) {
    let best = null, bd = 13;
    for (const p of this.places) {
      const [x, y] = this.toScreen(p.x, p.z);
      const d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  pick(p) {
    this.h.onSound?.('ok');
    this.h.setDestination(p);
    this.draw();
  }

  dropWaypoint(w) {
    const lim = this.base.W - 20;
    if (Math.abs(w.x) > lim || Math.abs(w.z) > lim) return;
    this.h.onSound?.('ok');
    this.h.setDestination({ x: w.x, z: w.z, name: 'Waypoint' });
    this.draw();
  }

  confirmCursor() {
    const [sx, sy] = this.toScreen(this.cursor.x, this.cursor.z);
    const p = this.placeAt(sx, sy);
    if (p) this.pick(p);
    else this.dropWaypoint(this.cursor);
  }

  clear() {
    this.h.onSound?.('back');
    this.h.clearDestination();
    this.draw();
  }

  /**
   * Navigation events while the map screen is on top. Returns true when handled here (the cursor on the
   * focused map), false to let the menu move focus between the buttons.
   */
  nav(ev) {
    if (ev === 'alt') { this.clear(); return true; }
    if (ev === 'tabPrev') { this.canvas.focus(); return true; }
    if (ev === 'tabNext') { this.root.querySelector('.map-place')?.focus(); return true; }
    if (document.activeElement !== this.canvas) return false;
    const step = 11;
    const mv = { up: [0, -step], down: [0, step], left: [-step, 0], right: [step, 0] }[ev];
    if (mv) {
      const lim = this.base.W - 20;
      this.cursor.x = Math.max(-lim, Math.min(lim, this.cursor.x + mv[0]));
      this.cursor.z = Math.max(-lim, Math.min(lim, this.cursor.z + mv[1]));
      const [sx, sy] = this.toScreen(this.cursor.x, this.cursor.z);
      this.hover = this.placeAt(sx, sy);
      this.draw();
      return true;
    }
    if (ev === 'confirm') { this.confirmCursor(); return true; }
    return false;
  }

  draw() {
    if (!this.css || !this.isOpen()) return;
    const { g, base } = this;
    const css = this.css;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = COLORS.bg;
    g.fillRect(0, 0, css, css);
    g.drawImage(base.canvas, 0, 0, css, css);
    const P = (x, z) => this.toScreen(x, z);
    const nav = this.h.getNav();
    const pl = this.h.getPlayer();
    if (nav.dest) {
      const r = this.h.previewRoute();
      if (r) drawRoute(g, r.points, P, Math.max(3, 9 * this.k));
    }
    for (const p of this.places) {
      const [x, y] = P(p.x, p.z);
      drawPlaceIcon(g, p, x, y, Math.max(8, Math.min(12, css / 55)), this.hover === p || nav.dest?.placeId === p.id);
    }
    if (nav.dest) {
      const [x, y] = P(nav.dest.x, nav.dest.z);
      drawPin(g, x, y, 9);
    }
    const [px, py] = P(pl.x, pl.z);
    drawPlayerArrow(g, px, py, -pl.yaw, 9);
    // Cursor (keyboard / controller): crosshair while the map has focus.
    if (document.activeElement === this.canvas) {
      const [cx, cy] = P(this.cursor.x, this.cursor.z);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(cx, cy, 10, 0, Math.PI * 2);
      g.moveTo(cx - 16, cy); g.lineTo(cx - 6, cy);
      g.moveTo(cx + 6, cy); g.lineTo(cx + 16, cy);
      g.moveTo(cx, cy - 16); g.lineTo(cx, cy - 6);
      g.moveTo(cx, cy + 6); g.lineTo(cx, cy + 16);
      g.stroke();
    }
    if (this.hover) {
      const [x, y] = P(this.hover.x, this.hover.z);
      g.font = '700 12px Inter, system-ui, sans-serif';
      const w = g.measureText(this.hover.name).width + 14;
      const bx = Math.min(css - w - 4, Math.max(4, x - w / 2));
      const by = y < 40 ? y + 16 : y - 36;
      g.fillStyle = 'rgba(6,12,20,0.92)';
      g.fillRect(bx, by, w, 22);
      g.fillStyle = '#fff';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(this.hover.name, bx + 7, by + 11);
    }
    // Side panel: destination and distance.
    const r = nav.dest ? this.h.previewRoute() : null;
    this.destName.textContent = nav.dest ? nav.dest.name : 'None';
    this.destDist.textContent = r ? `${this.h.fmt(r.length)} by road` : 'Pick a place or click the map';
    for (const b of this.root.querySelectorAll('.map-place')) {
      const p = this.places.find((q) => q.id === b.dataset.place);
      b.classList.toggle('on', nav.dest?.placeId === p.id);
      b.querySelector('small').textContent = this.h.fmt(Math.hypot(p.x - pl.x, p.z - pl.z));
    }
  }
}
