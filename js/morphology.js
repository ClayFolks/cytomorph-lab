// Made by Farbod Yekta.
/*
 * CytoMorph Lab morphometry engine.
 * Client-side segmentation and quantitative nuclear morphometry on RGBA image data.
 * Pure ES module (no DOM), shared by the web PWA, the REST API, the React Native companion, and tests.
 *
 * For Research & Educational Use Only — Not for Clinical Diagnosis.
 */

/* ---------------- utilities ---------------- */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Optical density "hematoxylin" channel: nuclei (blue/purple) absorb strongly. */
export function hematoxylinOD(r, g, b) {
  // Hematoxylin absorbs mostly red and green; normalize by blue to reduce illumination effects.
  const rr = (r + 1) / 256, gg = (g + 1) / 256, bb = (b + 1) / 256;
  const odR = -Math.log(rr), odG = -Math.log(gg);
  return 0.65 * odR + 0.7 * odG - 0.2 * -Math.log(bb);
}

export function luminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Otsu threshold on a histogram of values scaled to 0..255. */
export function otsu(values) {
  const hist = new Float64Array(256);
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < values.length; i++) { const v = values[i]; if (v < min) min = v; if (v > max) max = v; }
  const span = max - min || 1;
  for (let i = 0; i < values.length; i++) hist[Math.min(255, Math.floor(((values[i] - min) / span) * 255))]++;
  const total = values.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, bestVar = -1;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > bestVar) { bestVar = between; best = t; }
  }
  return min + ((best + 0.5) / 255) * span;
}

/* ---------------- segmentation ---------------- */

/**
 * Segment nuclei.
 * image: { width, height, data: Uint8ClampedArray RGBA }
 * options: { thresholdBias (-0.5..0.5, shifts threshold), minArea, separateTouching }
 * Returns { labels: Int32Array (0 = background, k = nucleus k), nuclei: [...], threshold, tissueMask }
 */
export function segmentNuclei(image, options = {}) {
  const { width: w, height: h, data } = image;
  const n = w * h;
  const od = new Float32Array(n);
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    od[i] = hematoxylinOD(r, g, b);
    lum[i] = luminance(r, g, b);
  }
  // smooth OD with 3x3 box to reduce pixel noise
  const sod = boxBlur(od, w, h, 1);

  // tissue vs background: background is bright
  // Background = the slide's bright empty area (high luminance percentile). Tissue, including pale
  // eosin cytoplasm, is anything appreciably darker or more saturated than that background.
  const sortedLum = Float32Array.from(lum).sort();
  const bgLum = sortedLum[Math.floor(n * 0.9)];
  const tissue = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    tissue[i] = lum[i] < bgLum - 14 || (lum[i] < bgLum - 6 && sat > 60) ? 1 : 0;
  }

  const base = otsu(sod);
  const bias = clamp(Number(options.thresholdBias) || 0, -0.5, 0.5);
  let odMin = Infinity, odMax = -Infinity;
  for (let i = 0; i < n; i++) { if (sod[i] < odMin) odMin = sod[i]; if (sod[i] > odMax) odMax = sod[i]; }
  const threshold = base + bias * (odMax - odMin);

  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = sod[i] > threshold && tissue[i] ? 1 : 0;

  // morphological opening (erode then dilate) removes specks; closing fills small holes
  let m = dilate(erode(mask, w, h), w, h);
  m = erode(dilate(m, w, h), w, h);

  let labels, count;
  if (options.separateTouching !== false) {
    ({ labels, count } = watershedSplit(m, sod, w, h));
  } else {
    ({ labels, count } = connectedComponents(m, w, h));
  }

  const minArea = options.minArea || 40;
  const nuclei = [];
  const remap = new Int32Array(count + 1);
  const stats = Array.from({ length: count + 1 }, () => ({ area: 0, sx: 0, sy: 0, minX: w, minY: h, maxX: 0, maxY: 0 }));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = labels[y * w + x];
      if (!l) continue;
      const s = stats[l];
      s.area++; s.sx += x; s.sy += y;
      if (x < s.minX) s.minX = x; if (x > s.maxX) s.maxX = x;
      if (y < s.minY) s.minY = y; if (y > s.maxY) s.maxY = y;
    }
  }
  let next = 0;
  for (let l = 1; l <= count; l++) {
    const s = stats[l];
    const touchesBorder = s.minX === 0 || s.minY === 0 || s.maxX === w - 1 || s.maxY === h - 1;
    if (s.area < minArea || s.area > n * 0.05 || touchesBorder) { remap[l] = 0; continue; }
    next++;
    remap[l] = next;
    nuclei.push({ id: next, area: s.area, cx: s.sx / s.area, cy: s.sy / s.area, bbox: { x: s.minX, y: s.minY, w: s.maxX - s.minX + 1, h: s.maxY - s.minY + 1 } });
  }
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) out[i] = labels[i] ? remap[labels[i]] : 0;
  // recompute bbox after filtering not needed
  return { labels: out, nuclei, threshold, tissueMask: tissue, od: sod };
}

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += src[y * w + xx]; c++; } }
    tmp[y * w + x] = s / c;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; c++; } }
    out[y * w + x] = s / c;
  }
  return out;
}

