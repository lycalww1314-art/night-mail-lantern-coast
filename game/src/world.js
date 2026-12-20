// The Lantern Coast itself: one analytic heightfield that the renderer,
// the collision check and the minimap all read, plus the static night
// scenery merged into a handful of draw calls (town, pines, lighthouse,
// runway). Everything is placed by a seeded rng so the coast never moves.

import { WORLD, RUNWAY, LIGHTHOUSE, TOWN, PALETTE, clamp, lerp, smoothstep } from './config.js';
import { makeRng, makeNoise } from './random.js';

const noise = makeNoise(20261220);
const detail = makeNoise(777);

// Height of the land at (x, z). Sea level is 0; the bay opens to the east,
// hills rise to the north-west, and a flat bench holds town and runway.
export function terrainHeight(x, z) {
  const dx = (x + 500) / 2400, dz = z / 2050;
  const land = smoothstep(1.15, 0.55, dx * dx + dz * dz);
  const hills = Math.pow(noise.fbm(x * 0.00045 + 9, z * 0.00045 + 3, 4), 1.6);
  const ridge = smoothstep(400, -1900, x) * smoothstep(900, -1500, z);
  let h = -26 + land * (26 + hills * 330 + ridge * 260);
  h += detail.fbm(x * 0.004, z * 0.004, 3) * 7 * land;
  // Harbour bench: flatten around town and the runway strip.
  const bench = Math.max(
    smoothstep(950, 420, Math.hypot(x - TOWN.x, z - TOWN.z)),
    smoothstep(720, 300, Math.hypot(x - RUNWAY.x, z - RUNWAY.z)),
  );
  h = lerp(h, RUNWAY.elevation, bench * 0.96);
  // Lighthouse point: a rocky knoll reaching into the bay.
  const lh = Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z);
  h = Math.max(h, lerp(LIGHTHOUSE.base, -20, smoothstep(60, 420, lh)));
  // Approach corridor south-west of the threshold stays low and clear.
  const ax = x - (RUNWAY.x - Math.sin(RUNWAY.heading) * 900);
  const az = z - (RUNWAY.z + Math.cos(RUNWAY.heading) * 900);
  const corridor = smoothstep(620, 180, Math.hypot(ax, az));
  h = lerp(h, 6, corridor * 0.85);
  return h;
}

export function groundHeight(x, z) {
  return Math.max(terrainHeight(x, z), WORLD.seaLevel);
}

// ---- tiny merged-mesh builder: flat-shaded triangles, colour + glow ----
export class MeshBuilder {
  constructor() { this.pos = []; this.col = []; this.nor = []; this.glow = []; }
  tri(a, b, c, color, glow = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    if (len < 1e-6) { nx = 0; ny = 1; nz = 0; } else { nx /= len; ny /= len; nz /= len; }
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(color[0], color[1], color[2]);
      this.nor.push(nx, ny, nz);
      this.glow.push(glow);
    }
  }
  quad(a, b, c, d, color, glow = 0) { this.tri(a, b, c, color, glow); this.tri(a, c, d, color, glow); }
  // Axis-aligned box rotated by yaw around its centre.
  box(cx, cy, cz, w, h, d, yaw, color, glow = 0, roofColor = null) {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const corner = (lx, ly, lz) => [cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c];
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const p = [
      corner(-hw, -hh, -hd), corner(hw, -hh, -hd), corner(hw, -hh, hd), corner(-hw, -hh, hd),
      corner(-hw, hh, -hd), corner(hw, hh, -hd), corner(hw, hh, hd), corner(-hw, hh, hd),
    ];
    this.quad(p[4], p[5], p[6], p[7], roofColor || color, glow);
    this.quad(p[0], p[3], p[2], p[1], color, glow);
    this.quad(p[0], p[1], p[5], p[4], color, glow);
    this.quad(p[1], p[2], p[6], p[5], color, glow);
    this.quad(p[2], p[3], p[7], p[6], color, glow);
    this.quad(p[3], p[0], p[4], p[7], color, glow);
    return p;
  }
  cone(cx, cy, cz, r, h, sides, color, glow = 0) {
    const tip = [cx, cy + h, cz];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      this.tri([cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r],
               [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r], tip, color, glow);
    }
  }
  cylinder(cx, cy, cz, r, h, sides, color, glow = 0) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const p = (a, y) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
      this.quad(p(a0, cy), p(a1, cy), p(a1, cy + h), p(a0, cy + h), color, glow);
      this.tri([cx, cy + h, cz], p(a0, cy + h), p(a1, cy + h), color, glow);
    }
  }
  get vertexCount() { return this.pos.length / 3; }
}

