// input.js — виртуальный джойстик (вверх/вниз = парус, влево/вправо = руль),
// мышь эмулирует джойстик на ПК, клавиши WASD/стрелки + пробел для отладки.
import { clamp } from './core.js';

export class Input {
  constructor() {
    this.sailAxis = 0;   // -1..1 (вверх = больше парус)
    this.rudderAxis = 0; // -1..1
    this.firePressed = false;

    this.keys = {};
    addEventListener('keydown', e => {
      this.keys[e.code] = true;
      if (e.code === 'Space') { this.firePressed = true; e.preventDefault(); }
    });
    addEventListener('keyup', e => { this.keys[e.code] = false; });

    const joy = document.getElementById('joystick');
    const stick = document.getElementById('stick');
    const fireBtn = document.getElementById('fireBtn');
    let joyPointer = null;

    const setStick = (dx, dy) => {
      stick.style.transform = `translate(calc(-50% + ${dx * 22}px), calc(-50% + ${dy * 22}px))`;
    };
    const onMove = e => {
      if (joyPointer === null) return;
      const r = joy.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let dx = (e.clientX - cx) / (r.width / 2);
      let dy = (e.clientY - cy) / (r.height / 2);
      dx = clamp(dx, -1, 1); dy = clamp(dy, -1, 1);
      this.rudderAxis = dx;
      this.sailAxis = -dy;
      setStick(dx, dy);
    };
    joy.addEventListener('pointerdown', e => {
      joyPointer = e.pointerId;
      joy.setPointerCapture(e.pointerId);
      onMove(e);
    });
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', e => {
      if (e.pointerId === joyPointer) {
        joyPointer = null;
        this.rudderAxis = 0; this.sailAxis = 0;
        setStick(0, 0);
      }
    });

    fireBtn.addEventListener('click', () => { this.firePressed = true; });
  }

  // sail: текущее желаемое значение паруса 0..1 (накопительное по оси)
  poll(sailSetting, dt) {
    let sail = sailSetting;
    let rudder = this.rudderAxis;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) sail += dt * 0.9;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) sail -= dt * 0.9;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) rudder = -1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) rudder = 1;
    sail = clamp(sail + this.sailAxis * dt * 0.9, 0, 1);
    return { sail, rudder };
  }

  takeFire() {
    const f = this.firePressed;
    this.firePressed = false;
    return f;
  }
}