function erode(m, w, h) {
  const o = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!m[i]) continue;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) { o[i] = 0; continue; }
    o[i] = m[i - 1] && m[i + 1] && m[i - w] && m[i + w] ? 1 : 0;
  }
  return o;
}
function dilate(m, w, h) {
  const o = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (m[i]) { o[i] = 1; continue; }
    if ((x > 0 && m[i - 1]) || (x < w - 1 && m[i + 1]) || (y > 0 && m[i - w]) || (y < h - 1 && m[i + w])) o[i] = 1;
  }
  return o;
}

export function connectedComponents(mask, w, h) {
  const labels = new Int32Array(w * h);
  let count = 0;
  const stack = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || labels[i]) continue;
    count++;
    labels[i] = count;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop();
      const x = p % w, y = (p / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (mask[q] && !labels[q]) { labels[q] = count; stack.push(q); }
      }
    }
  }
  return { labels, count };
}

/** Euclidean distance transform (Felzenszwalb & Huttenlocher, squared distances). */
export function distanceTransform(mask, w, h) {
  const INF = 1e20;
  const f = new Float64Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = mask[i] ? INF : 0;
  const d = new Float64Array(Math.max(w, h));
  const v = new Int32Array(Math.max(w, h));
  const z = new Float64Array(Math.max(w, h) + 1);
  const dt1 = (src, len, stride, offset, dst) => {
    for (let q = 0; q < len; q++) f_line[q] = src[offset + q * stride];
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s;
      while (true) {
        s = ((f_line[q] + q * q) - (f_line[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        if (s <= z[k]) k--; else break;
      }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f_line[v[k]];
    }
    for (let q = 0; q < len; q++) dst[offset + q * stride] = d[q];
  };
  const f_line = new Float64Array(Math.max(w, h));
  const tmp = new Float64Array(w * h);
  for (let y = 0; y < h; y++) dt1(f, w, 1, y * w, tmp);
  for (let x = 0; x < w; x++) dt1(tmp, h, w, x, f);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(f[i]);
  return out;
}

/**
 * Marker-controlled watershed to split touching nuclei.
 * Seeds = regional maxima of the distance transform (merged when very close).
 */
const H_FRAC = 0.15, H_MIN = 1.5;
function watershedSplit(mask, od, w, h) {
  const dist = distanceTransform(mask, w, h);
  const n = w * h;
  // candidate peaks
  const peaks = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!mask[i] || dist[i] < 2.5) continue;
    let isMax = true;
    for (let dy = -1; dy <= 1 && isMax; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (dist[(y + dy) * w + x + dx] > dist[i]) { isMax = false; break; }
    }
    if (isMax) peaks.push(i);
  }
  peaks.sort((a, b) => dist[b] - dist[a]);
  // Persistence (topological) filtering of distance-map maxima.
  // Sweep mask pixels from the deepest distance downward, growing a basin from every peak.
  // When a lower peak's basin meets a basin that comes from a deeper peak, the meeting level is
  // its saddle; if the drop from the peak to that saddle is shallow, the peak is just a lobe or
  // bump of the deeper nucleus and is discarded as a seed.
  const peakIndex = new Map();
  peaks.forEach((p, i) => peakIndex.set(p, i));
  const P = peaks.length;
  const parent = new Int32Array(P);
  for (let i = 0; i < P; i++) parent[i] = i;
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const saddle = new Float32Array(P).fill(-1);
  const basin = new Int32Array(n).fill(-1);
  const order = [];
  for (let i = 0; i < n; i++) if (mask[i]) order.push(i);
  order.sort((a, b) => dist[b] - dist[a] || a - b);
  for (const p of order) {
    const x = p % w, y = (p / w) | 0;
    let best = -1;
    const touching = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const b = basin[yy * w + xx];
      if (b < 0) continue;
      const rb = find(b);
      if (!touching.includes(rb)) touching.push(rb);
    }
    if (peakIndex.has(p)) {
      const id = peakIndex.get(p);
      basin[p] = id;
      if (touching.length) {
        // peak on a plateau connected to an earlier basin: same depth, merge without a saddle drop
        touching.sort((a, b) => dist[peaks[b]] - dist[peaks[a]]);
        best = touching[0];
        if (dist[peaks[best]] > dist[p] + 1e-6) saddle[id] = dist[p];
        else saddle[id] = dist[p];
        parent[id] = best;
        for (const t of touching) if (find(t) !== best) parent[find(t)] = best;
        basin[p] = best;
      }
      continue;
    }
    if (!touching.length) continue;
    touching.sort((a, b) => dist[peaks[b]] - dist[peaks[a]]);
    best = touching[0];
    basin[p] = best;
    for (const t of touching) {
      const rt = find(t);
      if (rt === best) continue;
      if (saddle[rt] < 0) saddle[rt] = dist[p];
      parent[rt] = best;
    }
  }
  const seeds = [];
  for (let i = 0; i < P; i++) {
    if (parent[i] !== i && saddle[i] >= 0) {
      const depth = dist[peaks[i]] - saddle[i];
      if (depth < Math.max(H_MIN, H_FRAC * dist[peaks[i]])) continue;
    } else if (parent[i] !== i) {
      continue;
    }
    seeds.push(peaks[i]);
  }
  if (!seeds.length) seeds.push(...peaks);
  const labels = new Int32Array(n);
  // priority flood from seeds, highest distance first
  const heap = new BinaryHeap();
  seeds.forEach((p, idx) => { labels[p] = idx + 1; heap.push(p, dist[p]); });
  while (heap.size) {
    const p = heap.pop();
    const x = p % w, y = (p / w) | 0;
    const lab = labels[p];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const q = yy * w + xx;
      if (mask[q] && !labels[q]) { labels[q] = lab; heap.push(q, dist[q]); }
    }
  }
  return { labels, count: seeds.length };
}

