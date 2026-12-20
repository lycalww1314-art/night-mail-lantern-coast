// Night Mail — Lantern Coast: entry point. Wires the renderer, flight
// model, HUD, input and sound into one loop, and stages the screenshot
// poses when ?shot= asks for one.

import { PALETTE, clamp } from './config.js';
import {
  buildTerrain, buildSea, buildStatics, buildStars, buildClouds,
  PointBuilder, MeshBuilder,
} from './world.js';
import {
  Renderer, perspective, lookAt, multiply, basisMatrix, translateMatrix,
  yawMatrix, flightBasis, buildSkyDome, buildPlaneMesh, buildPropMesh,
  buildDiscMesh, buildRingMesh, buildBeamMesh, buildCloudMesh, lampPosition,
} from './render.js';
import { Flight } from './flight.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { SoundBank } from './audio.js';
import { shotPose } from './shots.js';

const canvas = document.getElementById('gl');
const renderer = new Renderer(canvas);
const flight = new Flight();
const sound = new SoundBank();

renderer.uploadMesh('sky', buildSkyDome());
renderer.uploadMesh('terrain', buildTerrain());
renderer.uploadMesh('sea', buildSea());
const statics = buildStatics();
renderer.uploadMesh('statics', statics.mesh);
renderer.uploadPoints('lights', statics.lights);
renderer.uploadPoints('stars', buildStars());
renderer.uploadMesh('plane', buildPlaneMesh());
renderer.uploadMesh('prop', buildPropMesh());
renderer.uploadMesh('propDisc', buildDiscMesh(2.35, [0.8, 0.75, 0.65], 0.4));
renderer.uploadMesh('ring', buildRingMesh());
renderer.uploadMesh('beam', buildBeamMesh());
renderer.uploadMesh('cloud', buildCloudMesh());
renderer.uploadMesh('moon', buildDiscMesh(1, [0.92, 0.95, 1.0], 1.15));
renderer.uploadMesh('moonHalo', buildDiscMesh(1, [0.45, 0.55, 0.85], 0.8));
const parcelMesh = new MeshBuilder();
parcelMesh.box(0, 0, 0, 1.5, 1.1, 1.5, 0, [0.72, 0.55, 0.34], 0.25);
parcelMesh.cone(0, 2.6, 0, 2.6, 1.3, 10, [0.95, 0.9, 0.8], 0.3);
renderer.uploadMesh('parcel', parcelMesh);
const clouds = buildClouds();

let cameraMode = 'chase';
const hud = new Hud((id) => {
  flight.reset(id);
  hud.setMission(id);
  flight.say('Throttle up with Shift. The lanterns are lit.', 4);
  sound.ensure();
});
hud.setMission('rings');

const params = new URLSearchParams(location.search);
const shot = shotPose(params.get('shot'), flight);
if (shot) {
  cameraMode = shot.camera;
  hud.setMission(flight.missionId);
  document.getElementById('help').classList.add('hidden');
}
let simTime = shot ? shot.time : 0;

let wheelThrottle = null;
const input = new Input(canvas, {
  onDrop: () => flight.dropParcel(),
  onCamera: () => {
    cameraMode = cameraMode === 'chase' ? 'cockpit' :
                 cameraMode === 'cockpit' ? 'orbit' : 'chase';
  },
  onRestart: () => { flight.reset(flight.missionId); hud.setMission(flight.missionId); },
  onMute: () => sound.toggleMute(),
  onHelp: () => document.getElementById('help').classList.toggle('hidden'),
  onWheel: (delta) => { wheelThrottle = clamp(flight.throttle + delta, 0, 1); },
  onFirstGesture: () => sound.ensure(),
});
window.addEventListener('keydown', () => sound.ensure(), { once: true });

// Exhaust puffs and ring bursts, as one dynamic point cloud.
const particles = [];
function spawnParticle(pos, vel, color, size, life) {
  particles.push({ pos: [...pos], vel, color, size, life, age: 0 });
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.age += dt;
    if (p.age > p.life) { particles.splice(i, 1); continue; }
    p.pos[0] += p.vel[0] * dt;
    p.pos[1] += p.vel[1] * dt;
    p.pos[2] += p.vel[2] * dt;
  }
  const pts = new PointBuilder();
  for (const p of particles) {
    const fade = 1 - p.age / p.life;
    pts.add(p.pos[0], p.pos[1], p.pos[2],
            [p.color[0] * fade, p.color[1] * fade, p.color[2] * fade],
            p.size * (1.6 - fade * 0.6), p.age * 3);
  }
  renderer.updatePoints('particles', pts);
}

