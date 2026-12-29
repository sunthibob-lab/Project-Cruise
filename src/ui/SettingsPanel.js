import { GRAPHICS_PRESETS, PRESET_KEYS } from './Settings.js';
import { HANDLING } from '../vehicle/Handling.js';

const pct = (v) => `${Math.round(v * 100)}%`;

/**
 * Every option in the settings screen. type: toggle | choice | range | button.
 * Choices and toggles are single focusable rows: Enter / A / click changes them, ← → steps through them.
 */
export const SCHEMA = [
  {
    tab: 'Gameplay',
    items: [
      { h: 'Handling' },
      { k: 'handling', label: 'Handling preset', type: 'choice', options: [['easy', 'Easy'], ['normal', 'Normal'], ['simulation', 'Simulation']], help: 'Easy: most help and stability · Normal: balanced · Simulation: realistic tyres, fewer aids. Also sets the assists below.' },
      { h: 'Driving assists' },
      { k: 'abs', label: 'ABS (anti-lock brakes)', type: 'toggle' },
      { k: 'tcs', label: 'Traction and stability control', type: 'toggle' },
      { k: 'steeringAssist', label: 'Countersteer assist', type: 'toggle' },
      { k: 'autoGearbox', label: 'Automatic gearbox', type: 'toggle' },
      { h: 'Steering' },
      { k: 'steerSensitivity', label: 'Steering sensitivity', type: 'range', min: 0.5, max: 1.8, step: 0.05, fmt: pct, help: 'How quickly a key or the stick turns the wheel' },
      { k: 'steerCentering', label: 'Steering self-centring', type: 'range', min: 0.5, max: 1.6, step: 0.05, fmt: pct, help: 'How quickly the wheel returns to the centre when you let go' },
      { h: 'World' },
      { k: 'traffic', label: 'Traffic density', type: 'choice', options: [['off', 'Off'], ['light', 'Light'], ['normal', 'Normal'], ['heavy', 'Heavy']] },
    ],
  },
  {
    tab: 'Camera',
    items: [
      { h: 'View' },
      { k: 'fov', label: 'Field of view', type: 'range', min: 55, max: 90, step: 1, fmt: (v) => `${v}°` },
      { k: 'cameraDistance', label: 'Chase camera distance', type: 'range', min: 0.7, max: 1.6, step: 0.05, fmt: pct, help: 'Also the mouse wheel or [ and ] while driving' },
      { k: 'cameraSensitivity', label: 'Free-look sensitivity', type: 'range', min: 0.3, max: 2, step: 0.05, fmt: pct, help: 'Drag the mouse or use the right stick to look around' },
      { h: 'Comfort' },
      { k: 'screenShake', label: 'Screen shake', type: 'toggle', help: 'Crash and high-speed camera shake' },
    ],
  },
  {
    tab: 'Graphics',
    items: [
      { h: 'Quality' },
      { k: 'graphics', label: 'Quality preset', type: 'choice', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra'], ['custom', 'Custom']] },
      { k: 'shadows', label: 'Shadows', type: 'toggle' },
      { k: 'shadowQuality', label: 'Shadow detail', type: 'choice', options: [['low', 'Low'], ['high', 'High'], ['ultra', 'Ultra']] },
      { k: 'renderScale', label: 'Render resolution', type: 'range', min: 0.5, max: 1.5, step: 0.05, fmt: pct },
      { k: 'viewDistance', label: 'View distance', type: 'range', min: 0.5, max: 1.5, step: 0.05, fmt: pct },
      { k: 'surfaceDetail', label: 'Surface detail', type: 'choice', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], help: 'How sharp roads and walls stay at a distance. Low also loads smaller textures (from the next start)' },
      { k: 'bloom', label: 'Glow around lights', type: 'toggle', help: 'At night, street lamps, neon signs and car lights shine out over their edges.' },
      { k: 'filmLook', label: 'Film look', type: 'toggle', help: 'Deeper blacks, warm highlights, cool shadows, a light vignette, streaks on the brightest lights and fine grain.' },
      { k: 'motionBlur', label: 'Motion blur', type: 'toggle', help: 'The street blurs with speed; your car stays sharp. Clips you record always have it.' },
      { h: 'Light and weather' },
      { k: 'timeOfDay', label: 'Time of day', type: 'choice', options: [['cycle', 'Changes'], ['day', 'Day'], ['sunset', 'Sunset'], ['night', 'Night']], help: 'Changes: the sun moves and a whole day takes 30 minutes' },
      { k: 'wetRoads', label: 'Road surface', type: 'choice', options: [['auto', 'Auto'], ['dry', 'Dry'], ['wet', 'Wet']], help: 'Looks only: the grip is the same. Auto: damp at night, dry by day' },
    ],
  },
  {
    tab: 'Audio',
    items: [
      { h: 'Volume' },
      { k: 'volume', label: 'Master', type: 'range', min: 0, max: 1, step: 0.05, fmt: pct },
      { k: 'volumeEngine', label: 'Engine and tires', type: 'range', min: 0, max: 1, step: 0.05, fmt: pct },
      { k: 'volumeEffects', label: 'Effects (crashes, horns, sirens, menus)', type: 'range', min: 0, max: 1, step: 0.05, fmt: pct },
    ],
  },
  {
    tab: 'Interface',
    items: [
      { h: 'HUD' },
      { k: 'hudScale', label: 'HUD size', type: 'range', min: 0.7, max: 1.4, step: 0.05, fmt: pct },
      { k: 'minimap', label: 'Minimap', type: 'toggle' },
      { k: 'units', label: 'Speed units', type: 'choice', options: [['kmh', 'km/h'], ['mph', 'mph']] },
      { k: 'telemetry', label: 'Telemetry overlay (F3)', type: 'toggle' },
      { h: 'Controls' },
      { id: 'controls', label: 'Keyboard keys and controller…', type: 'button' },
    ],
  },
];

