// Hand-written WebGL renderer: no library, three small shaders (lit mesh,
// glowing points, gradient sky) and merged static geometry, so the whole
// coast draws in a dozen calls and holds 60 fps on modest hardware.

import { PALETTE, LIGHTHOUSE, clamp } from './config.js';
import { MeshBuilder } from './world.js';

// ---------- matrix helpers (column-major, like WebGL expects) ----------
export function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1,
          0, 0, 2 * far * near * nf, 0];
}
export function multiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] +
                   a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

export function lookAt(eye, target, up) {
  const z = norm(sub(eye, target));
  const x = norm(cross(up, z));
  const y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
          -x[0] * eye[0] - x[1] * eye[1] - x[2] * eye[2],
          -y[0] * eye[0] - y[1] * eye[1] - y[2] * eye[2],
          -z[0] * eye[0] - z[1] * eye[1] - z[2] * eye[2], 1];
}

// Model matrix from a position and an orthonormal basis (right, up, back).
export function basisMatrix(pos, right, up, back, scale = 1) {
  return [right[0] * scale, right[1] * scale, right[2] * scale, 0,
          up[0] * scale, up[1] * scale, up[2] * scale, 0,
          back[0] * scale, back[1] * scale, back[2] * scale, 0,
          pos[0], pos[1], pos[2], 1];
}
export function translateMatrix(x, y, z, scale = 1) {
  return basisMatrix([x, y, z], [1, 0, 0], [0, 1, 0], [0, 0, 1], scale);
}
export function yawMatrix(x, y, z, yaw, scale = 1) {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  return basisMatrix([x, y, z], [c, 0, s], [0, 1, 0], [-s, 0, c], scale);
}

// Flight orientation: yaw compass-style, pitch nose-up positive, roll
// right-wing-down positive. Returns the plane's basis vectors.
export function flightBasis(yaw, pitch, roll) {
  const fwd = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch),
               -Math.cos(yaw) * Math.cos(pitch)];
  const right0 = [Math.cos(yaw), 0, Math.sin(yaw)];
  const up0 = cross(right0, fwd);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const right = [right0[0] * cr - up0[0] * sr, right0[1] * cr - up0[1] * sr,
                 right0[2] * cr - up0[2] * sr];
  const up = [right0[0] * sr + up0[0] * cr, right0[1] * sr + up0[1] * cr,
              right0[2] * sr + up0[2] * cr];
  return { fwd, right, up, back: [-fwd[0], -fwd[1], -fwd[2]] };
}

