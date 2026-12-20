// Flight model and sortie state. Arcade-honest: throttle and pitch trade
// speed for height, banked wings turn the nose, slow flight stalls, and the
// ground is unforgiving about sink rate. Fuel and hull turn each sortie
// into a small set of decisions.

import { PLANE, RUNWAY, WIND, clamp, lerp, wrapAngle } from './config.js';
import { terrainHeight, groundHeight, ringRoute, mailPads } from './world.js';
import { flightBasis } from './render.js';

export function runwayStart() {
  const back = RUNWAY.length / 2 - 60;
  return {
    x: RUNWAY.x - Math.sin(RUNWAY.heading) * back,
    z: RUNWAY.z + Math.cos(RUNWAY.heading) * back,
    y: RUNWAY.elevation + 2.2,
    yaw: RUNWAY.heading,
  };
}

export class Flight {
  constructor() { this.reset('rings'); }

  reset(missionId) {
    const start = runwayStart();
    this.missionId = missionId;
    this.pos = [start.x, start.y, start.z];
    this.yaw = start.yaw;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 0;
    this.vy = 0;
    this.throttle = 0;
    this.fuel = missionId === 'storm' ? 55 : 100;
    this.hull = 100;
    this.onGround = true;
    this.crashed = false;
    this.finished = false;
    this.time = 0;
    this.score = 0;
    this.combo = 1;
    this.message = '';
    this.messageUntil = 0;
    this.rings = ringRoute();
    this.ringIndex = 0;
    this.pads = mailPads();
    this.padDone = this.pads.map(() => false);
    this.parcels = [];
    this.parcelsLeft = 8;
    this.landed = false;
    this.landingQuality = '';
    this.windDir = missionId === 'storm' ? RUNWAY.heading + Math.PI / 2 : 2.4;
    this.windSpeed = missionId === 'storm' ? WIND.storm : WIND.base;
    this.events = [];
    if (missionId === 'storm') {
      // Start on a long final approach over the meadow, squall from the side.
      const dist = 2100;
      this.pos = [
        RUNWAY.x - Math.sin(RUNWAY.heading) * dist,
        RUNWAY.elevation + 300,
        RUNWAY.z + Math.cos(RUNWAY.heading) * dist,
      ];
      this.speed = 52;
      this.throttle = 0.45;
      this.onGround = false;
    }
  }

  get basis() { return flightBasis(this.yaw, this.pitch, this.roll); }
  get altitude() { return this.pos[1]; }
  get agl() { return this.pos[1] - groundHeight(this.pos[0], this.pos[2]); }
  get stalled() { return !this.onGround && this.speed < PLANE.stallSpeed; }

  say(text, seconds = 3.2) {
    this.message = text;
    this.messageUntil = this.time + seconds;
  }

  dropParcel() {
    if (this.missionId !== 'mail' || this.onGround || this.parcelsLeft <= 0) return;
    this.parcelsLeft--;
    const f = this.basis.fwd;
    this.parcels.push({
      pos: [...this.pos],
      vel: [f[0] * this.speed * 0.92, -2, f[2] * this.speed * 0.92],
      chute: false, landed: false, scored: false,
    });
    this.events.push('drop');
  }

  step(dt, input) {
    if (this.crashed || this.finished) { this.time += dt; return; }
    this.time += dt;
    const sub = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / sub;
    for (let i = 0; i < sub; i++) this.integrate(h, input);
    this.updateParcels(dt);
    this.checkObjectives();
  }