/** Builds the settings screen and keeps it in sync with the Settings store. */
export class SettingsPanel {
  constructor(root, settings, { onOpenControls, onSound } = {}) {
    this.root = root;
    this.settings = settings;
    this.onSound = onSound || (() => {});
    this.tabsEl = root.querySelector('.tabs');
    this.bodyEl = root.querySelector('.tab-body');
    this.rows = new Map(); // key -> { item, el, render() }
    this.tabIndex = 0;

    this.tabsEl.innerHTML = SCHEMA.map((t, i) => `<button class="tab${i === 0 ? ' on' : ''}" role="tab" data-i="${i}">${t.tab}</button>`).join('');
    this.tabsEl.onclick = (e) => {
      const b = e.target.closest('.tab');
      if (b) this.showTab(Number(b.dataset.i));
    };
    this.pages = SCHEMA.map((t) => {
      const page = document.createElement('div');
      page.className = 'tab-page';
      for (const item of t.items) page.appendChild(this.buildItem(item, { onOpenControls }));
      this.bodyEl.appendChild(page);
      return page;
    });
    this.showTab(0);
    settings.onChange((k) => {
      if (k === null) for (const r of this.rows.values()) r.render();
      else this.rows.get(k)?.render();
    });
  }

  showTab(i) {
    this.tabIndex = (i + SCHEMA.length) % SCHEMA.length;
    [...this.tabsEl.children].forEach((b, j) => b.classList.toggle('on', j === this.tabIndex));
    this.pages.forEach((p, j) => p.classList.toggle('on', j === this.tabIndex));
  }

  nextTab(d) {
    this.showTab(this.tabIndex + d);
    this.onSound('move');
  }

