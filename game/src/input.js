// Keyboard and mouse controls. Arrow keys / WASD fly the stick, Shift and
// Ctrl (or W/S with the mouse held) work the throttle, the mouse can steer
// by holding the left button and dragging from centre.

export class Input {
  constructor(canvas, hooks) {
    this.keys = new Set();
    this.mouseSteer = null;
    this.hooks = hooks;
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') { hooks.onDrop(); e.preventDefault(); }
      if (e.code === 'KeyC') hooks.onCamera();
      if (e.code === 'KeyR') hooks.onRestart();
      if (e.code === 'KeyM') hooks.onMute();
      if (e.code === 'KeyH') hooks.onHelp();
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    canvas.addEventListener('pointerdown', (e) => {
      this.mouseSteer = { x: e.clientX, y: e.clientY };
      hooks.onFirstGesture();
    });
    window.addEventListener('pointermove', (e) => {
      if (this.mouseSteer) {
        this.mouseSteer.dx = e.clientX - this.mouseSteer.x;
        this.mouseSteer.dy = e.clientY - this.mouseSteer.y;
      }
    });
    window.addEventListener('pointerup', () => { this.mouseSteer = null; });
    canvas.addEventListener('wheel', (e) => {
      hooks.onWheel(e.deltaY < 0 ? 0.06 : -0.06);
      e.preventDefault();
    }, { passive: false });
  }

  read() {
    const k = this.keys;
    let pitch = 0, roll = 0, yaw = 0, throttleDelta = 0;
    if (k.has('ArrowUp') || k.has('KeyW')) pitch += 1;
    if (k.has('ArrowDown') || k.has('KeyS')) pitch -= 1;
    if (k.has('ArrowLeft') || k.has('KeyA')) roll -= 1;
    if (k.has('ArrowRight') || k.has('KeyD')) roll += 1;
    if (k.has('KeyQ')) yaw -= 1;
    if (k.has('KeyE')) yaw += 1;
    if (k.has('ShiftLeft') || k.has('ShiftRight')) throttleDelta += 1;
    if (k.has('ControlLeft') || k.has('ControlRight')) throttleDelta -= 1;
    if (this.mouseSteer) {
      roll += clampNum((this.mouseSteer.dx || 0) / 160, -1, 1);
      pitch += clampNum(-(this.mouseSteer.dy || 0) / 160, -1, 1);
    }
    return {
      pitch: clampNum(pitch, -1, 1),
      roll: clampNum(roll, -1, 1),
      yaw,
      throttleDelta,
      throttleSet: null,
      brake: k.has('KeyB'),
    };
  }
}

function clampNum(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