class BinaryHeap {
  constructor() { this.v = []; this.p = []; }
  get size() { return this.v.length; }
  push(val, pri) {
    this.v.push(val); this.p.push(pri);
    let i = this.v.length - 1;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (this.p[par] >= this.p[i]) break;
      this.swap(i, par); i = par;
    }
  }
  pop() {
    const top = this.v[0];
    const lv = this.v.pop(), lp = this.p.pop();
    if (this.v.length) {
      this.v[0] = lv; this.p[0] = lp;
      let i = 0;
      while (true) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < this.v.length && this.p[l] > this.p[m]) m = l;
        if (r < this.v.length && this.p[r] > this.p[m]) m = r;
        if (m === i) break;
        this.swap(i, m); i = m;
      }
    }
    return top;
  }
  swap(a, b) { [this.v[a], this.v[b]] = [this.v[b], this.v[a]]; [this.p[a], this.p[b]] = [this.p[b], this.p[a]]; }
}

/* ---------------- contours & shape ---------------- */

/** Trace the outer boundary of one labeled nucleus (Moore neighborhood tracing). */
export function traceContour(labels, w, h, id, bbox) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : labels[y * w + x]);
  let sx = -1, sy = -1;
  outer: for (let y = bbox.y; y < bbox.y + bbox.h; y++) for (let x = bbox.x; x < bbox.x + bbox.w; x++) {
    if (at(x, y) === id) { sx = x; sy = y; break outer; }
  }
  if (sx < 0) return [];
  const contour = [[sx, sy]];
  const nb = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  let cx = sx, cy = sy, dir = 6; // came from above
  let guard = 0;
  do {
    let found = false;
    for (let k = 0; k < 8; k++) {
      const d = (dir + 6 + k) % 8; // start from the direction left of the entry direction
      const nx = cx + nb[d][0], ny = cy + nb[d][1];
      if (at(nx, ny) === id) { cx = nx; cy = ny; dir = d; found = true; break; }
    }
    if (!found) break;
    contour.push([cx, cy]);
    guard++;
  } while ((cx !== sx || cy !== sy) && guard < 20000);
  if (contour.length > 1) contour.pop();
  return contour;
}