// ---------- shaders ----------
const MESH_VERT = `
attribute vec3 aPos; attribute vec3 aCol; attribute vec3 aNor; attribute float aGlow;
uniform mat4 uMVP; uniform mat4 uModel;
varying vec3 vCol; varying vec3 vNor; varying vec3 vWorld; varying float vGlow;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz; vCol = aCol; vGlow = aGlow;
  vNor = normalize(mat3(uModel) * aNor);
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;
const MESH_FRAG = `
precision mediump float;
varying vec3 vCol; varying vec3 vNor; varying vec3 vWorld; varying float vGlow;
uniform vec3 uCam; uniform float uTime; uniform float uAlpha;
uniform vec3 uTint; uniform float uFog; uniform float uGlowBoost;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 n = normalize(vNor);
  vec3 moonDir = normalize(vec3(0.55, 0.62, -0.45));
  float diff = max(dot(n, moonDir), 0.0);
  float hemi = 0.60 + 0.34 * (n.y * 0.5 + 0.5);
  vec3 col = vCol * uTint * (hemi + diff * 1.0);
  col += vCol * uTint * (vGlow + uGlowBoost);
  // Moon glitter path on the sea.
  if (vWorld.y < 0.6 && n.y > 0.9) {
    vec2 cell = floor(vWorld.xz * 0.16);
    float sparkle = step(0.93, hash(cell + floor(uTime * 1.6)));
    vec3 viewDir = normalize(vWorld - uCam);
    float path = pow(max(dot(reflect(viewDir, n), moonDir), 0.0), 24.0);
    col += vec3(0.62, 0.72, 0.95) * (path * 0.55 + sparkle * path * 1.4);
    col += vec3(0.05, 0.09, 0.16) * hash(cell * 0.37);
  }
  float dist = length(vWorld - uCam);
  float fogF = 1.0 - exp(-dist * 0.00016 * uFog);
  vec3 fogCol = vec3(0.10, 0.15, 0.28);
  col = mix(col, fogCol, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(col, uAlpha);
}`;
const POINT_VERT = `
attribute vec3 aPos; attribute vec3 aCol; attribute float aSize; attribute float aPhase;
uniform mat4 uMVP; uniform vec3 uCam; uniform float uTime; uniform float uScale;
varying vec3 vCol; varying float vFade;
void main() {
  vec4 clip = uMVP * vec4(aPos, 1.0);
  float dist = max(length(aPos - uCam), 1.0);
  float twinkle = 0.82 + 0.18 * sin(uTime * 2.4 + aPhase * 7.0);
  gl_PointSize = clamp(aSize * uScale * twinkle / dist, 1.0, 42.0);
  vFade = clamp(2600.0 / (dist + 260.0), 0.12, 1.0);
  vCol = aCol * twinkle;
  gl_Position = clip;
}`;
const POINT_FRAG = `
precision mediump float;
varying vec3 vCol; varying float vFade;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.06, length(d));
  gl_FragColor = vec4(vCol, a * vFade);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src); gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(sh));
  }
  return sh;
}
function program(gl, vert, frag) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vert));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(p);
  return p;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    this.meshProg = program(gl, MESH_VERT, MESH_FRAG);
    this.pointProg = program(gl, POINT_VERT, POINT_FRAG);
    this.buffers = new Map();
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.floor(this.canvas.clientWidth * dpr);
    const h = Math.floor(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
    this.aspect = w / h;
    this.pixelScale = h * 1.15;
  }

  uploadMesh(name, builder) {
    const gl = this.gl;
    const make = (data) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      return buf;
    };
    this.buffers.set(name, {
      kind: 'mesh', count: builder.vertexCount,
      pos: make(builder.pos), col: make(builder.col),
      nor: make(builder.nor), glow: make(builder.glow),
    });
  }

  uploadPoints(name, builder, dynamic = false) {
    const gl = this.gl;
    const make = (data) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data),
                    dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      return buf;
    };
    this.buffers.set(name, {
      kind: 'points', count: builder.count, dynamic,
      pos: make(builder.pos), col: make(builder.col),
      size: make(builder.size), phase: make(builder.phase),
    });
  }

  updatePoints(name, builder) {
    const gl = this.gl;
    const entry = this.buffers.get(name);
    if (!entry) { this.uploadPoints(name, builder, true); return; }
    const fill = (buf, data) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    };
    fill(entry.pos, builder.pos); fill(entry.col, builder.col);
    fill(entry.size, builder.size); fill(entry.phase, builder.phase);
    entry.count = builder.count;
  }

  begin(camPos, view, proj, time) {
    const gl = this.gl;
    this.camPos = camPos; this.time = time;
    this.viewProj = multiply(proj, view);
    gl.clearColor(PALETTE.skyHorizon[0], PALETTE.skyHorizon[1], PALETTE.skyHorizon[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  drawMesh(name, model, opts = {}) {
    const gl = this.gl, entry = this.buffers.get(name);
    if (!entry || entry.count === 0) return;
    const prog = this.meshProg;
    gl.useProgram(prog);
    const bind = (attr, buf, size) => {
      const loc = gl.getAttribLocation(prog, attr);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind('aPos', entry.pos, 3); bind('aCol', entry.col, 3);
    bind('aNor', entry.nor, 3); bind('aGlow', entry.glow, 1);
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uMVP'), false,
                        multiply(this.viewProj, model));
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uModel'), false, model);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uCam'), this.camPos);
    gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), this.time);
    gl.uniform1f(gl.getUniformLocation(prog, 'uAlpha'), opts.alpha ?? 1);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uTint'), opts.tint ?? [1, 1, 1]);
    gl.uniform1f(gl.getUniformLocation(prog, 'uFog'), opts.fog ?? 1);
    gl.uniform1f(gl.getUniformLocation(prog, 'uGlowBoost'), opts.glowBoost ?? 0);
    if (opts.additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    if (opts.noDepthWrite) gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, entry.count);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  drawPoints(name, model = null) {
    const gl = this.gl, entry = this.buffers.get(name);
    if (!entry || entry.count === 0) return;
    const prog = this.pointProg;
    gl.useProgram(prog);
    const bind = (attr, buf, size) => {
      const loc = gl.getAttribLocation(prog, attr);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bind('aPos', entry.pos, 3); bind('aCol', entry.col, 3);
    bind('aSize', entry.size, 1); bind('aPhase', entry.phase, 1);
    const mvp = model ? multiply(this.viewProj, model) : this.viewProj;
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uMVP'), false, mvp);
    gl.uniform3fv(gl.getUniformLocation(prog, 'uCam'), this.camPos);
    gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), this.time);
    gl.uniform1f(gl.getUniformLocation(prog, 'uScale'), this.pixelScale);
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, entry.count);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
}

