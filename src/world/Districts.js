import { GRID, CANAL_I, HALF, EDGE, SHORE_Z, HWY, PITCH } from './Layout.js';

/**
 * The city's neighbourhoods (original names). Each block (i = west->east, j = north->south) belongs to one,
 * and the district decides the block type and building style. The map, the minimap label and the
 * city builder all read this module, so they always agree.
 */
export const DISTRICTS = {
  downtown: { name: 'Downtown', color: '#3a4d74' },
  neon: { name: 'Neon Row', color: '#5a3a6e' },
  canal: { name: 'Canal Quarter', color: '#2f5f7a' },
  strand: { name: 'Coral Strand', color: '#7a5a3a' },
  ironworks: { name: 'Ironworks', color: '#4d4a44' },
  heights: { name: 'Maple Heights', color: '#3d5a3a' },
  oldtown: { name: 'Old Town', color: '#5a4a3d' },
  // outside the city grid
  beach: { name: 'Coral Beach', color: '#b89a62' },
  harbor: { name: 'Harbor', color: '#2f6f9a' },
  port: { name: 'Ironworks Port', color: '#4d4a44' },
  highway: { name: 'Coast Highway', color: '#56627a' },
  outskirts: { name: 'Outskirts', color: '#2a4a30' },
};

/** Special blocks: parks, the test lot and the landmark plaza. */
const SPECIAL = {
  '0,0': 'lot', // open asphalt lot with ramps and bumps (suspension testing)
  '1,5': 'park',
  '5,1': 'park',
  '4,5': 'plaza', // landmark tower and fountain
  '8,8': 'yard', // container yard
};

export function districtOf(i, j) {
  if (i === CANAL_I) return 'canal';
  if (i >= 8) return 'ironworks';
  if (j === 9 || (j === 8 && i <= 6)) return 'strand';
  if (i >= 3 && i <= 6 && j >= 3 && j <= 6) return 'downtown';
  if (i >= 2 && i <= 6 && j >= 2 && j <= 7) return 'neon';
  if (i <= 1) return 'heights';
  return 'oldtown';
}

/** Block type used by the builder: a building style, or a special block. */
export function blockType(i, j) {
  const sp = SPECIAL[`${i},${j}`];
  if (sp) return sp;
  const d = districtOf(i, j);
  return { downtown: 'downtown', neon: 'shops', canal: 'canal', strand: 'beachfront', ironworks: 'industrial', heights: 'residential', oldtown: 'midrise' }[d];
}

/** Blocks without lay-bys (no kerbside parking): open blocks and the canal promenades. */
export function noLayBys(i, j) {
  const t = blockType(i, j);
  return t === 'lot' || t === 'park' || t === 'plaza' || t === 'yard' || t === 'canal';
}

/** District id at a world position (outside the grid: beach, harbor, port, highway, outskirts). */
export function districtAt(x, z) {
  const inCity = Math.abs(x) <= EDGE && Math.abs(z) <= EDGE;
  if (inCity) {
    const i = Math.min(GRID - 1, Math.max(0, Math.floor((x + HALF) / PITCH)));
    const j = Math.min(GRID - 1, Math.max(0, Math.floor((z + HALF) / PITCH)));
    return districtOf(i, j);
  }
  const nearHwy = (Math.abs(x - HWY.x0) < 20 || Math.abs(x - HWY.x1) < 20 || Math.abs(z - HWY.z0) < 20 || Math.abs(z - HWY.z1) < 20)
    && x > HWY.x0 - 20 && x < HWY.x1 + 20 && z > HWY.z0 - 20 && z < HWY.z1 + 20;
  if (nearHwy) return 'highway';
  if (z > SHORE_Z) return 'harbor';
  if (z > EDGE) return x >= 250 ? 'port' : 'beach';
  return 'outskirts';
}

export const districtName = (x, z) => DISTRICTS[districtAt(x, z)].name;
