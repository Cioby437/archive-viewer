/* The same two steps as the Python app, without a server:
   1. find a face with OpenCV's frontal face cascade
   2. read its emotion with the trained network (48×48 grey picture in, 7 scores out) */
"use strict";
const EMOTIONS = ["Angry", "Disgusted", "Fearful", "Happy", "Neutral", "Sad", "Surprised"];
let faces, net;

const ready = Promise.all([
  fetch("faces.json").then(r => { if (!r.ok) throw Error(); return r.json(); }),
  fetch("model.bin").then(r => { if (!r.ok) throw Error(); return r.arrayBuffer(); }),
]).then(([cascade, weights]) => {
  faces = cascade;
  let at = 0;
  const take = n => { const part = new Float32Array(weights, at, n); at += n * 4; return part; };
  const conv = (inputs, filters) => ({ inputs, filters, kernel: take(9 * inputs * filters), bias: take(filters) });
  net = { c1: conv(1, 32), c2: conv(32, 64), c3: conv(64, 128), c4: conv(128, 128),
    d1: { kernel: take(2048 * 1024), bias: take(1024) }, d2: { kernel: take(1024 * 7), bias: take(7) } };
});

/* ---------- network ---------- */
function convolve(x, size, { inputs, filters, kernel, bias }) {
  const n = size - 2, out = new Float32Array(n * n * filters), sum = new Float32Array(filters);
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
    sum.set(bias);
    for (let kr = 0; kr < 3; kr++) for (let kc = 0; kc < 3; kc++) {
      const from = ((row + kr) * size + col + kc) * inputs, k0 = (kr * 3 + kc) * inputs * filters;
      for (let i = 0; i < inputs; i++) {
        const v = x[from + i];
        if (v === 0) continue;
        for (let f = 0, k = k0 + i * filters; f < filters; f++) sum[f] += v * kernel[k + f];
      }
    }
    const to = (row * n + col) * filters;
    for (let f = 0; f < filters; f++) if (sum[f] > 0) out[to + f] = sum[f];
  }
  return out;
}
function pool(x, size, depth) {
  const n = size >> 1, out = new Float32Array(n * n * depth);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) for (let d = 0; d < depth; d++) {
    const a = (2 * r * size + 2 * c) * depth + d, b = a + size * depth;
    out[(r * n + c) * depth + d] = Math.max(x[a], x[a + depth], x[b], x[b + depth]);
  }
  return out;
}
function dense(x, { kernel, bias }, relu) {
  const n = bias.length, out = Float32Array.from(bias);
  for (let i = 0; i < x.length; i++) if (x[i] !== 0) for (let j = 0, k = i * n; j < n; j++) out[j] += x[i] * kernel[k + j];
  if (relu) for (let j = 0; j < n; j++) if (out[j] < 0) out[j] = 0;
  return out;
}
function readEmotion(grey48) {
  let x = convolve(grey48, 48, net.c1);
  x = pool(convolve(x, 46, net.c2), 44, 64);
  x = pool(convolve(x, 22, net.c3), 20, 128);
  x = pool(convolve(x, 10, net.c4), 8, 128);
  const scores = dense(dense(x, net.d1, true), net.d2, false);
  const top = Math.max(...scores), e = Array.from(scores, s => Math.exp(s - top)), all = e.reduce((a, b) => a + b);
  return e.map(v => v / all);
}

