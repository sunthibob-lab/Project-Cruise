import { ROAD, BLOCK, SIDEWALK, GRID, EDGE, SHORE_Z, HWY, WORLD_LIMIT, CANAL_X, CANAL_W } from '../world/Layout.js';
import { highwayPath, linkRoads, PIER, PORT } from '../world/Coast.js';

/**
 * Drawing for the minimap and the full map. The world is drawn once into an off-screen canvas (the
 * "base map"); each frame the minimap only copies the part it needs and draws the route and icons on
 * top, so the cost per frame is one drawImage plus a few paths.
 *
 * Map space: x to the right is world +x (east), y down is world +z (south), so north (-z) is up.
 */
export const MAP_EXTENT = 700; // metres from the city centre covered by the base map
export const COLORS = {
  bg: '#1c3324', ring: '#1f3a28', road: '#56627a', roadLine: '#7d889c', sidewalk: '#33405a', block: '#26324a',
  downtown: '#2d3b62', shops: '#3f2f58', residential: '#253047', park: '#1f4a30', plaza: '#3a3f52', lot: '#2b3240',
  canal: '#2a3a52', beachfront: '#4a3d50', industrial: '#3a3a40', midrise: '#33324a', yard: '#3a3a40',
  water: '#2f6f9a', sea: '#1f5a80', sand: '#8c7a52', port: '#4a4a50', highway: '#6a7590', pier: '#7a5e40',
  pad: '#46516a', wall: '#6b7385', route: '#4fd1ff', routeEdge: '#06121a',
};

export function buildBaseMap(city, places, pxPerM = 1.25) {
  const W = MAP_EXTENT;
  const size = Math.round(W * 2 * pxPerM);
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = canvas.getContext('2d');
  const s = pxPerM;
  const X = (x) => (x + W) * s;
  const rect = (x0, z0, x1, z1, color) => { g.fillStyle = color; g.fillRect(X(x0), X(z0), (x1 - x0) * s, (z1 - z0) * s); };

  g.fillStyle = COLORS.bg;
  g.fillRect(0, 0, size, size);
  // Coast: sand, sea, port apron, pier.
  rect(-W, EDGE, W, SHORE_Z, COLORS.sand);
  rect(-W, SHORE_Z, W, W, COLORS.sea);
  rect(PORT.x0, PORT.z0, PORT.x1, PORT.z1, COLORS.port);
  rect(PIER.x0, PIER.z0, PIER.x1, PIER.z1, COLORS.pier);
  rect(CANAL_X - CANAL_W / 2, EDGE, CANAL_X + CANAL_W / 2, SHORE_Z, COLORS.water);
  const WL = WORLD_LIMIT;
  g.strokeStyle = COLORS.wall;
  g.lineWidth = 2;
  g.strokeRect(X(WL.x0), X(WL.z0), (WL.x1 - WL.x0) * s, (SHORE_Z - WL.z0) * s);
  // Coast Highway and its links.
  const path = highwayPath();
  g.lineJoin = 'round';
  g.strokeStyle = COLORS.highway;
  g.lineWidth = HWY.w * s;
  g.beginPath();
  path.forEach(([x, z], k) => (k ? g.lineTo(X(x), X(z)) : g.moveTo(X(x), X(z))));
  g.closePath();
  g.stroke();
  for (const l of linkRoads()) rect(l.x0, l.z0, l.x1, l.z1, COLORS.road);
  // Road surface everywhere in the city, then blocks on top.
  rect(-EDGE, -EDGE, EDGE, EDGE, COLORS.road);
  const L = city.roadLines;
  for (let i = 0; i < GRID; i++) {
    for (let j = 0; j < GRID; j++) {
      const x0 = L[i] + ROAD / 2, z0 = L[j] + ROAD / 2;
      const type = city.blockTypes?.[`${i},${j}`] || 'residential';
      if (type === 'lot') { rect(x0, z0, x0 + BLOCK, z0 + BLOCK, COLORS.lot); continue; }
      rect(x0, z0, x0 + BLOCK, z0 + BLOCK, COLORS.sidewalk);
      const inset = SIDEWALK;
      rect(x0 + inset, z0 + inset, x0 + BLOCK - inset, z0 + BLOCK - inset, COLORS[type] || COLORS.block);
      if (type === 'park') rect(x0 + BLOCK / 2 + 7, z0 + BLOCK / 2 + 9, x0 + BLOCK / 2 + 23, z0 + BLOCK / 2 + 21, COLORS.water); // pond
      if (type === 'plaza') rect(x0 + BLOCK / 2 - 13, z0 + BLOCK / 2 + 3, x0 + BLOCK / 2 - 3, z0 + BLOCK / 2 + 13, COLORS.water);
      if (type === 'canal') rect(CANAL_X - CANAL_W / 2, z0 + SIDEWALK, CANAL_X + CANAL_W / 2, z0 + BLOCK - SIDEWALK, COLORS.water);
    }
  }
  // Centre lines.
  g.strokeStyle = COLORS.roadLine;
  g.lineWidth = Math.max(1, s * 0.5);
  g.setLineDash([s * 4, s * 4]);
  g.beginPath();
  for (const l of L) {
    g.moveTo(X(l), X(-EDGE)); g.lineTo(X(l), X(EDGE));
    g.moveTo(X(-EDGE), X(l)); g.lineTo(X(EDGE), X(l));
  }
  path.forEach(([x, z], k) => (k ? g.lineTo(X(x), X(z)) : g.moveTo(X(x), X(z))));
  g.stroke();
  g.setLineDash([]);
  // Service forecourts and their driveways.
  for (const p of places) {
    rect(p.rect.x0, p.rect.z0, p.rect.x1, p.rect.z1, COLORS.pad);
    g.strokeStyle = p.color + '99';
    g.lineWidth = 1.5;
    g.strokeRect(X(p.rect.x0), X(p.rect.z0), (p.rect.x1 - p.rect.x0) * s, (p.rect.z1 - p.rect.z0) * s);
  }
  return { canvas, s, W, size };
}