  integrate(dt, input) {
    // Throttle and fuel.
    this.throttle = clamp(this.throttle + input.throttleDelta * dt * 0.85, 0, 1);
    if (input.throttleSet !== null && input.throttleSet !== undefined) {
      this.throttle = clamp(input.throttleSet, 0, 1);
    }
    if (this.fuel > 0) {
      this.fuel = Math.max(0, this.fuel - PLANE.fuelBurn * this.throttle * dt);
    }
    const power = this.fuel > 0 ? this.throttle : 0;

    // Attitude: pitch and roll chase the stick, authority grows with speed.
    const authority = clamp(this.speed / 46, 0.25, 1.15);
    const pitchTarget = input.pitch * 0.52;
    const rollTarget = input.roll * 1.05;
    this.pitch += (pitchTarget - this.pitch) * Math.min(1, dt * 2.6 * authority);
    this.roll += (rollTarget - this.roll) * Math.min(1, dt * 3.4 * authority);
    if (this.onGround) {
      this.roll *= Math.max(0, 1 - dt * 6);
      if (this.speed < PLANE.rotateSpeed) {
        this.pitch = Math.min(this.pitch, 0.02);
      }
    }
    // Coordinated turn from bank; rudder trims the nose on the ground.
    if (!this.onGround) {
      const turnRate = (9.81 * Math.tan(clamp(this.roll, -1.1, 1.1))) /
                       Math.max(this.speed, 18);
      this.yaw = wrapAngle(this.yaw + turnRate * dt + input.yaw * 0.12 * dt);
    } else if (this.speed > 2) {
      this.yaw = wrapAngle(this.yaw + input.yaw * 0.35 * dt *
                           clamp(this.speed / 22, 0, 1));
    }

    // Speed: engine, drag, and the pitch energy trade.
    const thrust = power * 19.5;
    const drag = 0.00135 * this.speed * this.speed + 0.45;
    const gravityAlong = -9.81 * Math.sin(this.pitch) * (this.onGround ? 0.12 : 1);
    this.speed = clamp(this.speed + (thrust - drag + gravityAlong) * dt, 0, 128);
    if (this.onGround && power < 0.05) {
      this.speed = Math.max(0, this.speed - dt * (input.brake ? 9 : 1.6));
    }

    // Vertical: lift from speed and pitch, stall drops the nose and sinks.
    const f = this.basis.fwd;
    if (!this.onGround) {
      let targetVy = f[1] * this.speed;
      if (this.stalled) {
        targetVy -= (PLANE.stallSpeed - this.speed) * 0.85;
        this.pitch -= dt * 0.55;
        if (this.time % 1 < dt) this.events.push('stall');
      }
      this.vy += (targetVy - this.vy) * Math.min(1, dt * 2.2);
    } else {
      this.vy = 0;
    }

    // Wind with gusts, stronger in the storm sortie.
    const gust = Math.sin(this.time * 0.7) * WIND.gust +
                 Math.sin(this.time * 2.3 + 1.7) * WIND.gust * 0.45;
    const windNow = this.windSpeed + (this.onGround ? gust * 0.25 : gust);
    const windX = Math.sin(this.windDir) * windNow;
    const windZ = -Math.cos(this.windDir) * windNow;

    this.pos[0] += (f[0] * this.speed + (this.onGround ? 0 : windX)) * dt;
    this.pos[2] += (f[2] * this.speed + (this.onGround ? 0 : windZ)) * dt;
    this.pos[1] += this.vy * dt;
    if (this.pos[1] > 950) { this.pos[1] = 950; this.vy = Math.min(this.vy, 0); }

    this.touchGround(dt);
  }

  touchGround(dt) {
    const ground = groundHeight(this.pos[0], this.pos[2]);
    const gearY = ground + 2.2;
    const overSea = terrainHeight(this.pos[0], this.pos[2]) < 0.5;
    if (this.onGround && this.speed >= PLANE.rotateSpeed && this.pitch > 0.06) {
      // Lift-off: the wing takes the weight and she climbs away.
      this.onGround = false;
      this.vy = 3.2;
      this.pos[1] = gearY + 0.4;
      this.say('Airborne. The coast is lit for you.');
      this.events.push('takeoff');
      return;
    }
    if (this.pos[1] > gearY) return;
    // Contact.
    const sink = -this.vy;
    const bank = Math.abs(this.roll);
    if (!this.onGround) {
      if (overSea) return this.crash('Ditched in the bay. The mail is soggy.');
      if (sink > 7.5 || bank > 0.85 || this.speed > 88) {
        return this.crash('Hard arrival. The lanterns saw everything.');
      }
      const onRunway = this.nearRunway();
      const damage = sink > 4 ? (sink - 4) * 9 : sink > 2.6 ? 4 : 0;
      this.hull = Math.max(0, this.hull - damage);
      if (this.hull <= 0) return this.crash('The airframe gives up.');
      this.landingQuality =
        sink < 1.6 && bank < 0.14 ? 'Greased it on' :
        sink < 3 ? 'Firm but fair' : 'Heavy touchdown';
      this.events.push('touchdown');
      if (onRunway) {
        this.landed = true;
        const bonus = this.landingQuality === 'Greased it on' ? 600 :
                      this.landingQuality === 'Firm but fair' ? 350 : 150;
        this.score += bonus;
        this.say(`${this.landingQuality} (+${bonus}). Roll out and brake (B).`, 4.5);
      } else {
        this.say(`${this.landingQuality}, off-strip. Rough ground ahead.`, 4);
      }
    }
    this.onGround = true;
    this.pos[1] = gearY;
    this.vy = 0;
    if (!this.nearRunway() && this.speed > 34) {
      this.hull = Math.max(0, this.hull - dt * 14);
      if (this.hull <= 0) this.crash('A ditch, a fence, then silence.');
    }
  }

  nearRunway() {
    const dx = this.pos[0] - RUNWAY.x, dz = this.pos[2] - RUNWAY.z;
    const along = dx * Math.sin(RUNWAY.heading) - dz * Math.cos(RUNWAY.heading);
    const across = dx * Math.cos(RUNWAY.heading) + dz * Math.sin(RUNWAY.heading);
    return Math.abs(along) < RUNWAY.length / 2 + 30 &&
           Math.abs(across) < RUNWAY.width / 2 + 16 &&
           Math.abs(this.pos[1] - RUNWAY.elevation) < 26;
  }