/* ---------- face finder ---------- */
function resize(src, w, h, sx, sy, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(Math.max((y + .5) * sh / dh - .5, 0), sh - 1), y0 = Math.floor(fy), y1 = Math.min(y0 + 1, sh - 1), ty = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(Math.max((x + .5) * sw / dw - .5, 0), sw - 1), x0 = Math.floor(fx), x1 = Math.min(x0 + 1, sw - 1), tx = fx - x0;
      const a = (sy + y0) * w + sx, b = (sy + y1) * w + sx;
      out[y * dw + x] = Math.round((src[a + x0] * (1 - tx) + src[a + x1] * tx) * (1 - ty) + (src[b + x0] * (1 - tx) + src[b + x1] * tx) * ty);
    }
  }
  return out;
}
function scan(grey, w, h) {
  const size = 24, W = w + 1, sum = new Float64Array(W * (h + 1)), sq = new Float64Array(W * (h + 1)), hits = [];
  for (let y = 0; y < h; y++) for (let x = 0, s = 0, q = 0; x < w; x++) {
    const v = grey[y * w + x]; s += v; q += v * v;
    sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + s;
    sq[(y + 1) * W + x + 1] = sq[y * W + x + 1] + q;
  }
  const box = (t, x, y, bw, bh) => t[y * W + x] - t[y * W + x + bw] - t[(y + bh) * W + x] + t[(y + bh) * W + x + bw];
  const inner = size - 2, area = inner * inner, step = w > 400 ? 2 : 1;
  for (let y = 0; y + size <= h; y += step) for (let x = 0; x + size <= w; x += step) {
    const mean = box(sum, x + 1, y + 1, inner, inner), spread = area * box(sq, x + 1, y + 1, inner, inner) - mean * mean;
    const norm = spread > 0 ? Math.sqrt(spread) : 1;
    let pass = true;
    for (const stage of faces.stages) {
      let total = 0;
      for (const [feature, limit, low, high] of stage.w) {
        let value = 0;
        for (const [rx, ry, rw, rh, weight] of faces.features[feature]) value += weight * box(sum, x + rx, y + ry, rw, rh);
        total += value < limit * norm ? low : high;
      }
      if (total < stage.t) { pass = false; break; }
    }
    if (pass) hits.push([x, y]);
  }
  return hits;
}
function findFaces(grey, w, h) {
  const found = [], smallest = Math.max(24, Math.round(Math.min(w, h) * .15));
  for (let scale = 1; 24 * scale <= Math.min(w, h); scale *= 1.2) {
    if (24 * scale < smallest) continue;
    const dw = Math.round(w / scale), dh = Math.round(h / scale);
    for (const [x, y] of scan(resize(grey, w, h, 0, 0, w, h, dw, dh), dw, dh)) found.push([x * scale, y * scale, 24 * scale]);
  }
  // Real faces are found several times at almost the same place: group them and drop loners.
  const groups = [];
  for (const [x, y, s] of found) {
    const g = groups.find(g => { const [gx, gy, gs] = g.sum.map(v => v / g.n), d = .2 * Math.min(s, gs); return Math.abs(gx - x) < d && Math.abs(gy - y) < d && Math.abs(gx + gs - x - s) < d * 1.5; });
    if (g) { g.sum[0] += x; g.sum[1] += y; g.sum[2] += s; g.n++; } else groups.push({ sum: [x, y, s], n: 1 });
  }
  return groups.filter(g => g.n >= 4).sort((a, b) => b.n - a.n).map(g => g.sum.map(v => Math.round(v / g.n)));
}

onmessage = async ({ data: { pixels, w, h, test } }) => {
  try {
    await ready;
    if (test) return postMessage({ scores: readEmotion(test) });
    const grey = new Float32Array(w * h);
    for (let i = 0; i < grey.length; i++) grey[i] = Math.round(.299 * pixels[4 * i] + .587 * pixels[4 * i + 1] + .114 * pixels[4 * i + 2]);
    const face = findFaces(grey, w, h)[0];
    if (!face) return postMessage({ face: null });
    let [x, y, s] = face;
    s = Math.min(s, w - x, h - y);
    // The network was trained on brightness from 0 to 1, not 0 to 255.
    const scores = readEmotion(resize(grey, w, h, x, y, s, s, 48, 48).map(v => v / 255));
    const best = scores.indexOf(Math.max(...scores));
    postMessage({ face: [x, y, s], scores, emotion: EMOTIONS[best] });
  } catch {
    postMessage({ failed: true });
  }
};