// Glowing points: windows, lanterns, runway lights, stars.
export class PointBuilder {
  constructor() { this.pos = []; this.col = []; this.size = []; this.phase = []; }
  add(x, y, z, color, size, phase = 0) {
    this.pos.push(x, y, z);
    this.col.push(color[0], color[1], color[2]);
    this.size.push(size); this.phase.push(phase);
  }
  get count() { return this.size.length; }
}

function terrainColor(x, z, h, slope) {
  const n = detail.noise2(x * 0.01, z * 0.01);
  let c;
  if (h < 2.5) c = PALETTE.sand;
  else if (h > 300) c = PALETTE.snow;
  else if (slope > 0.55 || h > 210) c = PALETTE.rock;
  else c = n > 0.55 ? PALETTE.pine : PALETTE.grass;
  const shade = 0.85 + n * 0.4;
  return [c[0] * shade, c[1] * shade, c[2] * shade];
}

export function buildTerrain() {
  const mesh = new MeshBuilder();
  const { size, grid } = WORLD;
  const step = size / grid, half = size / 2;
  const heights = [];
  for (let j = 0; j <= grid; j++) {
    heights.push([]);
    for (let i = 0; i <= grid; i++) {
      heights[j].push(terrainHeight(-half + i * step, -half + j * step));
    }
  }
  for (let j = 0; j < grid; j++) {
    for (let i = 0; i < grid; i++) {
      const x0 = -half + i * step, z0 = -half + j * step;
      const h00 = heights[j][i], h10 = heights[j][i + 1];
      const h01 = heights[j + 1][i], h11 = heights[j + 1][i + 1];
      const hAvg = (h00 + h10 + h01 + h11) / 4;
      if (hAvg < -4) continue; // under the sea plane, skip
      const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / step;
      const c = terrainColor(x0 + step / 2, z0 + step / 2, hAvg, slope);
      mesh.quad([x0, h00, z0], [x0 + step, h10, z0],
                [x0 + step, h11, z0 + step], [x0, h01, z0 + step], c);
    }
  }
  return mesh;
}

export function buildSea() {
  const mesh = new MeshBuilder();
  const s = WORLD.size * 1.6;
  mesh.quad([-s, 0, -s], [s, 0, -s], [s, 0, s], [-s, 0, s], PALETTE.sea);
  return mesh;
}