export function polygonPerimeter(pts) {
  let p = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    p += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return p;
}

export function convexHull(points) {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

function resample(pts, step) {
  const out = [];
  let carry = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let t = carry;
    while (t < seg) { const f = t / seg; out.push([lerp(a[0], b[0], f), lerp(a[1], b[1], f)]); t += step; }
    carry = t - seg;
  }
  return out;
}

/**
 * Fractal-like boundary roughness via the divider (compass) method:
 * compare perimeter measured with a fine step vs a coarse step. Smooth shapes change little.
 */
export function boundaryRoughness(contour) {
  if (contour.length < 8) return 0;
  const fine = resample(contour, 1);
  const coarse = resample(contour, 5);
  const pf = polygonPerimeter(fine), pc = polygonPerimeter(coarse);
  if (!pc) return 0;
  const ratio = pf / pc; // ~1 for smooth, larger for rough
  // normalize: a digitized circle is around 1.0–1.06
  return clamp((ratio - 1.0) / 0.25, 0, 1);
}

/* ---------------- per-nucleus features ---------------- */

function entropy(values, bins = 16) {
  if (!values.length) return 0;
  let min = Infinity, max = -Infinity;
  for (const v of values) { if (v < min) min = v; if (v > max) max = v; }
  const span = max - min || 1;
  const hist = new Float64Array(bins);
  for (const v of values) hist[Math.min(bins - 1, Math.floor(((v - min) / span) * bins))]++;
  let e = 0;
  for (const c of hist) { if (!c) continue; const p = c / values.length; e -= p * Math.log2(p); }
  return e / Math.log2(bins);
}

/**
 * Compute morphometric features for every segmented nucleus, cytoplasm territories (nearest-nucleus
 * assignment within tissue), and explainable atypia scores.
 */