  /** Change a setting from the UI. Changing one graphics option turns the preset into "Custom". */
  apply(k, v) {
    if (k === 'handling') {
      // A handling preset also sets the assist toggles to its defaults (they can still be changed one by one).
      this.settings.setMany({ handling: v, ...(HANDLING[v]?.assists || {}) });
      return;
    }
    if (k === 'graphics') {
      if (GRAPHICS_PRESETS[v]) this.settings.setMany({ graphics: v, ...GRAPHICS_PRESETS[v] });
      else this.settings.set('graphics', v);
      return;
    }
    if (PRESET_KEYS.includes(k)) {
      const preset = GRAPHICS_PRESETS[this.settings.get('graphics')];
      this.settings.setMany({ [k]: v, graphics: preset && preset[k] !== v ? 'custom' : this.settings.get('graphics') });
      return;
    }
    this.settings.set(k, v);
  }

  buildItem(item, { onOpenControls }) {
    if (item.h) {
      const h = document.createElement('h3');
      h.textContent = item.h;
      return h;
    }
    const s = this.settings;
    let el;
    if (item.type === 'toggle') {
      el = document.createElement('button');
      el.className = 'set-row toggle';
      el.setAttribute('role', 'switch');
      el.innerHTML = `<span class="set-label">${item.label}${item.help ? `<small>${item.help}</small>` : ''}</span><span class="tgl"><i></i></span>`;
      el.onclick = () => { this.apply(item.k, !s.get(item.k)); this.onSound('ok'); };
      el.adjust = (d) => { const v = d > 0; if (s.get(item.k) !== v) { this.apply(item.k, v); this.onSound('move'); } };
      this.rows.set(item.k, { item, el, render: () => el.setAttribute('aria-checked', String(!!s.get(item.k))) });
    } else if (item.type === 'choice') {
      el = document.createElement('button');
      el.className = 'set-row choice';
      el.innerHTML = `<span class="set-label">${item.label}${item.help ? `<small>${item.help}</small>` : ''}</span><span class="stp"><i class="stp-prev">‹</i><b></b><i class="stp-next">›</i></span>`;
      const step = (d) => {
        const opts = item.options.filter(([v]) => v !== 'custom' || s.get(item.k) === 'custom');
        let i = opts.findIndex(([v]) => v === s.get(item.k));
        i = (i + d + opts.length) % opts.length;
        this.apply(item.k, opts[i][0]);
        this.onSound('move');
      };
      el.onclick = (e) => step(e.target.classList.contains('stp-prev') ? -1 : 1);
      el.adjust = step;
      const b = el.querySelector('b');
      this.rows.set(item.k, { item, el, render: () => { b.textContent = (item.options.find(([v]) => v === s.get(item.k)) || [0, s.get(item.k)])[1]; } });
    } else if (item.type === 'range') {
      el = document.createElement('label');
      el.className = 'set-row range';
      el.innerHTML = `<span class="set-label">${item.label}${item.help ? `<small>${item.help}</small>` : ''}</span><span class="rng"><input type="range" min="${item.min}" max="${item.max}" step="${item.step}" data-setting="${item.k}" /><output></output></span>`;
      const input = el.querySelector('input'), out = el.querySelector('output');
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        out.textContent = item.fmt ? item.fmt(v) : v;
        this.apply(item.k, v);
      });
      input.adjust = (d) => {
        if (d > 0) input.stepUp(); else input.stepDown();
        input.dispatchEvent(new Event('input'));
        this.onSound('move');
      };
      this.rows.set(item.k, { item, el, render: () => {
        const v = s.get(item.k);
        if (document.activeElement !== input || parseFloat(input.value) !== v) input.value = v;
        out.textContent = item.fmt ? item.fmt(v) : v;
      } });
    } else if (item.type === 'button') {
      el = document.createElement('button');
      el.className = 'set-row link';
      el.innerHTML = `<span class="set-label">${item.label}</span><span class="stp">›</span>`;
      el.onclick = () => { this.onSound('ok'); if (item.id === 'controls') onOpenControls?.(); };
    }
    return el;
  }
}