// Town, harbour, pines, lighthouse, runway: one static mesh + light points.
export function buildStatics() {
  const mesh = new MeshBuilder();
  const lights = new PointBuilder();
  const rng = makeRng(4242);

  // Harbour town: warm-windowed houses clustered on the bench.
  const wallTones = [[0.26, 0.21, 0.19], [0.30, 0.24, 0.19], [0.21, 0.21, 0.26], [0.33, 0.26, 0.21]];
  const roofTones = [[0.10, 0.06, 0.07], [0.07, 0.08, 0.12], [0.13, 0.08, 0.06]];
  for (let i = 0; i < 240; i++) {
    const a = rng() * Math.PI * 2, r = Math.pow(rng(), 0.6) * TOWN.radius;
    const x = TOWN.x + Math.cos(a) * r, z = TOWN.z + Math.sin(a) * r * 0.8;
    const h = terrainHeight(x, z);
    if (h < 4 || h > 60) continue;
    if (Math.hypot(x - RUNWAY.x, z - RUNWAY.z) < 330) continue;
    const w = 16 + rng() * 26, d = 14 + rng() * 22, bh = 10 + rng() * 30;
    const yaw = rng() * Math.PI;
    mesh.box(x, h + bh / 2 - 1, z, w, bh, d, yaw,
             wallTones[(rng() * wallTones.length) | 0], 0,
             roofTones[(rng() * roofTones.length) | 0]);
    const windows = 3 + ((rng() * 9) | 0);
    for (let k = 0; k < windows; k++) {
      const side = rng() < 0.5 ? 1 : -1;
      const lx = (rng() - 0.5) * w * 0.8, ly = 3 + rng() * (bh - 5);
      const s = Math.sin(yaw), c = Math.cos(yaw), lz = side * (d / 2 + 0.4);
      lights.add(x + lx * c + lz * s, h + ly, z - lx * s + lz * c,
                 rng() < 0.85 ? PALETTE.lantern : [0.75, 0.85, 1.0], 3.6, rng() * 6.28);
    }
  }
  // Street lanterns along the harbour arc and the town lanes.
  for (let i = 0; i < 130; i++) {
    const a = rng() * Math.PI * 2, r = 120 + rng() * 560;
    const x = TOWN.x + Math.cos(a) * r, z = TOWN.z + Math.sin(a) * r * 0.8;
    const h = terrainHeight(x, z);
    if (h < 3) continue;
    lights.add(x, h + 6, z, PALETTE.lantern, 4.6, rng() * 6.28);
  }
  // Pine forest on the hills.
  for (let i = 0; i < 1500; i++) {
    const x = (rng() - 0.5) * WORLD.size * 0.92;
    const z = (rng() - 0.5) * WORLD.size * 0.92;
    const h = terrainHeight(x, z);
    if (h < 18 || h > 280) continue;
    if (Math.hypot(x - TOWN.x, z - TOWN.z) < 560) continue;
    if (Math.hypot(x - RUNWAY.x, z - RUNWAY.z) < 460) continue;
    const th = 13 + rng() * 16;
    mesh.cone(x, h - 1, z, th * 0.34, th, 6,
              [0.025 + rng() * 0.02, 0.075 + rng() * 0.04, 0.055]);
  }
  // Lighthouse: banded tower, gallery, lamp room.
  const { x: lx, z: lz, base, height } = LIGHTHOUSE;
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    mesh.cylinder(lx, base + (height * i) / bands, lz,
                  11 - i * 0.9, height / bands + 0.5, 12,
                  i % 2 ? [0.55, 0.16, 0.14] : [0.78, 0.76, 0.72], 0.12);
  }
  mesh.cylinder(lx, base + height, lz, 8.5, 5, 12, [0.12, 0.12, 0.15]);
  mesh.cylinder(lx, base + height + 5, lz, 5.5, 8, 8, [1.0, 0.85, 0.45], 1.6);
  mesh.cone(lx, base + height + 13, lz, 7.5, 7, 8, [0.10, 0.10, 0.13]);
  lights.add(lx, base + height + 9, lz, [1.0, 0.88, 0.5], 16, 0);
  // Keeper's cottage with two lit windows.
  mesh.box(lx - 34, base + 6, lz + 18, 30, 13, 20, 0.4, [0.6, 0.57, 0.5], 0.05, [0.3, 0.1, 0.09]);
  lights.add(lx - 40, base + 7, lz + 29, PALETTE.lantern, 3, 1.2);
  lights.add(lx - 27, base + 7, lz + 30, PALETTE.lantern, 3, 3.4);

  buildRunway(mesh, lights);
  return { mesh, lights };
}

