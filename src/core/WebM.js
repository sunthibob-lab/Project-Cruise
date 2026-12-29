/**
 * Packs encoded video frames into a WebM file: one video track, a cluster at every key frame, and an index so
 * players can seek. frames: [{ data: Uint8Array, ms, key }] in order. Returns the parts of a Blob.
 */
const CLUSTER_MS = 30000; // times inside a cluster are 16 bits

const num = (v) => { const b = []; do { b.unshift(v % 256); v = Math.floor(v / 256); } while (v > 0); return Uint8Array.from(b); };
const float = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return b; };
const text = (s) => new TextEncoder().encode(s);
const length = (a) => (Array.isArray(a) ? a.reduce((n, x) => n + length(x), 0) : a.byteLength);

/** One EBML element: id, size (always 8 bytes), content (bytes or nested elements). */
function el(id, content) {
  const size = new Uint8Array(8);
  new DataView(size.buffer).setBigUint64(0, BigInt(length(content)));
  size[0] = 0x01;
  return [num(id), size, content];
}

export function webm(frames, { width, height, fps, codec }) {
  const end = frames.length ? frames[frames.length - 1].ms + 1000 / fps : 0;
  const head = el(0x1a45dfa3, [el(0x4286, num(1)), el(0x42f7, num(1)), el(0x42f2, num(4)), el(0x42f3, num(8)), el(0x4282, text('webm')), el(0x4287, num(4)), el(0x4285, num(2))]);
  const info = el(0x1549a966, [el(0x2ad7b1, num(1000000)), el(0x4489, float(end)), el(0x4d80, text('project-cruise')), el(0x5741, text('project-cruise'))]);
  const tracks = el(0x1654ae6b, el(0xae, [
    el(0xd7, num(1)), el(0x73c5, num(1)), el(0x83, num(1)), el(0x86, text(codec)), el(0x23e383, num(Math.round(1e9 / fps))),
    el(0xe0, [el(0xb0, num(width)), el(0xba, num(height))]),
  ]));
  const clusters = [], cues = [];
  let at = length(info) + length(tracks), list = null, t0 = 0;
  const close = () => { if (!list) return; const c = el(0x1f43b675, [el(0xe7, num(t0)), ...list]); clusters.push(c); at += length(c); };
  for (const f of frames) {
    const ms = Math.round(f.ms);
    if (!list || f.key || ms - t0 > CLUSTER_MS) {
      close();
      list = [];
      t0 = ms;
      if (f.key) cues.push(el(0xbb, [el(0xb3, num(ms)), el(0xb7, [el(0xf7, num(1)), el(0xf1, num(at))])]));
    }
    const rel = ms - t0;
    list.push(el(0xa3, [Uint8Array.of(0x81, rel >> 8, rel & 255, f.key ? 0x80 : 0), f.data]));
  }
  close();
  return [head, el(0x18538067, [info, tracks, ...clusters, ...(cues.length ? [el(0x1c53bb6b, cues)] : [])])].flat(Infinity);
}
