// Night Mail — Lantern Coast: shared constants for the whole game.
// One place for the numbers every other module agrees on: world size, the
// runway, the flight model's limits and the night palette.

export const WORLD = {
  size: 5200,          // metres across the square heightfield
  grid: 150,           // terrain vertices per side
  seaLevel: 0,
  ceiling: 950,        // soft altitude cap, metres
};

export const RUNWAY = {
  x: -1150, z: 620,    // centre of the strip, on the flat harbour bench
  heading: 0.62,       // radians, direction of take-off (toward the bay)
  length: 620,
  width: 42,
  elevation: 14,
};

export const LIGHTHOUSE = { x: 1380, z: -980, base: 46, height: 74 };
export const TOWN = { x: -760, z: 240, radius: 620 };

export const PLANE = {
  maxSpeed: 96,        // m/s at full throttle, level
  stallSpeed: 21,      // m/s, below this the wing lets go
  rotateSpeed: 27,     // m/s, where the nose can lift on the roll
  cruiseThrottle: 0.62,
  fuelCapacity: 100,   // percent; a sortie burns roughly a third
  fuelBurn: 0.16,      // percent per second at full throttle
  hullMax: 100,
};

export const WIND = { base: 3.2, gust: 2.4, storm: 11 };

export const PALETTE = {
  skyTop: [0.012, 0.025, 0.075],
  skyHorizon: [0.13, 0.19, 0.34],
  moonGlow: [0.75, 0.82, 0.95],
  sea: [0.035, 0.10, 0.19],
  seaGlitter: [0.55, 0.65, 0.85],
  sand: [0.34, 0.29, 0.21],
  grass: [0.09, 0.22, 0.14],
  pine: [0.05, 0.15, 0.11],
  rock: [0.24, 0.24, 0.28],
  snow: [0.72, 0.78, 0.90],
  lantern: [1.0, 0.62, 0.22],
  ring: [1.0, 0.72, 0.25],
  ringNext: [1.0, 0.45, 0.12],
  runwayLight: [0.65, 0.85, 1.0],
  padLight: [0.35, 1.0, 0.62],
};

export const MISSIONS = [
  {
    id: 'rings',
    name: 'Lantern Route',
    brief: 'Thread the 8 harbour lanterns in order, then bring her home.',
    goal: 'rings',
  },
  {
    id: 'mail',
    name: 'Mail Drop Run',
    brief: 'Five villages wait in the dark. Drop a parcel on each green pad (Space).',
    goal: 'drops',
  },
  {
    id: 'storm',
    name: 'Crosswind Landing',
    brief: 'A squall is crossing the bay. One approach, one landing, keep her straight.',
    goal: 'landing',
  },
  {
    id: 'free',
    name: 'Free Flight',
    brief: 'The coast is yours. Chase the lighthouse beam.',
    goal: 'free',
  },
];

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
export function headingDeg(yaw) {
  // Yaw is compass-style: 0 = north (-Z), growing clockwise toward east.
  let d = Math.round((yaw * 180) / Math.PI) % 360;
  if (d < 0) d += 360;
  return d;
}