function cameraFor(dt) {
  const basis = flight.basis;
  const pos = flight.pos;
  if (cameraMode === 'cockpit') {
    // Over the pilot's shoulder: canopy, nose and wing roots in frame,
    // runway or ring ahead — instruments are the HUD's job.
    const eye = [
      pos[0] - basis.fwd[0] * 11 + basis.up[0] * 9 + basis.right[0] * 4,
      pos[1] - basis.fwd[1] * 11 + basis.up[1] * 9 + basis.right[1] * 4,
      pos[2] - basis.fwd[2] * 11 + basis.up[2] * 9 + basis.right[2] * 4,
    ];
    const target = [pos[0] + basis.fwd[0] * 130 + basis.up[0] * -7,
                    pos[1] + basis.fwd[1] * 130 + basis.up[1] * -7,
                    pos[2] + basis.fwd[2] * 130 + basis.up[2] * -7];
    return { eye, target, up: basis.up };
  }
  if (cameraMode === 'orbit') {
    const a = simTime * 0.14;
    const eye = [pos[0] + Math.cos(a) * 46, pos[1] + 14, pos[2] + Math.sin(a) * 46];
    return { eye, target: pos, up: [0, 1, 0] };
  }
  // Chase: behind, above and a touch to starboard, lagging gently so
  // turns feel flown and the plane reads in three-quarter view.
  const dist = 52 + flight.speed * 0.17;
  const desired = [
    pos[0] - basis.fwd[0] * dist + basis.up[0] * 12 + basis.right[0] * 8,
    pos[1] - basis.fwd[1] * dist + basis.up[1] * 12 + 3,
    pos[2] - basis.fwd[2] * dist + basis.up[2] * 12 + basis.right[2] * 8,
  ];
  if (!cameraFor.smooth) cameraFor.smooth = desired;
  const k = shot ? 1 : Math.min(1, dt * 4.2);
  cameraFor.smooth = cameraFor.smooth.map((v, i) => v + (desired[i] - v) * k);
  const target = [pos[0] + basis.fwd[0] * 60, pos[1] + basis.fwd[1] * 60 + 2,
                  pos[2] + basis.fwd[2] * 60];
  return { eye: cameraFor.smooth, target, up: [0, 1, 0] };
}

function projectToScreen(point, view, proj) {
  const m = multiply(proj, view);
  const [x, y, z] = point;
  const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
  const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= 0) return { visible: false };
  const nx = cx / cw, ny = cy / cw;
  if (Math.abs(nx) > 1.05 || Math.abs(ny) > 1.05) return { visible: false };
  return {
    visible: true,
    x: (nx * 0.5 + 0.5) * canvas.clientWidth,
    y: (0.5 - ny * 0.5) * canvas.clientHeight,
    dist: Math.hypot(point[0] - flight.pos[0], point[1] - flight.pos[1],
                     point[2] - flight.pos[2]),
  };
}

