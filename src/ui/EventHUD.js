/**
 * Event HUD: the event panel (title, big timer or score, a few rows), the start countdown and big
 * centre banners ("CHECKPOINT", "LAP 2/2", "FINISH"). Only touches the DOM when something changed.
 */
export class EventHUD {
  constructor(root) {
    this.root = root;
    this.panel = root.querySelector('#event');
    this.title = this.panel.querySelector('.ev-title');
    this.kind = this.panel.querySelector('.ev-kind');
    this.bigLabel = this.panel.querySelector('.ev-big-label');
    this.big = this.panel.querySelector('.ev-big');
    this.rows = this.panel.querySelector('.ev-rows');
    this.countEl = root.querySelector('#countdown');
    this.bannerEl = root.querySelector('#banner');
    this.last = '';
    this.lastCount = null;
    this.bannerTimer = 0;
  }

  /** info: { title, kind, color, bigLabel, big, rows: [[label, value, cls?]] } or null to hide. */
  set(info) {
    const key = info ? JSON.stringify(info) : '';
    if (key === this.last) return;
    this.last = key;
    this.panel.classList.toggle('show', !!info);
    this.root.classList.toggle('event-on', !!info);
    if (!info) return;
    this.panel.style.setProperty('--ev', info.color || '#ffd23d');
    this.title.textContent = info.title;
    this.kind.textContent = info.kind || '';
    this.bigLabel.textContent = info.bigLabel || '';
    this.big.textContent = info.big ?? '';
    const rows = info.rows || [];
    while (this.rows.children.length > rows.length) this.rows.lastChild.remove();
    rows.forEach(([k, v, cls], i) => {
      let r = this.rows.children[i];
      if (!r) {
        r = document.createElement('div');
        r.className = 'ev-row';
        r.innerHTML = '<span></span><b></b>';
        this.rows.appendChild(r);
      }
      r.firstChild.textContent = k;
      r.lastChild.textContent = v;
      r.lastChild.className = cls || '';
    });
  }

  /** n: 3 / 2 / 1, 'GO', or null to hide. */
  countdown(n) {
    if (n === this.lastCount) return;
    this.lastCount = n;
    const el = this.countEl;
    el.classList.toggle('show', n !== null);
    if (n === null) return;
    el.textContent = String(n);
    el.classList.toggle('go', n === 'GO');
    el.classList.remove('tick');
    void el.offsetWidth; // restart the pop animation
    el.classList.add('tick');
  }

  banner(text, sub = '', color = '') {
    const el = this.bannerEl;
    el.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = text;
    el.appendChild(b);
    if (sub) {
      const s = document.createElement('span');
      s.textContent = sub;
      el.appendChild(s);
    }
    el.style.setProperty('--ev', color || '#ffd23d');
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    this.bannerTimer = 1.6;
  }

  update(dt) {
    if (this.bannerTimer > 0 && (this.bannerTimer -= dt) <= 0) this.bannerEl.classList.remove('show');
  }

  clear() {
    this.set(null);
    this.countdown(null);
    this.bannerEl.classList.remove('show');
    this.bannerTimer = 0;
  }
}

/** 83.456 -> "1:23.45" */
export function fmtTime(t) {
  if (!Number.isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

export const fmtMoney = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
