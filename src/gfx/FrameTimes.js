/**
 * How long the graphics card spends on each effect, for the telemetry overlay (F3). Film.js and Bloom.js mark where an
 * effect begins; the card's own timer (EXT_disjoint_timer_query_webgl2) answers a few frames later, so nothing waits
 * for it. Costs nothing while the overlay is closed. Browsers without the timer show the processor time only.
 */
export class FrameTimes {
  constructor(renderer) {
    this.gl = renderer.getContext();
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.on = false;
    this.asked = []; // { name, query, frame }
    this.free = [];
    this.open = false;
    this.name = '';
    this.frame = 0;
    this.sums = new Map(); // frame -> { name: ms }
    this.ms = {}; // smoothed, by effect
    this.cpu = 0;
    const shadows = renderer.shadowMap, draw = shadows.render;
    shadows.render = (...a) => {
      const before = this.name;
      if (!this.running || !a[0].length) { draw.apply(shadows, a); return; } // three also asks for the full-screen passes, which have no lights
      this.mark('Shadows');
      draw.apply(shadows, a);
      this.mark(before);
    };
  }

  get running() { return this.on && this.open; }

  /** A picture begins. */
  begin() {
    if (!this.on || !this.ext) return;
    this.collect();
    this.open = true;
    this.frame++;
    this.mark('City, cars and their lights');
  }

  /** From here on the time belongs to effect `name`. */
  mark(name) {
    if (!this.running || this.name === name) return;
    this.stop();
    if (this.asked.length > 200) return; // answers are not coming
    const query = this.free.pop() || this.gl.createQuery();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    this.asked.push({ name, query, frame: this.frame });
    this.name = name;
  }

  stop() {
    if (this.name) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.name = '';
  }

  end() {
    if (!this.open) return;
    this.stop();
    this.open = false;
  }

  collect() {
    const { gl, ext, asked, sums } = this, broken = gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (asked.length && gl.getQueryParameter(asked[0].query, gl.QUERY_RESULT_AVAILABLE)) {
      const { name, query, frame } = asked.shift(), ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      this.free.push(query);
      if (broken) { sums.clear(); continue; }
      const f = sums.get(frame) || sums.set(frame, {}).get(frame);
      f[name] = (f[name] || 0) + ms;
      if (asked.length && asked[0].frame === frame) continue;
      sums.delete(frame); // this frame is complete
      for (const k of new Set([...Object.keys(this.ms), ...Object.keys(f)])) this.ms[k] = (this.ms[k] ?? f[k] ?? 0) * 0.9 + (f[k] ?? 0) * 0.1;
    }
  }

  /** [name, ms] of every effect, slowest first. */
  list() { return Object.entries(this.ms).filter(([, v]) => v > 0.005).sort((a, b) => b[1] - a[1]); }
  get total() { return Object.values(this.ms).reduce((a, b) => a + b, 0); }
}
