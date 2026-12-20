// Glass-cockpit HUD: heading ribbon, airspeed/altitude/climb readouts,
// artificial horizon, throttle/fuel/hull bars, coast chart minimap and
// the target diamond. Pure DOM + two small canvases, updated per frame.

import { MISSIONS, RUNWAY, LIGHTHOUSE, TOWN, headingDeg, clamp } from './config.js';
import { terrainHeight } from './world.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(onMission) {
    this.els = {
      brief: $('missionBrief'), missions: $('missions'),
      objective: $('objectiveText'), score: $('scoreLine'),
      message: $('message'), warning: $('warning'),
      strip: $('compassStrip'), heading: $('headingReadout'),
      speed: $('speedVal'), alt: $('altVal'), vs: $('vsVal'),
      throttleFill: $('throttleFill'), throttlePct: $('throttlePct'),
      fuelFill: $('fuelFill'), fuelPct: $('fuelPct'),
      hullFill: $('hullFill'), hullPct: $('hullPct'),
      targetMark: $('targetMark'), targetDist: $('targetDist'),
      help: $('help'),
    };
    // Compass ribbon: two full turns so it can slide either way.
    const points = ['N', '03', '06', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'];
    let html = '';
    for (let turn = 0; turn < 3; turn++) {
      for (const p of points) {
        const card = 'NESW'.includes(p);
        html += `<span class="${card ? 'card' : ''}">${p}</span>`;
      }
    }
    this.els.strip.innerHTML = html;
    this.stripPerDeg = 56 / 30; // one label every 30 degrees
    this.missionButtons = MISSIONS.map((m) => {
      const b = document.createElement('button');
      b.textContent = m.name;
      b.addEventListener('click', () => onMission(m.id));
      this.els.missions.appendChild(b);
      return { id: m.id, el: b };
    });
    this.horizon = $('horizon').getContext('2d');
    this.minimap = $('minimap').getContext('2d');
    this.chart = this.paintChart();
    this.frame = 0;
  }

  setMission(id) {
    const mission = MISSIONS.find((m) => m.id === id);
    this.els.brief.textContent = mission.brief;
    for (const b of this.missionButtons) {
      b.el.classList.toggle('active', b.id === id);
    }
  }

  // The coast chart is painted once from the same heightfield the game
  // flies over: sea, shore, hills, town glow, runway, lighthouse.
  paintChart() {
    const size = 336, cells = 84, cell = size / cells;
    const off = document.createElement('canvas');
    off.width = size; off.height = size;
    const ctx = off.getContext('2d');
    const extent = 2350;
    for (let j = 0; j < cells; j++) {
      for (let i = 0; i < cells; i++) {
        const x = (i / cells - 0.5) * extent * 2;
        const z = (j / cells - 0.5) * extent * 2;
        const h = terrainHeight(x, z);
        ctx.fillStyle =
          h < 0 ? '#10294d' : h < 3 ? '#8a7a55' : h < 60 ? '#1d4630' :
          h < 180 ? '#27513a' : h < 300 ? '#4a4f5c' : '#aebad2';
        ctx.fillRect(i * cell, j * cell, cell + 1, cell + 1);
      }
    }
    const px = (x) => (x / (extent * 2) + 0.5) * size;
    const pz = (z) => (z / (extent * 2) + 0.5) * size;
    const glow = ctx.createRadialGradient(px(TOWN.x), pz(TOWN.z), 2,
                                          px(TOWN.x), pz(TOWN.z), 34);
    glow.addColorStop(0, 'rgba(255,180,94,0.85)');
    glow.addColorStop(1, 'rgba(255,180,94,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(px(TOWN.x) - 36, pz(TOWN.z) - 36, 72, 72);
    ctx.save();
    ctx.translate(px(RUNWAY.x), pz(RUNWAY.z));
    ctx.rotate(RUNWAY.heading);
    ctx.fillStyle = '#e8eefc';
    ctx.fillRect(-2, -19, 4, 38);
    ctx.restore();
    ctx.fillStyle = '#ffe9b0';
    ctx.beginPath();
    ctx.arc(px(LIGHTHOUSE.x), pz(LIGHTHOUSE.z), 4, 0, Math.PI * 2);
    ctx.fill();
    return { canvas: off, px, pz };
  }

  drawMinimap(flight) {
    const ctx = this.minimap, size = 336;
    ctx.drawImage(this.chart.canvas, 0, 0);
    const { px, pz } = this.chart;
    if (flight.missionId === 'rings') {
      flight.rings.forEach((ring, i) => {
        ctx.fillStyle = i < flight.ringIndex ? 'rgba(126,226,168,0.9)' :
                        i === flight.ringIndex ? '#ffb45e' : 'rgba(255,220,170,0.55)';
        ctx.beginPath();
        ctx.arc(px(ring.x), pz(ring.z), i === flight.ringIndex ? 6 : 4, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    if (flight.missionId === 'mail') {
      flight.pads.forEach((pad, i) => {
        ctx.fillStyle = flight.padDone[i] ? 'rgba(126,226,168,0.9)' : '#59ffa0';
        ctx.beginPath();
        ctx.arc(px(pad.x), pz(pad.z), 5, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    // The plane as a small amber arrow.
    ctx.save();
    ctx.translate(px(flight.pos[0]), pz(flight.pos[2]));
    ctx.rotate(flight.yaw);
    ctx.fillStyle = '#ffb45e';
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6, 7);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  drawHorizon(flight) {
    const ctx = this.horizon, s = 172, c = s / 2;
    ctx.clearRect(0, 0, s, s);
    ctx.save();
    ctx.beginPath(); ctx.arc(c, c, c - 3, 0, Math.PI * 2); ctx.clip();
    ctx.translate(c, c);
    ctx.rotate(-flight.roll);
    const pitchPx = clamp(flight.pitch, -0.7, 0.7) * 90;
    ctx.fillStyle = '#1d3a6e';
    ctx.fillRect(-s, -s + pitchPx, s * 2, s);
    ctx.fillStyle = '#3a2c1c';
    ctx.fillRect(-s, pitchPx, s * 2, s);
    ctx.strokeStyle = 'rgba(255,220,170,0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-s, pitchPx); ctx.lineTo(s, pitchPx); ctx.stroke();
    ctx.strokeStyle = 'rgba(232,238,252,0.45)';
    for (const d of [-30, -15, 15, 30]) {
      const y = pitchPx - d * 1.6;
      ctx.beginPath(); ctx.moveTo(-22, y); ctx.lineTo(22, y); ctx.stroke();
    }
    ctx.restore();
    // Fixed aircraft symbol.
    ctx.strokeStyle = '#ffb45e'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(c - 34, c); ctx.lineTo(c - 10, c); ctx.lineTo(c, c + 7);
    ctx.lineTo(c + 10, c); ctx.lineTo(c + 34, c);
    ctx.stroke();
    ctx.fillStyle = '#ffb45e';
    ctx.beginPath(); ctx.arc(c, c, 3.5, 0, Math.PI * 2); ctx.fill();
  }

  update(flight, targetScreen) {
    this.frame++;
    const deg = headingDeg(flight.yaw);
    const stripX = 170 - (deg + 360) * this.stripPerDeg - 28;
    this.els.strip.style.transform = `translateX(${stripX}px)`;
    this.els.heading.textContent = `HDG ${String(deg).padStart(3, '0')}°`;
    this.els.speed.textContent = Math.round(flight.speed * 3.6);
    this.els.alt.textContent = Math.round(flight.altitude);
    this.els.vs.textContent = flight.vy.toFixed(1);
    const bar = (fill, pct, v) => {
      fill.style.width = `${clamp(v, 0, 100)}%`;
      pct.textContent = `${Math.round(v)}%`;
    };
    bar(this.els.throttleFill, this.els.throttlePct, flight.throttle * 100);
    bar(this.els.fuelFill, this.els.fuelPct, flight.fuel);
    bar(this.els.hullFill, this.els.hullPct, flight.hull);
    this.els.hullFill.style.background =
      flight.hull < 35 ? '#ff7a5c' : flight.hull < 65 ? '#ffd166' : '#7ee2a8';
    this.els.objective.textContent = flight.objectiveText();
    const mins = Math.floor(flight.time / 60);
    const secs = String(Math.floor(flight.time % 60)).padStart(2, '0');
    this.els.score.textContent =
      `Score ${flight.score} · ${mins}:${secs}` +
      (flight.combo > 1 ? ` · combo ×${flight.combo}` : '');
    this.els.message.textContent =
      flight.time < flight.messageUntil ? flight.message : '';
    const warnings = [];
    if (flight.stalled) warnings.push('STALL');
    if (!flight.onGround && flight.agl < 55 && flight.vy < -6) warnings.push('SINK RATE');
    if (flight.fuel < 18 && flight.fuel > 0) warnings.push('LOW FUEL');
    if (flight.fuel <= 0 && !flight.onGround) warnings.push('ENGINE OUT');
    this.els.warning.textContent = warnings.join('   ');
    this.els.warning.style.opacity =
      warnings.length && (flight.time * 2) % 1 < 0.72 ? '1' : '0.25';
    if (targetScreen && targetScreen.visible) {
      this.els.targetMark.style.display = 'block';
      this.els.targetDist.style.display = 'block';
      this.els.targetMark.style.left = `${targetScreen.x}px`;
      this.els.targetMark.style.top = `${targetScreen.y}px`;
      this.els.targetDist.style.left = `${targetScreen.x}px`;
      this.els.targetDist.style.top = `${targetScreen.y}px`;
      this.els.targetDist.textContent = `${Math.round(targetScreen.dist)} m`;
    } else {
      this.els.targetMark.style.display = 'none';
      this.els.targetDist.style.display = 'none';
    }
    this.drawHorizon(flight);
    if (this.frame % 3 === 0) this.drawMinimap(flight);
  }
}