  crash(text) {
    this.crashed = true;
    this.say(text, 6);
    this.events.push('crash');
  }

  updateParcels(dt) {
    for (const p of this.parcels) {
      if (p.landed) continue;
      p.vel[1] -= (p.chute ? 3.2 : 9.81) * dt;
      if (p.chute) { p.vel[0] *= 1 - dt * 0.7; p.vel[2] *= 1 - dt * 0.7; }
      if (!p.chute && p.vel[1] < -16) p.chute = true;
      if (p.chute) p.vel[1] = Math.max(p.vel[1], -6.5);
      p.pos[0] += p.vel[0] * dt;
      p.pos[1] += p.vel[1] * dt;
      p.pos[2] += p.vel[2] * dt;
      const g = groundHeight(p.pos[0], p.pos[2]);
      if (p.pos[1] <= g + 0.8) {
        p.pos[1] = g + 0.8;
        p.landed = true;
        let best = -1, bestDist = 1e9;
        this.pads.forEach((pad, i) => {
          const d = Math.hypot(p.pos[0] - pad.x, p.pos[2] - pad.z);
          if (d < bestDist) { bestDist = d; best = i; }
        });
        if (best >= 0 && bestDist < this.pads[best].radius && !this.padDone[best]) {
          this.padDone[best] = true;
          p.scored = true;
          const points = Math.round(500 + (1 - bestDist / this.pads[best].radius) * 500);
          this.score += points;
          this.say(`Parcel delivered to ${this.pads[best].name} (+${points}).`, 4);
          this.events.push('delivered');
        } else {
          this.say('That parcel landed in the dark. Aim for a green pad.', 3.5);
          this.events.push('missed');
        }
      }
    }
  }

  checkObjectives() {
    if (this.missionId === 'rings' && this.ringIndex < this.rings.length) {
      const ring = this.rings[this.ringIndex];
      const d = Math.hypot(this.pos[0] - ring.x, this.pos[1] - ring.y,
                           this.pos[2] - ring.z);
      if (d < ring.radius * 0.92) {
        const points = 400 * this.combo;
        this.score += points;
        this.combo = Math.min(this.combo + 1, 5);
        this.ringIndex++;
        this.events.push('ring');
        if (this.ringIndex >= this.rings.length) {
          this.say(`Route complete (+${points}). Bring her home to the strip.`, 5);
        } else {
          this.say(`Lantern ${this.ringIndex} of ${this.rings.length} (+${points}).`, 3);
        }
      }
    }
    const done =
      (this.missionId === 'rings' && this.ringIndex >= this.rings.length && this.landed && this.speed < 3) ||
      (this.missionId === 'mail' && this.padDone.every(Boolean) && this.landed && this.speed < 3) ||
      (this.missionId === 'storm' && this.landed && this.speed < 3);
    if (done && !this.finished) {
      this.finished = true;
      const timeBonus = Math.max(0, Math.round(900 - this.time * 2));
      const fuelBonus = Math.round(this.fuel * 4);
      const hullBonus = Math.round(this.hull * 3);
      this.score += timeBonus + fuelBonus + hullBonus;
      this.say(`Sortie complete. Time +${timeBonus}, fuel +${fuelBonus}, hull +${hullBonus}.`, 7);
      this.events.push('finished');
    }
    if (this.missionId === 'mail' && this.parcelsLeft === 0 &&
        this.parcels.every((p) => p.landed) && !this.padDone.every(Boolean)) {
      this.say('Out of parcels. Land and press R to fly it again.', 5);
    }
  }

  objectiveText() {
    if (this.crashed) return 'Sortie over — press R to fly again';
    if (this.finished) return 'Sortie complete — press R or pick another';
    switch (this.missionId) {
      case 'rings':
        return this.ringIndex < this.rings.length
          ? `Lantern ${this.ringIndex + 1} of ${this.rings.length}`
          : 'Land on the strip and stop';
      case 'mail': {
        const left = this.padDone.filter((d) => !d).length;
        return left > 0
          ? `${left} village${left > 1 ? 's' : ''} waiting · ${this.parcelsLeft} parcels aboard`
          : 'All delivered — land on the strip and stop';
      }
      case 'storm':
        return this.landed ? 'Brake to a stop (B)' : 'Land on the strip in the crosswind';
      default:
        return 'Free flight over the Lantern Coast';
    }
  }

  target() {
    if (this.missionId === 'rings' && this.ringIndex < this.rings.length) {
      const r = this.rings[this.ringIndex];
      return [r.x, r.y, r.z];
    }
    if (this.missionId === 'mail') {
      const i = this.padDone.findIndex((d) => !d);
      if (i >= 0) return [this.pads[i].x, this.pads[i].y + 30, this.pads[i].z];
    }
    return [RUNWAY.x, RUNWAY.elevation + 20, RUNWAY.z];
  }
}

export { lerp };
