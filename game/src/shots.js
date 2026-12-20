// Screenshot poses: ?shot=cover|cockpit|mail|landing stages the plane in a
// real moment of each sortie — same physics, same renderer, just placed
// where the coast shows best. Used for the entry screenshots and handy
// for anyone checking the game at a glance.

import { RUNWAY, LIGHTHOUSE } from './config.js';
import { groundHeight } from './world.js';

export function shotPose(name, flight) {
  if (!name) return null;
  const poses = {
    // Cover: chase view over the harbour, first lantern ring ahead,
    // town lights below, lighthouse beam sweeping the bay.
    cover: () => {
      flight.reset('rings');
      flight.pos = [-815, 172, 55];
      flight.yaw = Math.atan2(-520 - -860, -(-260 - 60));
      flight.pitch = 0.05; flight.roll = -0.30;
      flight.speed = 58; flight.throttle = 0.72; flight.onGround = false;
      flight.score = 1200; flight.combo = 3; flight.fuel = 78;
      flight.say('Lantern 1 of 8 — thread the harbour lights', 30);
      return { camera: 'chase', time: 14 };
    },
    // Cockpit: on final approach, runway lights and threshold ahead,
    // instruments lit, town glowing off the left wing.
    cockpit: () => {
      flight.reset('rings');
      const dist = 540;
      flight.pos = [
        RUNWAY.x - Math.sin(RUNWAY.heading) * dist,
        RUNWAY.elevation + 82,
        RUNWAY.z + Math.cos(RUNWAY.heading) * dist,
      ];
      flight.yaw = RUNWAY.heading;
      flight.pitch = -0.06; flight.roll = 0.05;
      flight.speed = 44; flight.throttle = 0.38; flight.onGround = false;
      flight.ringIndex = 8; flight.score = 5400; flight.fuel = 46;
      flight.say('Final approach — runway lights in sight', 30);
      return { camera: 'cockpit', time: 22 };
    },
    // Mail drop: low over Gull Cove, parcel away under its parachute,
    // green pad below, moon glitter on the water beyond.
    mail: () => {
      flight.reset('mail');
      const pad = flight.pads[1];
      flight.pos = [pad.x - 360, pad.y + 175, pad.z + 300];
      flight.yaw = Math.atan2(pad.x - flight.pos[0], -(pad.z - flight.pos[2]));
      flight.pitch = -0.02; flight.roll = 0.22;
      flight.speed = 50; flight.throttle = 0.6; flight.onGround = false;
      flight.padDone[0] = true; flight.parcelsLeft = 6;
      flight.score = 1750; flight.fuel = 64;
      flight.parcels.push({
        pos: [pad.x - 150, pad.y + 105, pad.z + 120],
        vel: [8, -6, -6], chute: true, landed: false, scored: false,
      });
      flight.say('Parcel away over Gull Cove', 30);
      return { camera: 'chase', time: 9 };
    },
    // Storm landing: crabbing in over the approach lights, windsock
    // weather, hull and fuel telling the story of the sortie.
    landing: () => {
      flight.reset('storm');
      const dist = 500;
      flight.pos = [
        RUNWAY.x - Math.sin(RUNWAY.heading) * dist + 60,
        RUNWAY.elevation + 74,
        RUNWAY.z + Math.cos(RUNWAY.heading) * dist - 40,
      ];
      flight.yaw = RUNWAY.heading - 0.16;
      flight.pitch = -0.04; flight.roll = -0.13;
      flight.speed = 42; flight.throttle = 0.34; flight.onGround = false;
      flight.fuel = 31; flight.hull = 88; flight.score = 900;
      flight.say('Crosswind final — keep her straight', 30);
      return { camera: 'chase', time: 31 };
    },
  };
  const pose = poses[name];
  if (!pose) return null;
  const result = pose();
  flight.vy = Math.sin(flight.pitch) * flight.speed;
  return result;
}

export function lighthouseView() {
  return [LIGHTHOUSE.x, LIGHTHOUSE.base + LIGHTHOUSE.height, LIGHTHOUSE.z];
}
export { groundHeight };
