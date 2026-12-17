import { ACTIONS, RESERVED, keyName } from '../core/Input.js';

/** Controller layout shown on the Controller tab (fixed, standard / Xbox mapping). */
const PAD_LAYOUT = [
  ['RT', 'Accelerate'], ['LT', 'Brake · reverse when stopped'], ['Left stick', 'Steer'], ['Right stick', 'Look around'],
  ['A', 'Handbrake'], ['X', 'Nitro boost'], ['B', 'Look back'], ['Y', 'Change camera'],
  ['LB / RB', 'Shift down / up (manual gearbox)'], ['D-pad up', 'Interact (fuel, repair, wash, park)'], ['D-pad down', 'Map'],
  ['D-pad left', 'Show / hide minimap'], ['View', 'Recover car'], ['Menu', 'Pause'],
];
const PAD_MENU = [['D-pad / left stick', 'Move'], ['A', 'Select'], ['B', 'Back'], ['LB / RB', 'Switch tabs'], ['← →', 'Change a setting']];

/**
 * Key remapping. Each action has two key slots. Picking a slot waits for the next key; a key that is
 * already used elsewhere is moved to the new action (the old slot is cleared and the player is told).
 */
export class ControlsPanel {
  constructor(root, settings, input, { onToast, onSound } = {}) {
    this.root = root;
    this.settings = settings;
    this.input = input;
    this.onToast = onToast || (() => {});
    this.onSound = onSound || (() => {});
    this.body = root.querySelector('.ctl-body');
    this.tab = 'keyboard';
    this.hint = root.querySelector('.ctl-hint');
    root.querySelector('.tabs').onclick = (e) => {
      const b = e.target.closest('.tab');
      if (b) this.showTab(b.dataset.tab);
    };
    this.input.onPadChange = () => { if (this.tab === 'pad') this.render(); this.onPadChange?.(); };
    this.render();
  }

  nextTab() {
    this.showTab(this.tab === 'keyboard' ? 'pad' : 'keyboard');
    this.onSound('move');
  }

  showTab(t) {
    this.tab = t;
    for (const b of this.root.querySelectorAll('.tabs .tab')) b.classList.toggle('on', b.dataset.tab === t);
    this.hint.textContent = t === 'keyboard' ? 'Pick a key, then press the new one · Backspace clears' : 'The controller layout is fixed';
    this.render();
  }

  bindings() {
    return this.input.bindings;
  }

  save() {
    const b = this.bindings();
    this.settings.set('keyBindings', Object.fromEntries(Object.entries(b).map(([a, c]) => [a, [...c]])));
  }

  render() {
    if (this.tab === 'pad') {
      const pad = this.input.pad();
      const status = pad ? `<div class="pad-ok">Controller connected: ${pad.id.replace(/\(.*\)/, '').trim() || 'gamepad'}</div>` : '<div class="pad-none">No controller detected. Connect an Xbox (or other standard) controller and press any button.</div>';
      this.body.innerHTML = `${status}<h3>Driving</h3><table class="ctl-table">${PAD_LAYOUT.map(([b, t]) => `<tr><td><span class="padbtn">${b}</span></td><td>${t}</td></tr>`).join('')}</table>
        <h3>Menus</h3><table class="ctl-table">${PAD_MENU.map(([b, t]) => `<tr><td><span class="padbtn">${b}</span></td><td>${t}</td></tr>`).join('')}</table>`;
      return;
    }
    const b = this.bindings();
    let html = '', group = '';
    for (const [a, def] of Object.entries(ACTIONS)) {
      if (def.group !== group) { group = def.group; html += `<h3>${group}</h3>`; }
      const slot = (i) => {
        const code = b[a][i];
        const locked = RESERVED.has(code);
        return `<button class="keycap${code ? '' : ' empty'}${locked ? ' locked' : ''}" data-a="${a}" data-slot="${i}"${locked ? ' disabled title="Esc always opens the menu"' : ''}>${code ? keyName(code) : '—'}</button>`;
      };
      html += `<div class="ctl-row"><span>${def.label}</span><span class="ctl-keys">${slot(0)}${slot(1)}</span></div>`;
    }
    this.body.innerHTML = html;
    this.body.onclick = (e) => {
      const k = e.target.closest('.keycap');
      if (k && !k.disabled) this.capture(k.dataset.a, Number(k.dataset.slot), k);
    };
  }

  /** Wait for a key for action `a`, slot `slot`. */
  capture(a, slot, el) {
    this.onSound('ok');
    el.classList.add('waiting');
    el.textContent = 'Press a key…';
    this.capturing = true;
    this.input.startCapture((code) => {
      this.capturing = false;
      const b = this.bindings();
      if (code === 'Backspace' || code === 'Delete') {
        b[a][slot] = undefined;
        b[a] = b[a].filter(Boolean);
        this.save();
      } else if (code && RESERVED.has(code)) {
        this.onToast(`${keyName(code)} is reserved for the menu`);
      } else if (code) {
        let moved = '';
        for (const [other, codes] of Object.entries(b)) {
          const i = codes.indexOf(code);
          if (i >= 0 && !(other === a && i === slot)) {
            codes.splice(i, 1);
            if (other !== a) moved = ACTIONS[other].label;
          }
        }
        const cur = b[a].slice(0, 2);
        cur[slot] = code;
        b[a] = cur.filter(Boolean);
        this.save();
        this.onToast(moved ? `${keyName(code)} → ${ACTIONS[a].label} (removed from ${moved})` : `${keyName(code)} → ${ACTIONS[a].label}`);
      }
      this.render();
      // Keep focus on the same key slot for keyboard / controller users.
      this.body.querySelector(`.keycap[data-a="${a}"][data-slot="${Math.min(slot, (b[a] || []).length)}"]`)?.focus()
        || this.body.querySelector(`.keycap[data-a="${a}"]`)?.focus();
    });
  }

  resetKeys() {
    this.settings.set('keyBindings', {});
    this.onToast('Keys reset to the defaults');
    this.render();
  }

  /** Quick-reference table for the H overlay. */
  static helpRows(bindings) {
    const rows = ['throttle', 'brake', 'left', 'right', 'handbrake', 'boost', 'camera', 'lookBack', 'interact', 'map', 'minimap', 'shiftDown', 'shiftUp', 'reset', 'testArea', 'pause', 'telemetry'];
    return rows.map((a) => {
      const keys = (bindings[a] || []).map((c) => `<kbd>${keyName(c)}</kbd>`).join(' ') || '<span class="dim">unbound</span>';
      return `<tr><td>${keys}</td><td>${ACTIONS[a].label}</td><td class="pad">${ACTIONS[a].pad || ''}</td></tr>`;
    }).join('');
  }
}