export function analyzeImage(image, options = {}, reference = null) {
  const seg = segmentNuclei(image, options);
  const { width: w, height: h, data } = image;
  const { labels, nuclei } = seg;
  const n = w * h;

  // cytoplasm territories: each tissue pixel not in a nucleus is assigned to nearest nucleus (multi-source BFS)
  const owner = new Int32Array(n);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  for (let i = 0; i < n; i++) if (labels[i]) { owner[i] = labels[i]; queue[qt++] = i; }
  const maxReach = options.maxCytoplasmReach || 60;
  const depth = new Int16Array(n);
  while (qh < qt) {
    const p = queue[qh++];
    const x = p % w, y = (p / w) | 0;
    if (depth[p] >= maxReach) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const q = yy * w + xx;
      if (owner[q] || !seg.tissueMask[q]) continue;
      owner[q] = owner[p];
      depth[q] = depth[p] + 1;
      queue[qt++] = q;
    }
  }
  const cytoArea = new Float64Array(nuclei.length + 1);
  for (let i = 0; i < n; i++) if (owner[i] && !labels[i]) cytoArea[owner[i]]++;

  const cells = nuclei.map((nu) => {
    const contour = traceContour(labels, w, h, nu.id, nu.bbox);
    const perimRaw = polygonPerimeter(contour);
    const perimeter = Math.max(perimRaw * 0.95, 1); // chain-code perimeter slightly overestimates
    const circularity = clamp((4 * Math.PI * nu.area) / (perimeter * perimeter), 0, 1);
    const hull = convexHull(contour);
    const hullPerim = polygonPerimeter(hull) || perimeter;
    const convexity = clamp(hullPerim / perimeter, 0, 1);
    const rough = boundaryRoughness(contour);
    const boundaryIrregularity = clamp(0.6 * rough + 0.4 * (1 - convexity) * 3, 0, 1);

    // chromatin texture
    const vals = [];
    const { x: bx, y: by, w: bw, h: bh } = nu.bbox;
    for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) {
      const i = y * w + x;
      if (labels[i] === nu.id) vals.push(seg.od[i]);
    }
    const mean = vals.reduce((s, v) => s + v, 0) / (vals.length || 1);
    const variance = vals.reduce((s, v) => s + (v - mean) * (v - mean), 0) / (vals.length || 1);
    const sd = Math.sqrt(variance);
    const ent = entropy(vals);
    // local texture: mean absolute difference to right/down neighbor inside nucleus
    let lad = 0, lc = 0;
    for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) {
      const i = y * w + x;
      if (labels[i] !== nu.id) continue;
      if (x + 1 < w && labels[i + 1] === nu.id) { lad += Math.abs(seg.od[i + 1] - seg.od[i]); lc++; }
      if (y + 1 < h && labels[i + w] === nu.id) { lad += Math.abs(seg.od[i + w] - seg.od[i]); lc++; }
    }
    const localTexture = lc ? lad / lc : 0;
    const cv = mean > 0 ? sd / mean : 0;
    const chromatin = clamp(0.45 * ent + 0.35 * clamp(cv / 0.35, 0, 1) + 0.2 * clamp(localTexture / 0.12, 0, 1), 0, 1);
    // mitotic figure: very dark, compact chromatin mass
    const mitotic = false; // decided below relative to the slide's median staining

    const cyto = cytoArea[nu.id];
    const ncRatio = nu.area / Math.max(cyto, nu.area * 0.15);

    return {
      id: nu.id,
      cx: round(nu.cx, 1), cy: round(nu.cy, 1),
      bbox: nu.bbox,
      area: nu.area,
      cytoplasmArea: cyto,
      perimeter: round(perimeter, 1),
      ncRatio: round(ncRatio, 3),
      circularity: round(circularity, 3),
      convexity: round(convexity, 3),
      boundaryIrregularity: round(boundaryIrregularity, 3),
      chromatinHeterogeneity: round(chromatin, 3),
      chromatinEntropy: round(ent, 3),
      stainingMean: round(mean, 3),
      mitotic,
      contour: contour.filter((_, i) => i % 2 === 0),
    };
  });

  const areas = cells.map((c) => c.area).sort((a, b) => a - b);
  const medianArea = areas.length ? areas[Math.floor(areas.length / 2)] : 0;
  const meanArea = areas.length ? areas.reduce((s, v) => s + v, 0) / areas.length : 0;
  const sdArea = areas.length ? Math.sqrt(areas.reduce((s, v) => s + (v - meanArea) * (v - meanArea), 0) / areas.length) : 0;
  const pleomorphism = meanArea ? sdArea / meanArea : 0;

  const stainVals = cells.map((c) => c.stainingMean).sort((a, b) => a - b);
  const medianStain = stainVals.length ? stainVals[Math.floor(stainVals.length / 2)] : 0;
  for (const c of cells) {
    // mitotic figures: markedly darker than the slide's typical nucleus, compact, and not round
    c.mitotic = medianStain > 0 && c.stainingMean > medianStain * 1.06 && c.chromatinHeterogeneity > 0.8 && c.area < medianArea * 1.3;
  }

  const scoring = (reference && reference.scoring) || DEFAULT_SCORING;
  for (const c of cells) {
    c.enlargement = round(medianArea ? c.area / medianArea : 1, 3);
    c.sizeDeviation = round(medianArea ? Math.abs(c.area - medianArea) / medianArea : 0, 3);
    Object.assign(c, scoreCell(c, scoring));
  }

  const summary = summarize(cells, pleomorphism, scoring);
  return { width: w, height: h, labels, cells, summary, threshold: seg.threshold, owner };
}

export const DEFAULT_SCORING = {
  weights: { ncRatio: 0.28, chromatin: 0.22, enlargement: 0.18, irregularity: 0.17, sizeDeviation: 0.10, mitosis: 0.05 },
  classes: [
    { id: "benign", label: "Benign-appearing", max: 35 },
    { id: "atypical", label: "Atypical", max: 62 },
    { id: "suspicious", label: "Suspicious", max: 100 },
  ],
  slideClasses: [
    { id: "low", label: "Low atypia", max: 35 },
    { id: "moderate", label: "Moderate atypia", max: 60 },
    { id: "high", label: "High atypia", max: 100 },
  ],
};

const ramp = (v, lo, hi) => clamp((v - lo) / (hi - lo), 0, 1);

