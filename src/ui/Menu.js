import { SettingsPanel } from './SettingsPanel.js';
import { ControlsPanel } from './ControlsPanel.js';

const FOCUSABLE = 'button:not([disabled]):not([hidden]), input:not([disabled]), [tabindex="0"]';

/**
 * Menus: title screen, pause menu, settings and controls, as a stack of screens.
 * Works with mouse, keyboard (arrow keys, Enter, Esc) and controller (D-pad / stick, A, B, LB / RB),
 * using real DOM focus so all three can be mixed.
 */
export class Menu {
  constructor(root, settings, input, handlers) {
    this.root = root;
    this.settings = settings;
    this.input = input;
    this.handlers = handlers;
    this.screens = {
      title: root.querySelector('#start'),
      pause: root.querySelector('#pause'),
      settings: root.querySelector('#settings'),
      controls: root.querySelector('#controls'),
      map: root.querySelector('#map'),
      dialog: root.querySelector('#dialog'),
    };
    this.mapScreen = null; // set by the game (needs the city)
    this.helpEl = root.querySelector('#help');
    this.stack = ['title'];
    this.lastFocus = {};
    const sound = (k) => handlers.onSound?.(k);
    this.sound = sound;

    this.settingsPanel = new SettingsPanel(this.screens.settings, settings, { onOpenControls: () => this.push('controls'), onSound: sound });
    this.controlsPanel = new ControlsPanel(this.screens.controls, settings, input, { onToast: (m) => handlers.onToast?.(m), onSound: sound });
    this.controlsPanel.onPadChange = () => this.updatePadStatus();

    const on = (id, fn) => { root.querySelector(id).onclick = () => { sound('ok'); fn(); }; };
    // Title
    on('#btn-start-settings', () => this.push('settings'));
    on('#btn-start-controls', () => this.push('controls'));
    // Pause
    on('#btn-resume', () => this.close());
    on('#btn-settings', () => this.push('settings'));
    on('#btn-help', () => this.push('controls'));
    on('#btn-reset', () => { handlers.onReset(); this.close(); });
    on('#btn-lab', () => { handlers.onTestArea(); this.close(); });
    const rec = root.querySelector('#btn-record');
    rec.disabled = !handlers.onRecord;
    if (rec.disabled) rec.querySelector('.btn-sub').textContent = '· not in this browser';
    on('#btn-record', () => { this.close(); handlers.onRecord(); });
    on('#btn-quit', () => handlers.onQuitToTitle());
    on('#btn-map', () => this.openMap());
    on('#btn-map-back', () => this.back());
    on('#btn-dialog-back', () => this.back());
    root.querySelector('#btn-map-clear').onclick = () => this.mapScreen?.clear();
    this.repairBtn = root.querySelector('#btn-repair');
    this.repairBtn.onclick = () => { sound('ok'); handlers.onRepair(); this.updateRepair(1); };
    root.querySelector('#btn-garage').onclick = () => {
      sound('ok');
      // Stay paused; the garage takes over the screen.
      this.hideAll();
      handlers.onGarage();
    };
    // Settings / controls
    on('#btn-settings-back', () => this.pop());
    on('#btn-settings-reset', () => { settings.reset(); handlers.onToast?.('Settings reset to the defaults'); });
    on('#btn-controls-back', () => this.pop());
    on('#btn-controls-reset', () => this.controlsPanel.resetKeys());
    // Help (H)
    on('#btn-help-close', () => this.toggleHelp(false));
    on('#btn-help-edit', () => { this.toggleHelp(false); if (this.stack.length === 0) this.show(); this.push('controls'); });

    settings.onChange((k) => {
      if (k === null || k === 'keyBindings') this.renderHelp();
    });
    this.updatePadStatus();
    this.render();

    // Keyboard navigation (arrow keys). Enter / Space activate buttons natively; Esc is the game's "pause" action.
    window.addEventListener('keydown', (e) => {
      if (!this.active || this.input.capture || this.handlers.isGarageOpen?.()) return;
      const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
      const ev = map[e.code];
      if (ev) {
        e.preventDefault();
        this.nav(ev);
      } else if (e.code === 'Enter' && document.activeElement?.type === 'range') {
        e.preventDefault();
      }
    });
  }

  get current() {
    return this.stack[this.stack.length - 1];
  }

  /** Any menu screen on top of the game (title, pause, settings, controls, map). */
  get active() {
    return this.stack.length > 0;
  }

  /** The pause menu (or one of its sub screens) is open over a running game. */
  get open() {
    return this.stack[0] === 'pause';
  }

  render() {
    for (const [name, el] of Object.entries(this.screens)) el.classList.toggle('show', name === this.current);
    this.root.classList.toggle('in-menu', this.active);
    const el = this.screens[this.current];
    if (!el) return;
    // Focus what was focused last time on this screen, else its first control.
    requestAnimationFrame(() => {
      const last = this.lastFocus[this.current];
      const target = last && el.contains(last) && last.offsetParent ? last : this.focusables()[0];
      target?.focus({ preventScroll: false });
    });
  }

  push(name) {
    if (this.current && document.activeElement) this.lastFocus[this.current] = document.activeElement;
    this.stack.push(name);
    if (name === 'controls') this.controlsPanel.render();
    this.render();
    if (name === 'map') this.mapScreen?.open();
  }

