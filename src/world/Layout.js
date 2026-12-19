// City grid dimensions (shared by the city builder, the service places, the coast and the map).
export const ROAD = 16; // road width (2 lanes each way, 4 m lanes)
export const BLOCK = 72; // block size including sidewalks
export const PITCH = ROAD + BLOCK;
export const SIDEWALK = 3.5;
export const CURB = 0.15;
export const GRID = 10; // blocks per side (the city is GRID x GRID blocks, ~880 m across)

export const HALF = (GRID * PITCH) / 2; // ring road centreline
export const EDGE = HALF + ROAD / 2; // outer edge of the ring road / city slab

/** x coordinate of road line i (and z coordinate of road line j): lines 0..GRID. */
export const lineAt = (i) => i * PITCH - HALF;
/** Centre of block i along one axis. */
export const blockCentre = (i) => lineAt(i) + PITCH / 2;

// ---- Canal: runs north-south through block column CANAL_I and out to the sea ----
export const CANAL_I = 7;
export const CANAL_X = blockCentre(CANAL_I); // channel centreline
export const CANAL_W = 30; // water width
export const CANAL_DEPTH = 2.6; // water level below the street

// ---- Coast: beach along the south edge of the city, then the sea ----
export const SHORE_Z = EDGE + 62; // where the sand meets the sea wall
export const SEA_Y = -1.3; // water level

// ---- Coast Highway: a six-lane loop around the city (player roads; not used by AI traffic) ----
export const HWY = {
  w: 24, // carriageway width (3 lanes each way + shoulders)
  x0: -(EDGE + 95), x1: EDGE + 95, z0: -(EDGE + 95), z1: EDGE + 175, // centreline rectangle (south leg is out over the sea)
  r: 70, // corner radius
};
// Link roads from the ring road out to the highway: { axis along which they run, fixed coordinate, side }
export const HWY_LINKS = [
  { side: 'n', at: 0 },
  { side: 'w', at: 0 },
  { side: 'e', at: 0 },
  { side: 's', at: lineAt(2) + PITCH / 2 - PITCH, w: 16 }, // causeway from the beach across the water
];
export const WORLD_LIMIT = { x0: HWY.x0 - 70, x1: HWY.x1 + 70, z0: HWY.z0 - 70, z1: HWY.z1 + 60 };
