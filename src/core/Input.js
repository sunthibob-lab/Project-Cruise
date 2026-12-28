/**
 * Keyboard + gamepad (standard / Xbox layout) input.
 * Produces analog driving axes, edge-triggered actions, menu navigation events and free-look deltas.
 * Keyboard bindings are remappable (see ACTIONS and setBindings); the controller layout is fixed.
 */

/** Every bindable action: label, group, default keys (up to two). `hold` actions are read every frame. */
export const ACTIONS = {
  throttle: { label: 'Accelerate', group: 'Driving', keys: ['KeyW', 'ArrowUp'], hold: true, pad: 'RT' },
  brake: { label: 'Brake / reverse', group: 'Driving', keys: ['KeyS', 'ArrowDown'], hold: true, pad: 'LT' },
  left: { label: 'Steer left', group: 'Driving', keys: ['KeyA', 'ArrowLeft'], hold: true, pad: 'Left stick' },
  right: { label: 'Steer right', group: 'Driving', keys: ['KeyD', 'ArrowRight'], hold: true, pad: 'Left stick' },
  handbrake: { label: 'Handbrake', group: 'Driving', keys: ['Space'], hold: true, pad: 'A' },
  boost: { label: 'Nitro boost', group: 'Driving', keys: ['ShiftLeft', 'ShiftRight'], hold: true, pad: 'X' },
  shiftUp: { label: 'Shift up (manual)', group: 'Driving', keys: ['KeyE'], pad: 'RB' },
  shiftDown: { label: 'Shift down (manual)', group: 'Driving', keys: ['KeyQ'], pad: 'LB' },
  signalLeft: { label: 'Turn signal left', group: 'Driving', keys: ['KeyZ'], pad: 'Left stick click' },
  signalRight: { label: 'Turn signal right', group: 'Driving', keys: ['KeyX'], pad: 'Right stick click' },
  hazard: { label: 'Hazard lights', group: 'Driving', keys: ['KeyV'], pad: 'D-pad right' },
  camera: { label: 'Change camera', group: 'Camera', keys: ['KeyC'], pad: 'Y' },
  lookBack: { label: 'Look back', group: 'Camera', keys: ['KeyB'], hold: true, pad: 'B' },
  zoomOut: { label: 'Camera further (or mouse wheel)', group: 'Camera', keys: ['BracketRight', 'Equal'], pad: '' },
  zoomIn: { label: 'Camera closer (or mouse wheel)', group: 'Camera', keys: ['BracketLeft', 'Minus'], pad: '' },
  interact: { label: 'Interact (fuel, repair, wash, park)', group: 'World', keys: ['KeyF'], pad: 'D-pad up' },
  map: { label: 'Map / set waypoint', group: 'World', keys: ['KeyM'], pad: 'D-pad down' },
  minimap: { label: 'Show / hide minimap', group: 'World', keys: ['KeyN'], pad: 'D-pad left' },
  reset: { label: 'Recover car', group: 'World', keys: ['KeyR'], pad: 'View' },
  testArea: { label: 'Handling test area', group: 'World', keys: ['KeyT'], pad: '' },
  pause: { label: 'Pause menu', group: 'Menus', keys: ['Escape', 'KeyP'], pad: 'Menu' },
  help: { label: 'Controls help', group: 'Menus', keys: ['KeyH'], pad: '' },
  telemetry: { label: 'Telemetry overlay', group: 'Menus', keys: ['F3'], pad: '' },
};
/** Keys that can never be rebound (they keep the menus reachable). */
export const RESERVED = new Set(['Escape']);