function drawWorld(view, proj) {
  const identity = translateMatrix(0, 0, 0);
  const cam = cameraFor.lastEye;
  renderer.drawMesh('sky', translateMatrix(cam[0], 0, cam[2]),
                    { fog: 0, noDepthWrite: true });
  // Moon and halo, fixed in the sky relative to the camera.
  const moonDir = [0.55, 0.62, -0.45];
  const moonPos = [cam[0] + moonDir[0] * 7800, moonDir[1] * 7800,
                   cam[2] + moonDir[2] * 7800];
  const moonBasis = flightBasis(Math.atan2(-moonDir[0], moonDir[2]), 0, 0);
  const moonModel = basisMatrix(moonPos, moonBasis.right, [0, 1, 0],
                                moonBasis.back, 330);
  renderer.drawMesh('moonHalo', basisMatrix(moonPos, moonBasis.right, [0, 1, 0],
                    moonBasis.back, 720),
                    { fog: 0, alpha: 0.20, additive: true, noDepthWrite: true });
  renderer.drawMesh('moon', moonModel, { fog: 0, noDepthWrite: true });
  renderer.drawPoints('stars', translateMatrix(cam[0], 0, cam[2]));

  renderer.drawMesh('sea', identity);
  renderer.drawMesh('terrain', identity);
  renderer.drawMesh('statics', identity);
  renderer.drawPoints('lights');

  // Drifting cloud puffs.
  for (const cloud of clouds) {
    const x = ((cloud.x + simTime * cloud.drift + 3400) % 6800) - 3400;
    renderer.drawMesh('cloud',
      translateMatrix(x, cloud.y + Math.sin(simTime * 0.05 + cloud.seed) * 8,
                      cloud.z, cloud.scale),
      { alpha: 0.06, noDepthWrite: true });
  }

  // Lighthouse beam, sweeping the bay.
  const lamp = lampPosition();
  const beamYaw = simTime * 0.22;
  for (const flip of [0, Math.PI]) {
    const a = beamYaw + flip;
    const right = [Math.cos(a), 0, -Math.sin(a)];
    const fwd = [Math.sin(a), -0.045, Math.cos(a)];
    const back = [-fwd[0], -fwd[1], -fwd[2]];
    const up = [right[1] * back[2] - right[2] * back[1],
                right[2] * back[0] - right[0] * back[2],
                right[0] * back[1] - right[1] * back[0]];
    renderer.drawMesh('beam', basisMatrix(lamp, fwd, up, right),
                      { alpha: 0.055, additive: true, noDepthWrite: true, fog: 0.4 });
  }

  // Route rings: next one bright and pulsing, the rest dim lanterns.
  if (flight.missionId === 'rings') {
    flight.rings.forEach((ring, i) => {
      if (i < flight.ringIndex) return;
      const next = i === flight.ringIndex;
      const scale = ring.radius * (next ? 1 + Math.sin(simTime * 3.2) * 0.035 : 1);
      const tint = next ? PALETTE.ringNext : PALETTE.ring;
      renderer.drawMesh('ring', yawMatrix(ring.x, ring.y, ring.z, ring.yaw, scale),
                        { tint, glowBoost: next ? 0.45 : 0.15, alpha: next ? 1 : 0.75 });
    });
  }
  // Mail pads: green target circles on the village greens.
  if (flight.missionId === 'mail') {
    flight.pads.forEach((pad, i) => {
      const done = flight.padDone[i];
      const pulse = 1 + Math.sin(simTime * 2.6 + i) * 0.05;
      const flat = basisMatrix([pad.x, pad.y + 1.2, pad.z],
                               [1, 0, 0], [0, 0, -1], [0, 1, 0],
                               pad.radius * pulse);
      renderer.drawMesh('ring', flat, {
        tint: done ? [0.35, 0.9, 0.55] : PALETTE.padLight,
        glowBoost: done ? 0.1 : 0.35, alpha: done ? 0.5 : 0.95,
      });
    });
  }

  // Parcels under parachutes.
  for (const parcel of flight.parcels) {
    renderer.drawMesh('parcel',
      yawMatrix(parcel.pos[0], parcel.pos[1], parcel.pos[2],
                simTime * 0.6 + parcel.pos[0] * 0.01, 2.3));
  }

  drawPlane();
  renderer.drawPoints('particles');
}