/** A place icon: coloured disc with the place's letter. */
export function drawPlaceIcon(g, place, x, y, r, highlight = false) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = place.color;
  g.fill();
  g.lineWidth = highlight ? 3 : 1.5;
  g.strokeStyle = highlight ? '#ffffff' : 'rgba(6,18,26,0.9)';
  g.stroke();
  g.fillStyle = '#06121a';
  g.font = `800 ${Math.round(r * 1.15)}px Inter, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(place.letter, x, y + r * 0.05);
}

/** Player arrow pointing along `angle` (radians, 0 = up, clockwise). */
export function drawPlayerArrow(g, x, y, angle, size) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.beginPath();
  g.moveTo(0, -size);
  g.lineTo(size * 0.72, size * 0.8);
  g.lineTo(0, size * 0.38);
  g.lineTo(-size * 0.72, size * 0.8);
  g.closePath();
  g.fillStyle = '#ffffff';
  g.shadowColor = 'rgba(0,0,0,0.6)';
  g.shadowBlur = 4;
  g.fill();
  g.shadowBlur = 0;
  g.lineWidth = 2;
  g.strokeStyle = '#ff6a3d';
  g.stroke();
  g.restore();
}

/** Destination flag (a pin). */
export function drawPin(g, x, y, size, color = '#ff4d6d') {
  g.beginPath();
  g.moveTo(x, y);
  g.bezierCurveTo(x - size * 0.9, y - size * 0.9, x - size * 0.7, y - size * 1.9, x, y - size * 1.9);
  g.bezierCurveTo(x + size * 0.7, y - size * 1.9, x + size * 0.9, y - size * 0.9, x, y);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = '#06121a';
  g.stroke();
  g.beginPath();
  g.arc(x, y - size * 1.25, size * 0.3, 0, Math.PI * 2);
  g.fillStyle = '#fff';
  g.fill();
}

/** Route polyline in the current transform; `P(x, z)` maps world to canvas units. */
export function drawRoute(g, points, P, width) {
  if (!points || points.length < 2) return;
  g.lineJoin = g.lineCap = 'round';
  for (const [w, c] of [[width + 3, COLORS.routeEdge], [width, COLORS.route]]) {
    g.beginPath();
    points.forEach((p, k) => {
      const [x, y] = P(p.x, p.z);
      if (k) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    g.lineWidth = w;
    g.strokeStyle = c;
    g.stroke();
  }
}