/** Readable name for a KeyboardEvent.code. */
export function keyName(code) {
  if (!code) return '—';
  const named = { Space: 'Space', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', CapsLock: 'Caps', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\' };
  if (named[code]) return named[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}

const PAD_EDGES = { 3: 'camera', 9: 'pause', 5: 'shiftUp', 4: 'shiftDown', 8: 'reset', 12: 'interact', 13: 'map', 14: 'minimap', 10: 'signalLeft', 11: 'signalRight', 15: 'hazard' };
const NAV_BUTTONS = { 12: 'up', 13: 'down', 14: 'left', 15: 'right', 0: 'confirm', 1: 'back', 4: 'tabPrev', 5: 'tabNext', 2: 'alt', 3: 'alt2', 6: 'trigPrev', 7: 'trigNext', 11: 'stick' };

export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set(); // actions triggered since last poll
    this.usingGamepad = false;
    this.padConnected = false;
    this.padName = '';
    this.prevPad = {};
    this.navPrev = {};
    this.navRepeat = {};
    this.uiBoost = false; // held via the on-screen BOOST button
    this.capture = null; // key-rebinding: callback for the next key press
    this.steerSensitivity = 1;
    this.suppressPadUntilRelease = false;
    this.lookDX = 0;
    this.lookDY = 0;
    this.setBindings({});

    window.addEventListener('keydown', (e) => {
      if (this.capture) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const cb = this.capture;
        this.capture = null;
        cb(e.code === 'Escape' ? null : e.code);
        return;
      }
      if (e.code === 'F3' || e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab') {
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
      }
      if (!e.repeat) {
        for (const [action, codes] of Object.entries(this.bindings)) {
          if (!ACTIONS[action].hold && codes.includes(e.code)) this.pressed.add(action);
        }
      }
      this.down.add(e.code);
      this.usingGamepad = false;
    }, true);
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    window.addEventListener('gamepadconnected', (e) => { this.padConnected = true; this.padName = e.gamepad.id; this.onPadChange?.(true, e.gamepad.id); });
    window.addEventListener('gamepaddisconnected', () => { this.padConnected = !!this.pad(); this.onPadChange?.(this.padConnected, ''); });
  }

  /** Bind a canvas for mouse free-look (drag with any button). */
  attachLook(canvas) {
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.lookDX += (e.clientX - drag.x) * 0.005;
      this.lookDY += (e.clientY - drag.y) * 0.004;
      drag = { x: e.clientX, y: e.clientY };
    });
    const end = () => (drag = null);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Mouse wheel: camera distance (+1 = further per notch).
    this.zoomSteps = 0;
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomSteps += Math.sign(e.deltaY); }, { passive: false });
  }

  /** Apply keyboard binding overrides ({ action: [codes] }) on top of the defaults. */
  setBindings(overrides = {}) {
    this.bindings = {};
    for (const [a, def] of Object.entries(ACTIONS)) {
      const o = overrides[a];
      this.bindings[a] = Array.isArray(o) ? o.filter(Boolean).slice(0, 2) : [...def.keys];
    }
  }

  /** The next key press goes to cb(code) (null if Esc was pressed) instead of the game. */
  startCapture(cb) {
    this.capture = cb;
  }

  key(name) {
    return this.bindings[name].some((c) => this.down.has(c)) ? 1 : 0;
  }

  consume(action) {
    const had = this.pressed.has(action);
    this.pressed.delete(action);
    return had;
  }

  isHeld(action) {
    return this.bindings[action].some((c) => this.down.has(c)) || !!this.padHeld?.[action];
  }

  pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    return pads && Array.from(pads).find((p) => p && p.connected);
  }

  /** Gamepad rumble (if the pad supports it). strength 0..1. */
  rumble(strength, ms = 180) {
    if (!this.usingGamepad) return;
    const pad = this.pad();
    pad?.vibrationActuator?.playEffect?.('dual-rumble', {
      duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.6),
    }).catch?.(() => {});
  }

  /** Ignore the controller's driving inputs until every button is released (after leaving a menu with A). */
  suppressPad() {
    this.suppressPadUntilRelease = true;
  }

  /** Returns the current driving axes (keyboard and gamepad merged). */
  poll() {
    let throttle = this.key('throttle');
    let brake = this.key('brake');
    let steer = this.key('right') - this.key('left');
    let handbrake = this.key('handbrake');
    let boost = !!this.key('boost') || this.uiBoost;

    const pad = this.pad();
    this.padHeld = {};
    this.padConnected = !!pad;
    if (pad) {
      const dz = (v, d = 0.12) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
      if (this.suppressPadUntilRelease) {
        const any = pad.buttons.some((b) => b?.pressed) || Math.abs(pad.axes[0] || 0) > 0.3;
        if (!any) this.suppressPadUntilRelease = false;
        for (const i of Object.keys(PAD_EDGES)) this.prevPad[i] = !!pad.buttons[i]?.pressed;
        return { throttle, brake, steer, handbrake, boost, analog: false };
      }
      const lx = dz(pad.axes[0] || 0);
      const rt = pad.buttons[7]?.value || 0;
      const lt = pad.buttons[6]?.value || 0;
      const a = pad.buttons[0]?.pressed;
      if (Math.abs(lx) > 0 || rt > 0.05 || lt > 0.05 || a) this.usingGamepad = true;
      if (this.usingGamepad) {
        // Expo curve on the stick for finer control near centre; higher sensitivity = less expo, more reach.
        const s = this.steerSensitivity;
        const expo = Math.min(1.9, Math.max(0.9, 1.4 - (s - 1) * 0.9));
        const st = Math.min(1, Math.pow(Math.abs(lx), expo) * (0.85 + 0.15 * s));
        steer = Math.sign(lx) * st || steer;
        throttle = Math.max(throttle, rt);
        brake = Math.max(brake, lt);
        handbrake = Math.max(handbrake, a ? 1 : 0);
      }
      if (pad.buttons[2]?.pressed) boost = true; // X / Square
      for (const [i, action] of Object.entries(PAD_EDGES)) {
        const p = !!pad.buttons[i]?.pressed;
        // In menus the D-pad navigates, so its driving shortcuts (map, minimap, interact) stay quiet.
        if (p && !this.prevPad[i] && !(this.menuMode && i >= 12 && i <= 15)) { this.pressed.add(action); this.usingGamepad = true; }
        this.prevPad[i] = p;
      }
      this.padHeld.lookBack = !!pad.buttons[1]?.pressed;
      // Right stick: free look.
      const rx = dz(pad.axes[2] || 0, 0.18), ry = dz(pad.axes[3] || 0, 0.18);
      if (rx || ry) { this.padLookX = rx; this.padLookY = ry; } else { this.padLookX = this.padLookY = 0; }
    }
    return { throttle, brake, steer, handbrake, boost, analog: this.usingGamepad };
  }

  /** Free-look delta since the last call (mouse drag + right stick over dt), in radians before sensitivity. */
  takeLook(dt) {
    const x = this.lookDX + (this.padLookX || 0) * 2.6 * dt;
    const y = this.lookDY + (this.padLookY || 0) * 1.6 * dt;
    this.lookDX = this.lookDY = 0;
    return [x, y];
  }

  /**
   * Menu navigation from the controller (D-pad / left stick with key-repeat, A, B, LB, RB, X, Y).
   * Returns a list of events: up, down, left, right, confirm, back, tabPrev, tabNext, alt, alt2, trigPrev, trigNext, stick (right stick pressed).
   */
  pollNav(dt) {
    const out = [];
    const pad = this.pad();
    if (!pad) return out;
    const held = {};
    for (const [i, ev] of Object.entries(NAV_BUTTONS)) if (pad.buttons[i]?.pressed) held[ev] = true;
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    if (ay < -0.55) held.up = true;
    if (ay > 0.55) held.down = true;
    if (ax < -0.55) held.left = true;
    if (ax > 0.55) held.right = true;
    for (const ev of ['up', 'down', 'left', 'right', 'confirm', 'back', 'tabPrev', 'tabNext', 'alt', 'alt2', 'trigPrev', 'trigNext', 'stick']) {
      if (held[ev]) {
        const repeat = ['up', 'down', 'left', 'right'].includes(ev);
        if (!this.navPrev[ev]) { out.push(ev); this.navRepeat[ev] = 0.42; }
        else if (repeat) {
          this.navRepeat[ev] -= dt;
          if (this.navRepeat[ev] <= 0) { out.push(ev); this.navRepeat[ev] = 0.11; }
        }
      }
      this.navPrev[ev] = !!held[ev];
    }
    if (out.length) this.usingGamepad = true;
    return out;
  }
}