  /**
   * A small menu of choices over the game (pauses it). spec: { title, text, items: [{ label, sub, fn }], back }.
   * back: false hides the dialog's own Back button (when an item already closes it).
   * Each item runs its fn; the fn decides whether to close the menu.
   */
  showDialog(spec) {
    const el = this.screens.dialog;
    el.querySelector('.dlg-title').textContent = spec.title;
    el.querySelector('.dlg-text').textContent = spec.text || '';
    const box = el.querySelector('.dlg-items');
    box.replaceChildren();
    for (const it of spec.items) {
      const b = document.createElement('button');
      b.className = 'btn' + (it.primary ? ' primary' : '');
      b.innerHTML = `${it.label}${it.sub ? ` <span class="btn-sub">${it.sub}</span>` : ''}`;
      if (it.id) b.id = it.id;
      b.onclick = () => { this.sound('ok'); it.fn(); };
      box.appendChild(b);
    }
    el.querySelector('#btn-dialog-back').hidden = spec.back === false;
    this.lastFocus.dialog = null;
    if (this.active) return this.push('dialog');
    this.stack = ['dialog'];
    this.render();
    this.handlers.onPause(true);
  }

  /** Map & GPS: over the pause menu, or straight from driving (which pauses the game). */
  openMap() {
    if (!this.mapScreen) return;
    if (this.active) return this.push('map');
    this.stack = ['map'];
    this.render();
    this.mapScreen.open();
    this.handlers.onPause(true);
  }

  pop() {
    if (this.stack.length <= 1) return;
    this.sound('back');
    this.stack.pop();
    this.render();
  }

  hideAll() {
    if (this.current && document.activeElement) this.lastFocus[this.current] = document.activeElement;
    for (const el of Object.values(this.screens)) el.classList.remove('show');
    this.root.classList.remove('in-menu');
  }

  // ---- API used by the game ----
  showTitle() {
    this.stack = ['title'];
    this.render();
  }

  /** Open the pause menu. */
  show() {
    this.stack = ['pause'];
    this.render();
    this.handlers.onPause(true);
  }

  /** Close every menu and resume. */
  close() {
    this.stack = [];
    this.hideAll();
    this.toggleHelp(false);
    this.handlers.onPause(false);
  }

  toggle() {
    if (this.open) this.close();
    else this.show();
  }

  /** Back from the garage to whichever menu opened it. */
  reshow() {
    if (!this.stack.length) this.stack = ['pause'];
    this.render();
  }

  /** Esc / B / Menu button: one level back; from the pause menu, resume; from the title screen, nothing. */
  back() {
    if (this.helpEl.classList.contains('show')) return this.toggleHelp(false);
    if (this.stack.length > 1) return this.pop();
    if (this.current === 'pause' || this.current === 'map' || this.current === 'dialog') { this.sound('back'); this.close(); return; }
    if (!this.active && this.handlers.canPause?.()) this.show();
  }

  updateRepair(overall) {
    const pct = Math.round(overall * 100);
    this.repairBtn.querySelector('.btn-sub').textContent = `· ${pct}%`;
    this.repairBtn.classList.toggle('damaged', pct < 100);
    this.repairBtn.disabled = pct >= 100;
  }

  toggleHelp(force) {
    const on = force ?? !this.helpEl.classList.contains('show');
    this.helpEl.classList.toggle('show', on);
    if (on) this.renderHelp();
  }

  renderHelp() {
    this.helpEl.querySelector('.help-table').innerHTML = ControlsPanel.helpRows(this.input.bindings);
  }

  updatePadStatus() {
    const el = this.root.querySelector('#pad-status');
    const pad = this.input.pad();
    el.textContent = pad ? 'Controller connected' : '';
    el.classList.toggle('on', !!pad);
  }

  // ---- Navigation ----
  focusables() {
    const el = this.helpEl.classList.contains('show') ? this.helpEl : this.screens[this.current];
    if (!el) return [];
    return [...el.querySelectorAll(FOCUSABLE)].filter((e) => e.offsetParent !== null && e.tabIndex !== -1);
  }

  /** Navigation event from the keyboard or the controller. */
  nav(ev) {
    if (this.input.capture) return;
    if (ev === 'back') return this.back();
    if (this.current === 'map' && this.mapScreen?.nav(ev)) return;
    if (ev === 'tabPrev' || ev === 'tabNext') {
      const d = ev === 'tabNext' ? 1 : -1;
      if (this.current === 'settings') this.settingsPanel.nextTab(d);
      else if (this.current === 'controls') this.controlsPanel.nextTab();
      return;
    }
    if (!['up', 'down', 'left', 'right', 'confirm', 'alt', 'alt2'].includes(ev)) return; // triggers: garage only
    const list = this.focusables();
    if (!list.length) return;
    let cur = document.activeElement;
    if (!list.includes(cur)) {
      list[0].focus();
      this.sound('move');
      return;
    }
    if (ev === 'confirm') {
      cur.click();
      return;
    }
    if ((ev === 'left' || ev === 'right') && cur.adjust) {
      cur.adjust(ev === 'right' ? 1 : -1);
      return;
    }
    const next = spatialNext(cur, list, ev);
    if (next && next !== cur) {
      next.focus();
      next.scrollIntoView?.({ block: 'nearest' });
      this.sound('move');
    }
  }
}

/** The nearest focusable element in a direction (up / down wrap around). */
function spatialNext(cur, list, dir) {
  const r = cur.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const v = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === cur) continue;
    const q = el.getBoundingClientRect();
    const dx = q.left + q.width / 2 - cx, dy = q.top + q.height / 2 - cy;
    const along = dx * v[0] + dy * v[1];
    if (along <= 4) continue;
    const across = Math.abs(dx * v[1]) + Math.abs(dy * v[0]);
    const score = along + across * 2.5;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (!best && (dir === 'up' || dir === 'down')) {
    const i = list.indexOf(cur);
    best = dir === 'down' ? list[0] : list[list.length - 1];
    if (i < 0) best = list[0];
  }
  return best;
}