export function scoreCell(c, scoring = DEFAULT_SCORING) {
  const comp = {
    ncRatio: ramp(c.ncRatio, 0.25, 0.85),
    chromatin: ramp(c.chromatinHeterogeneity, 0.35, 0.8),
    enlargement: ramp(c.enlargement, 1.1, 2.2),
    irregularity: 0.5 * ramp(1 - c.circularity, 0.12, 0.45) + 0.5 * ramp(c.boundaryIrregularity, 0.08, 0.4),
    sizeDeviation: ramp(c.sizeDeviation, 0.25, 1.0),
    mitosis: c.mitotic ? 1 : 0,
  };
  let s = 0;
  for (const k of Object.keys(scoring.weights)) s += scoring.weights[k] * comp[k];
  const score = Math.round(clamp(s, 0, 1) * 100);
  const cls = scoring.classes.find((k) => score <= k.max) || scoring.classes[scoring.classes.length - 1];
  const contributions = Object.keys(scoring.weights).map((k) => ({ feature: k, value: round(comp[k], 3), contribution: round(scoring.weights[k] * comp[k] * 100, 1) })).sort((a, b) => b.contribution - a.contribution);
  return { atypiaScore: score, classification: cls.id, classificationLabel: cls.label, components: Object.fromEntries(Object.entries(comp).map(([k, v]) => [k, round(v, 3)])), contributions, explanation: explain(c, comp, cls) };
}

const FEATURE_TEXT = {
  ncRatio: ["a high nuclear-to-cytoplasmic ratio (little cytoplasm around the nucleus)", "a low nuclear-to-cytoplasmic ratio (plenty of cytoplasm)"],
  chromatin: ["coarse, uneven chromatin", "fine, even chromatin"],
  enlargement: ["nuclear enlargement compared with the slide median", "a nucleus close to the typical size on this slide"],
  irregularity: ["an irregular or rough nuclear outline", "a smooth, round outline"],
  sizeDeviation: ["a size that differs strongly from its neighbors", "a size similar to its neighbors"],
  mitosis: ["a very dark, compact chromatin pattern suggestive of a mitotic figure", ""],
};

function explain(c, comp, cls) {
  const raising = Object.keys(comp).filter((k) => comp[k] >= 0.45).sort((a, b) => comp[b] - comp[a]);
  const lowering = Object.keys(comp).filter((k) => comp[k] < 0.2 && k !== "mitosis");
  const parts = [];
  if (cls.id === "benign") {
    parts.push("This nucleus scored " + cls.label.toLowerCase() + " because " + (lowering.length ? lowering.slice(0, 3).map((k) => "it has " + FEATURE_TEXT[k][1]).join(", ") : "no single feature stood out") + ".");
    if (raising.length) parts.push("It does show " + raising.map((k) => FEATURE_TEXT[k][0]).join(" and ") + ", but not enough to raise the score.");
  } else {
    parts.push("This nucleus scored " + cls.label.toLowerCase() + " mainly because of " + (raising.length ? raising.slice(0, 3).map((k) => FEATURE_TEXT[k][0]).join(", ") : "a combination of moderate feature values") + ".");
    if (lowering.length) parts.push("On the other hand, it has " + lowering.slice(0, 2).map((k) => FEATURE_TEXT[k][1]).join(" and ") + ".");
  }
  parts.push("Measured N:C ratio " + c.ncRatio.toFixed(2) + ", circularity " + c.circularity.toFixed(2) + ", chromatin index " + c.chromatinHeterogeneity.toFixed(2) + ".");
  return parts.join(" ");
}

function summarize(cells, pleomorphism, scoring) {
  const count = cells.length;
  const avg = (k) => (count ? cells.reduce((s, c) => s + c[k], 0) / count : 0);
  const scores = cells.map((c) => c.atypiaScore).sort((a, b) => a - b);
  const meanScore = count ? scores.reduce((s, v) => s + v, 0) / count : 0;
  const topQuartile = count ? scores.slice(Math.floor(count * 0.75)) : [];
  const topMean = topQuartile.length ? topQuartile.reduce((s, v) => s + v, 0) / topQuartile.length : 0;
  const suspiciousFrac = count ? cells.filter((c) => c.classification === "suspicious").length / count : 0;
  const mitoticCount = cells.filter((c) => c.mitotic).length;
  const index = Math.round(clamp(0.45 * meanScore + 0.3 * topMean + 20 * suspiciousFrac + 15 * ramp(pleomorphism, 0.15, 0.45) + Math.min(8, mitoticCount * 2), 0, 100));
  const cls = scoring.slideClasses.find((k) => index <= k.max) || scoring.slideClasses[scoring.slideClasses.length - 1];
  return {
    cellCount: count,
    meanNcRatio: round(avg("ncRatio"), 3),
    meanCircularity: round(avg("circularity"), 3),
    meanChromatin: round(avg("chromatinHeterogeneity"), 3),
    meanBoundaryIrregularity: round(avg("boundaryIrregularity"), 3),
    meanArea: round(avg("area"), 1),
    pleomorphismIndex: round(pleomorphism, 3),
    mitoticCount,
    benignCount: cells.filter((c) => c.classification === "benign").length,
    atypicalCount: cells.filter((c) => c.classification === "atypical").length,
    suspiciousCount: cells.filter((c) => c.classification === "suspicious").length,
    atypiaRiskIndex: index,
    slideClass: cls.id,
    slideClassLabel: cls.label,
  };
}