function buildRunway(mesh, lights) {
  const { x, z, heading, length, width, elevation } = RUNWAY;
  const fx = Math.sin(heading), fz = -Math.cos(heading);   // along strip
  const rx = Math.cos(heading), rz = Math.sin(heading);    // across strip
  const at = (along, across, y) => [
    x + fx * along + rx * across, y, z + fz * along + rz * across,
  ];
  const y = elevation + 0.6;
  mesh.quad(at(-length / 2, -width / 2, y), at(length / 2, -width / 2, y),
            at(length / 2, width / 2, y), at(-length / 2, width / 2, y),
            [0.17, 0.18, 0.21]);
  // Centreline dashes and threshold bars, faintly glowing paint.
  for (let a = -length / 2 + 40; a < length / 2 - 30; a += 56) {
    mesh.quad(at(a, -1.4, y + 0.15), at(a + 26, -1.4, y + 0.15),
              at(a + 26, 1.4, y + 0.15), at(a, 1.4, y + 0.15), [0.75, 0.78, 0.8], 0.25);
  }
  for (const end of [-1, 1]) {
    for (let k = -2; k <= 2; k++) {
      const a = end * (length / 2 - 26);
      mesh.quad(at(a - 12, k * 7.5 - 2, y + 0.15), at(a + 12, k * 7.5 - 2, y + 0.15),
                at(a + 12, k * 7.5 + 2, y + 0.15), at(a - 12, k * 7.5 + 2, y + 0.15),
                [0.8, 0.82, 0.85], 0.3);
    }
  }
  // Edge lights and the approach light line reaching over the water-meadow.
  for (let a = -length / 2; a <= length / 2; a += 44) {
    for (const side of [-1, 1]) {
      const p = at(a, side * (width / 2 + 3), y + 1.6);
      lights.add(p[0], p[1], p[2], PALETTE.runwayLight, 4.4, a * 0.01);
    }
  }
  for (let i = 1; i <= 7; i++) {
    const p = at(-length / 2 - i * 62, 0, y + 1.2 + i * 0.4);
    lights.add(p[0], p[1], p[2], [1.0, 0.9, 0.6], 4.2, i * 0.7);
    const q = at(-length / 2 - i * 62, -14, y + 1.2);
    const r = at(-length / 2 - i * 62, 14, y + 1.2);
    lights.add(q[0], q[1], q[2], PALETTE.runwayLight, 2.4, i);
    lights.add(r[0], r[1], r[2], PALETTE.runwayLight, 2.4, i + 2);
  }
  // Small terminal hut and windsock pole beside the apron.
  const hut = at(-length / 2 + 90, width / 2 + 42, elevation);
  mesh.box(hut[0], hut[1] + 7, hut[2], 44, 15, 26, heading, [0.22, 0.18, 0.15], 0.04, [0.1, 0.08, 0.09]);
  lights.add(hut[0], hut[1] + 9, hut[2], PALETTE.lantern, 4, 0.5);
}

// Route rings for the Lantern Route: a circuit of the coast, each ring
// hung at a safe clearance above whatever terrain is under it.
export function ringRoute() {
  const spots = [
    [-520, -260], [180, -720], [980, -820], [1560, -420],
    [1420, 420], [640, 880], [-180, 1080], [-980, 420],
  ];
  return spots.map(([x, z], i) => {
    const next = spots[(i + 1) % spots.length];
    return {
      x, z,
      y: Math.max(groundHeight(x, z) + 150, 185),
      yaw: Math.atan2(next[0] - x, -(next[1] - z)),
      radius: 46,
    };
  });
}

// Mail pads: five village greens with a lit target circle.
export function mailPads() {
  const spots = [
    [-300, -980, 'Pine Hollow'], [520, -420, 'Gull Cove'],
    [1180, 240, 'East Ferry'], [240, 1240, 'Marsh End'],
    [-1420, -420, 'High Pasture'],
  ];
  return spots.map(([x, z, name]) => ({
    x, z, name, y: groundHeight(x, z), radius: 58,
  }));
}

export function buildStars() {
  const pts = new PointBuilder();
  const rng = makeRng(99);
  for (let i = 0; i < 1400; i++) {
    const a = rng() * Math.PI * 2;
    const el = Math.asin(rng() * 0.98 + 0.02);
    const r = 9000;
    const bright = 0.9 + rng() * 1.5;
    pts.add(Math.cos(a) * Math.cos(el) * r, Math.sin(el) * r,
            Math.sin(a) * Math.cos(el) * r,
            [bright, bright, bright * (0.92 + rng() * 0.08)],
            3.2 + rng() * 4.5, rng() * 6.28);
  }
  return pts;
}

export function buildClouds() {
  const rng = makeRng(31337);
  const clouds = [];
  for (let i = 0; i < 26; i++) {
    clouds.push({
      x: (rng() - 0.5) * 6400, y: 640 + rng() * 300, z: (rng() - 0.5) * 6400,
      scale: 260 + rng() * 420, drift: 2 + rng() * 3, seed: rng() * 10,
    });
  }
  return clouds;
}

export { clamp };