// ---------- shared dynamic geometry ----------

// Gradient sky dome, drawn around the camera with fog off.
export function buildSkyDome() {
  const mesh = new MeshBuilder();
  const rings = 12, segs = 24, radius = 8500;
  for (let j = 0; j < rings; j++) {
    const e0 = (j / rings) * Math.PI * 0.52, e1 = ((j + 1) / rings) * Math.PI * 0.52;
    const mixC = (e) => {
      const t = clamp(e / (Math.PI * 0.5), 0, 1);
      return [0, 1, 2].map((i) => PALETTE.skyHorizon[i] +
        (PALETTE.skyTop[i] - PALETTE.skyHorizon[i]) * Math.pow(t, 0.6));
    };
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const p = (a, e) => [Math.cos(a) * Math.cos(e) * radius,
                           Math.sin(e) * radius - 120,
                           Math.sin(a) * Math.cos(e) * radius];
      // Wound inward so the inside faces the camera.
      mesh.quad(p(a1, e0), p(a0, e0), p(a0, e1), p(a1, e1), mixC((e0 + e1) / 2), 0.10);
    }
  }
  return mesh;
}

// The mail plane: cream fuselage, red trim, high wing, spatted wheels.
// Nose points along local -Z, wings along X, up is +Y. About 11 m long.
export function buildPlaneMesh() {
  const mesh = new MeshBuilder();
  const cream = [0.92, 0.86, 0.72], red = [0.72, 0.16, 0.13];
  const dark = [0.10, 0.11, 0.14], glass = [0.35, 0.55, 0.75];
  // Fuselage in tapering sections, nose to tail.
  const sections = [
    [-5.4, 0.55, 0.1], [-4.4, 0.95, 0.15], [-2.6, 1.05, 0.2],
    [0.4, 0.95, 0.25], [2.8, 0.62, 0.45], [4.8, 0.34, 0.65], [5.6, 0.16, 0.78],
  ];
  for (let i = 0; i < sections.length - 1; i++) {
    const [z0, r0, y0] = sections[i], [z1, r1, y1] = sections[i + 1];
    const ring = (z, r, y) => [
      [0, y + r, z], [r, y + r * 0.35, z], [r * 0.8, y - r * 0.7, z],
      [0, y - r, z], [-r * 0.8, y - r * 0.7, z], [-r, y + r * 0.35, z],
    ];
    const a = ring(z0, r0, y0), b = ring(z1, r1, y1);
    for (let k = 0; k < 6; k++) {
      const k2 = (k + 1) % 6;
      mesh.quad(a[k], a[k2], b[k2], b[k], i === 0 ? red : cream, 0.06);
    }
  }
  // Canopy and cabin windows band.
  mesh.box(0, 1.32, -1.5, 1.35, 0.85, 2.5, 0, glass, 0.55);
  mesh.box(0, 0.95, 0.7, 1.72, 0.55, 1.7, 0, [1.0, 0.78, 0.42], 0.8);
  // High wing with red tips, slight dihedral via two panels.
  for (const side of [-1, 1]) {
    const inner = [side * 0.7, 1.62, -1.15], outer = [side * 7.6, 2.05, -1.15];
    const chord = 2.3;
    mesh.quad([inner[0], inner[1], inner[2] - chord / 2],
              [outer[0], outer[1], outer[2] - chord / 2],
              [outer[0], outer[1], outer[2] + chord / 2],
              [inner[0], inner[1], inner[2] + chord / 2], cream, 0.05);
    mesh.quad([inner[0], inner[1] - 0.16, inner[2] + chord / 2],
              [outer[0], outer[1] - 0.16, outer[2] + chord / 2],
              [outer[0], outer[1] - 0.16, outer[2] - chord / 2],
              [inner[0], inner[1] - 0.16, inner[2] - chord / 2], cream, 0.02);
    mesh.box(side * 7.15, 2.02, -1.15, 1.1, 0.2, chord, 0, red, 0.1);
    // Wing strut down to the fuselage.
    mesh.box(side * 2.6, 0.55, -1.15, 0.14, 2.1, 0.3, 0, dark);
  }
  // Tailplane and fin with a red rudder.
  mesh.box(0, 0.95, 5.15, 4.6, 0.16, 1.5, 0, cream, 0.05);
  mesh.box(0, 1.85, 5.25, 0.16, 2.0, 1.6, 0, red, 0.1);
  // Engine cowling face and spinner.
  mesh.cylinder(0, 0.1, -5.55, 0.58, 0.35, 10, dark);
  mesh.box(0, 0.1, -5.95, 0.55, 0.55, 0.8, 0, red, 0.1);
  // Fixed gear with wheel spats.
  for (const side of [-1, 1]) {
    mesh.box(side * 1.25, -1.55, -2.5, 0.5, 1.15, 1.7, 0, red, 0.05);
    mesh.box(side * 0.95, -0.85, -2.5, 0.16, 1.1, 0.3, 0, dark);
  }
  mesh.box(0, -0.15, 5.35, 0.3, 0.7, 0.8, 0, dark);
  return mesh;
}