export function round(v, d = 2) { const k = 10 ** d; return Math.round(v * k) / k; }

/* ---------------- synthetic slides ---------------- */

/**
 * Generate a synthetic H&E-like cytology/histopathology slide as RGBA pixels.
 * preset: entry from data/slides.json
 */
export function generateSlide(preset, width = 720, height = 540) {
  const rnd = mulberry32(preset.seed || 1);
  const p = preset.params;
  const data = new Uint8ClampedArray(width * height * 4);
  // background: pale eosin pink with gentle illumination gradient and texture
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    const grad = 6 * Math.sin(x / 140) + 5 * Math.cos(y / 110);
    const noise = (rnd() - 0.5) * 8;
    data[i] = clamp(244 + grad + noise, 0, 255);
    data[i + 1] = clamp(214 + grad * 0.8 + noise, 0, 255);
    data[i + 2] = clamp(226 + grad * 0.6 + noise, 0, 255);
    data[i + 3] = 255;
  }

  // place cells
  const cells = [];
  const margin = 40;
  const clusterCx = width * (0.35 + rnd() * 0.3), clusterCy = height * (0.35 + rnd() * 0.3);
  let tries = 0;
  while (cells.length < p.count && tries < p.count * 60) {
    tries++;
    let x, y;
    if (rnd() < p.cluster) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * Math.min(width, height) * 0.28;
      x = clusterCx + Math.cos(a) * r; y = clusterCy + Math.sin(a) * r;
    } else { x = margin + rnd() * (width - 2 * margin); y = margin + rnd() * (height - 2 * margin); }
    if (x < margin || y < margin || x > width - margin || y > height - margin) continue;
    const nucR = lerp(p.nucRadius[0], p.nucRadius[1], rnd()) * (1 + (rnd() - 0.5) * 2 * p.sizeJitter);
    const cellR = nucR / Math.sqrt(clamp(p.ncTarget * (1 + (rnd() - 0.5) * 0.3), 0.05, 0.9));
    const minGap = p.overlap > rnd() ? nucR * 2.1 : cellR * 1.25;
    let ok = true;
    for (const c of cells) {
      const d = Math.hypot(c.x - x, c.y - y);
      const need = p.overlap > 0.3 ? Math.max(c.nucR + nucR + 1, Math.min(minGap, c.cellR * 0.9)) : Math.max(minGap, (c.cellR + cellR) * 0.62);
      if (d < need) { ok = false; break; }
    }
    if (!ok) continue;
    const mitosis = cells.filter((c) => c.mitosis).length < p.mitoses && rnd() < 0.25;
    cells.push({ x, y, nucR, cellR, mitosis, rot: rnd() * Math.PI, phase: [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28], ecc: 0.75 + rnd() * 0.25, texSeed: rnd() * 100 });
  }

  const blend = (i, r, g, b, a) => {
    data[i] = data[i] * (1 - a) + r * a;
    data[i + 1] = data[i + 1] * (1 - a) + g * a;
    data[i + 2] = data[i + 2] * (1 - a) + b * a;
  };

  // cytoplasm first
  for (const c of cells) {
    const R = Math.ceil(c.cellR * 1.15);
    for (let y = Math.max(0, Math.floor(c.y - R)); y < Math.min(height, c.y + R); y++) for (let x = Math.max(0, Math.floor(c.x - R)); x < Math.min(width, c.x + R); x++) {
      const dx = x - c.x, dy = y - c.y;
      const ang = Math.atan2(dy, dx);
      const rr = c.cellR * (1 + 0.08 * Math.sin(3 * ang + c.phase[0]) + 0.05 * Math.sin(5 * ang + c.phase[1]));
      const d = Math.hypot(dx, dy / c.ecc);
      if (d < rr) {
        const edge = clamp((rr - d) / 3, 0, 1);
        const tex = 0.9 + 0.1 * Math.sin(x * 0.7 + c.texSeed) * Math.cos(y * 0.6);
        blend((y * width + x) * 4, 226 * tex, 150 * tex, 184 * tex, 0.55 * edge);
      }
    }
  }
  // nuclei
  for (const c of cells) {
    const R = Math.ceil(c.nucR * 1.5);
    for (let y = Math.max(0, Math.floor(c.y - R)); y < Math.min(height, c.y + R); y++) for (let x = Math.max(0, Math.floor(c.x - R)); x < Math.min(width, c.x + R); x++) {
      const dx = x - c.x, dy = y - c.y;
      const ang = Math.atan2(dy, dx) - c.rot;
      let rr = c.nucR * (1 + p.irregularity * Math.sin(3 * ang + c.phase[0]) + p.irregularity * 0.7 * Math.sin(7 * ang + c.phase[1]) + (p.lobes ? 0.06 * p.lobes * Math.sin(2 * ang + c.phase[2]) : 0));
      const d = Math.hypot(dx, dy / (c.ecc * 0.9 + 0.1));
      if (c.mitosis) {
        // mitotic figure: irregular dark clumped chromosomes
        const clumps = Math.sin(dx * 0.9 + c.texSeed) * Math.cos(dy * 0.8 - c.texSeed);
        if (d < c.nucR * 0.95 && (clumps > -0.2 || d < c.nucR * 0.35)) blend((y * width + x) * 4, 48, 22, 82, 0.95);
        continue;
      }
      if (d < rr) {
        const edge = clamp((rr - d) / 1.5, 0, 1);
        const n1 = Math.sin((x + c.texSeed * 7) * 0.55) * Math.cos((y - c.texSeed * 3) * 0.5);
        const n2 = Math.sin((x * 1.3 - y * 0.9) * 0.9 + c.texSeed);
        const texture = p.chromatinNoise * (n1 * 0.6 + n2 * 0.4);
        const dark = clamp(0.45 + p.hyperchromasia * 0.4 + texture + (d > rr * 0.8 ? 0.12 : 0), 0.1, 1);
        const r0 = lerp(150, 52, dark), g0 = lerp(100, 24, dark), b0 = lerp(190, 120, dark);
        blend((y * width + x) * 4, r0, g0, b0, 0.92 * edge);
        // nucleolus
        if (p.hyperchromasia < 0.3 && Math.hypot(dx - c.nucR * 0.2, dy) < c.nucR * 0.18) blend((y * width + x) * 4, 90, 40, 120, 0.6);
      }
    }
  }
  return { width, height, data, groundTruthCells: cells.length };
}