function drawPlane() {
  if (cameraMode === 'cockpit') {
    // Nose and wing roots only: draw the plane, camera sits in it.
  }
  const basis = flight.basis;
  const model = basisMatrix(flight.pos, basis.right, basis.up, basis.back, 1.55);
  renderer.drawMesh('plane', model);
  // Propeller at the nose, spinning with throttle.
  const nose = [
    flight.pos[0] + basis.fwd[0] * 9.4 + basis.up[0] * 0.16,
    flight.pos[1] + basis.fwd[1] * 9.4 + basis.up[1] * 0.16,
    flight.pos[2] + basis.fwd[2] * 9.4 + basis.up[2] * 0.16,
  ];
  const spin = simTime * (6 + flight.throttle * 46);
  const propRight = [
    basis.right[0] * Math.cos(spin) - basis.up[0] * Math.sin(spin),
    basis.right[1] * Math.cos(spin) - basis.up[1] * Math.sin(spin),
    basis.right[2] * Math.cos(spin) - basis.up[2] * Math.sin(spin),
  ];
  const propUp = [
    basis.right[0] * Math.sin(spin) + basis.up[0] * Math.cos(spin),
    basis.right[1] * Math.sin(spin) + basis.up[1] * Math.cos(spin),
    basis.right[2] * Math.sin(spin) + basis.up[2] * Math.cos(spin),
  ];
  renderer.drawMesh('prop', basisMatrix(nose, propRight, propUp, basis.back, 1.55));
  if (flight.throttle > 0.12) {
    renderer.drawMesh('propDisc',
      basisMatrix(nose, basis.right, basis.up, basis.back, 1.55),
      { alpha: 0.13 + flight.throttle * 0.12, noDepthWrite: true });
  }
  // Navigation lights: red port, green starboard, white tail, strobe.
  const pts = new PointBuilder();
  const at = (r, u, b) => [
    flight.pos[0] + (basis.right[0] * r + basis.up[0] * u + basis.back[0] * b) * 1.55,
    flight.pos[1] + (basis.right[1] * r + basis.up[1] * u + basis.back[1] * b) * 1.55,
    flight.pos[2] + (basis.right[2] * r + basis.up[2] * u + basis.back[2] * b) * 1.55,
  ];
  const strobe = (simTime * 1.4) % 1 < 0.08 ? 2.4 : 0.5;
  pts.add(...at(-7.6, 2.05, -1.15), [1, 0.16, 0.12], 4.6, 0);
  pts.add(...at(7.6, 2.05, -1.15), [0.2, 1, 0.42], 4.6, 2);
  pts.add(...at(0, 0.9, 5.7), [1, 1, 1], 3.4 * strobe, 4);
  pts.add(...at(0, 1.05, 0.7), [1, 0.78, 0.42], 5.2, 1);
  renderer.updatePoints('navlights', pts);
  renderer.drawPoints('navlights');
}

let last = performance.now();
let exhaustTimer = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0.001, 0.05);
  last = now;
  simTime += dt;
  const controls = input.read();
  if (shot) {
    // Screenshot poses fly themselves straight and level.
    controls.pitch = 0; controls.roll = 0; controls.yaw = 0;
    controls.throttleDelta = 0;
    flight.throttle = Math.max(flight.throttle, 0.5);
  }
  if (wheelThrottle !== null) {
    controls.throttleSet = wheelThrottle;
    wheelThrottle = null;
  }
  const before = flight.ringIndex;
  flight.step(dt, controls);
  for (const event of flight.events.splice(0)) {
    sound.event(event);
    if (event === 'ring') {
      const ring = flight.rings[before];
      for (let i = 0; i < 42; i++) {
        const a = (i / 42) * Math.PI * 2;
        spawnParticle(
          [ring.x + Math.cos(a) * ring.radius * Math.cos(ring.yaw),
           ring.y + Math.sin(a) * ring.radius,
           ring.z - Math.cos(a) * ring.radius * Math.sin(ring.yaw)],
          [Math.cos(a) * 7, Math.sin(a) * 7, 0],
          [1.0, 0.66, 0.25], 4.2, 1.15);
      }
    }
    if (event === 'crash') {
      for (let i = 0; i < 60; i++) {
        spawnParticle(flight.pos,
          [(Math.random() - 0.5) * 22, Math.random() * 15,
           (Math.random() - 0.5) * 22],
          [1.0, 0.5, 0.2], 5, 1.6);
      }
    }
  }
  exhaustTimer -= dt;
  if (flight.throttle > 0.25 && exhaustTimer <= 0 && !flight.crashed) {
    exhaustTimer = 0.05;
    const basis = flight.basis;
    spawnParticle(
      [flight.pos[0] - basis.fwd[0] * 6, flight.pos[1] - basis.fwd[1] * 6 - 0.6,
       flight.pos[2] - basis.fwd[2] * 6],
      [-basis.fwd[0] * 9, -1.2, -basis.fwd[2] * 9],
      [0.30, 0.33, 0.42], 1.7, 0.7);
  }
  updateParticles(dt);
  sound.update(flight.throttle, flight.speed, flight.stalled);

  renderer.resize();
  const cam = cameraFor(dt);
  cameraFor.lastEye = cam.eye;
  const view = lookAt(cam.eye, cam.target, cam.up);
  const proj = perspective(1.08, renderer.aspect, 0.4, 16000);
  renderer.begin(cam.eye, view, proj, simTime);
  drawWorld(view, proj);
  hud.update(flight, projectToScreen(flight.target(), view, proj));
}
requestAnimationFrame(frame);

// A small handle for screenshot tooling and curious pilots.
window.__nightMail = { flight, renderer };