// Spinning propeller: two blades, drawn rotating; plus a translucent disc.
export function buildPropMesh() {
  const mesh = new MeshBuilder();
  mesh.box(0, 0, 0, 0.34, 4.6, 0.1, 0, [0.16, 0.11, 0.08], 0.05);
  mesh.box(0, 2.05, 0, 0.36, 0.55, 0.11, 0, [0.95, 0.8, 0.3], 0.2);
  mesh.box(0, -2.05, 0, 0.36, 0.55, 0.11, 0, [0.95, 0.8, 0.3], 0.2);
  return mesh;
}
export function buildDiscMesh(radius, color, glow) {
  const mesh = new MeshBuilder();
  const segs = 28;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    mesh.tri([0, 0, 0], [Math.cos(a0) * radius, Math.sin(a0) * radius, 0],
             [Math.cos(a1) * radius, Math.sin(a1) * radius, 0], color, glow);
  }
  return mesh;
}

// A glowing route ring: torus tube in the local XY plane, facing +Z.
export function buildRingMesh() {
  const mesh = new MeshBuilder();
  const R = 1, tube = 0.035, segs = 44, sides = 8;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    for (let k = 0; k < sides; k++) {
      const b0 = (k / sides) * Math.PI * 2, b1 = ((k + 1) / sides) * Math.PI * 2;
      const p = (a, b) => [
        Math.cos(a) * (R + Math.cos(b) * tube),
        Math.sin(a) * (R + Math.cos(b) * tube),
        Math.sin(b) * tube,
      ];
      mesh.quad(p(a0, b0), p(a1, b0), p(a1, b1), p(a0, b1), [1, 1, 1], 1.0);
    }
  }
  return mesh;
}

// Lighthouse beam: a long translucent cone, apex at origin, opening +X.
export function buildBeamMesh() {
  const mesh = new MeshBuilder();
  const length = 980, radius = 82, segs = 20;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    mesh.tri([0, 0, 0],
             [length, Math.cos(a0) * radius, Math.sin(a0) * radius],
             [length, Math.cos(a1) * radius, Math.sin(a1) * radius],
             [1.0, 0.88, 0.55], 1.2);
  }
  return mesh;
}

// One soft cloud puff: a squashed sphere, drawn translucent.
export function buildCloudMesh() {
  const mesh = new MeshBuilder();
  const lat = 7, lon = 12;
  const p = (la, lo) => [
    Math.cos(la) * Math.cos(lo), Math.sin(la) * 0.34, Math.cos(la) * Math.sin(lo),
  ];
  for (let j = 0; j < lat; j++) {
    const la0 = -Math.PI / 2 + (j / lat) * Math.PI;
    const la1 = -Math.PI / 2 + ((j + 1) / lat) * Math.PI;
    for (let i = 0; i < lon; i++) {
      const lo0 = (i / lon) * Math.PI * 2, lo1 = ((i + 1) / lon) * Math.PI * 2;
      mesh.quad(p(la0, lo0), p(la0, lo1), p(la1, lo1), p(la1, lo0),
                [0.34, 0.40, 0.56], 0.18);
    }
  }
  return mesh;
}

export function lampPosition() {
  return [LIGHTHOUSE.x, LIGHTHOUSE.base + LIGHTHOUSE.height + 9, LIGHTHOUSE.z];
}