/* ---------------- reports ---------------- */

const CSV_FIELDS = ["id", "cx", "cy", "area", "cytoplasmArea", "ncRatio", "chromatinHeterogeneity", "circularity", "boundaryIrregularity", "enlargement", "mitotic", "atypiaScore", "classification"];

export function toCSV(result, meta = {}) {
  const lines = [];
  lines.push("# CytoMorph Lab report. For Research & Educational Use Only — Not for Clinical Diagnosis.");
  if (meta.slide) lines.push("# Slide: " + meta.slide);
  lines.push("# Atypia Risk Index: " + result.summary.atypiaRiskIndex + " (" + result.summary.slideClassLabel + "), cells: " + result.summary.cellCount);
  lines.push(CSV_FIELDS.join(","));
  for (const c of result.cells) lines.push(CSV_FIELDS.map((k) => (typeof c[k] === "string" ? '"' + c[k] + '"' : c[k])).join(","));
  return lines.join("\n") + "\n";
}

export function toJSONReport(result, meta = {}) {
  return {
    tool: "CytoMorph Lab",
    disclaimer: "For Research & Educational Use Only — Not for Clinical Diagnosis.",
    generatedAt: meta.generatedAt || new Date().toISOString(),
    slide: meta.slide || null,
    summary: result.summary,
    cells: result.cells.map((c) => Object.fromEntries(CSV_FIELDS.map((k) => [k, c[k]]))),
  };
}
