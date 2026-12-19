// Made by Farbod Yekta.
/* CytoMorph Lab web app: slide selection, upload, real-time canvas segmentation overlays,
 * cell inspector with radar chart, comparison, tuning, and report export.
 * For Research & Educational Use Only — Not for Clinical Diagnosis. */
import { analyzeImage, generateSlide, toCSV, toJSONReport } from "./morphology.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

/* ---------- Free vs Pro ----------
 * Free (~25%): 2 built-in slides (Benign epithelial, Severe nuclear atypia), segmentation contours,
 *   cell IDs, basic N:C ratio readout, slide summary counts, cell inspector with plain measurements.
 * Pro (license key): custom microscopy upload, all 6 slides, chromatin / boundary radar chart,
 *   per-cell atypia heatmap, bounding boxes, cytoplasm territories, threshold tuning,
 *   benign-vs-atypical comparison, and CSV/JSON report export.
 */
const FREE_SLIDES = ["benign-epithelial", "severe-nuclear-atypia"];
const cfg = window.ClayFolksProConfig || {};
let pro = null;
try {
  if (window.ClayFolksPro) {
    pro = window.ClayFolksPro.init({
      app: cfg.slug || "cytomorph-lab",
      buyAppUrl: cfg.buyAppUrl,
      buyAllUrl: cfg.buyAllUrl,
      appLicenseListed: cfg.appLicenseListed,
      mount: "#pro-slot",
      freeLabel: "Free Tier · ~25% features",
      onChange: () => applyGating(),
    });
  }
} catch (e) { console.warn("Pro gate unavailable", e); }
const gate = window.ClayFolksGate;
const isPro = () => !!(pro && pro.isUnlocked());
const needPro = (f) => (pro ? pro.requirePro(f) : true);

let db = null;
const state = {
  slideId: "benign-epithelial",
  upload: null, // { name, imageData }
  image: null,
  result: null,
  selected: null,
  hover: null,
  overlays: { contours: true, heat: false, boxes: false, ids: true, cyto: false },
  tuning: { thresholdBias: 0, minArea: 40, separateTouching: true },
  thumbCache: {},
};

const canvas = $("#canvas");
const ctx = canvas.getContext("2d");

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
function fmt(v, d = 2) { return Number.isFinite(v) ? v.toFixed(d) : "–"; }
function toast(msg) {
  let t = $("#cml-toast");
  if (!t) { t = document.createElement("div"); t.id = "cml-toast"; t.setAttribute("role", "status"); document.body.appendChild(t); Object.assign(t.style, { position: "fixed", left: "50%", bottom: "20px", transform: "translateX(-50%)", background: "#e6f4f5", color: "#0a1418", padding: ".55em 1.1em", borderRadius: "999px", zIndex: 999, fontWeight: 600 }); }
  t.textContent = msg; t.style.opacity = "1"; clearTimeout(toast._t); toast._t = setTimeout(() => (t.style.opacity = "0"), 1800);
}

async function loadData() {
  for (const url of ["./data/slides.json", "/api/slides-data"]) {
    try { const r = await fetch(url, { cache: "no-cache" }); if (r.ok) return await r.json(); } catch {}
  }
  throw new Error("Could not load slide data");
}

/* ---------------- image sources ---------------- */

function slideImage(slide) {
  const img = generateSlide(slide, 720, 540);
  return { width: img.width, height: img.height, data: img.data };
}

function currentTitle() {
  if (state.upload) return "Upload: " + state.upload.name;
  const s = db.slides.find((x) => x.id === state.slideId);
  return s ? s.name : "";
}

function setSource() {
  if (state.upload) {
    state.image = state.upload.imageData;
    $("#slide-title").textContent = "Upload: " + state.upload.name;
    $("#slide-desc").textContent = state.image.width + " × " + state.image.height + " px · analyzed locally";
  } else {
    const s = db.slides.find((x) => x.id === state.slideId) || db.slides[0];
    state.image = slideImage(s);
    $("#slide-title").textContent = s.name;
    $("#slide-desc").textContent = s.description;
  }
  state.selected = null;
}

let analyzeTimer = null;
function analyze(delay = 0) {
  clearTimeout(analyzeTimer);
  $("#busy").hidden = false;
  analyzeTimer = setTimeout(() => {
    const t0 = performance.now();
    state.result = analyzeImage(state.image, { ...state.tuning, minArea: state.tuning.minArea }, db);
    state.result.ms = Math.round(performance.now() - t0);
    if (state.selected && !state.result.cells.some((c) => c.id === state.selected)) state.selected = null;
    $("#busy").hidden = true;
    draw();
    renderSummary();
    renderTable();
    renderInspector();
  }, delay);
}

/* ---------------- drawing ---------------- */

const CLASS_COLOR = { benign: [52, 211, 153], atypical: [245, 158, 11], suspicious: [244, 63, 94] };

function heatColor(score) {
  // green -> amber -> red
  const t = Math.max(0, Math.min(1, score / 100));
  if (t < 0.5) { const k = t / 0.5; return [Math.round(52 + (245 - 52) * k), Math.round(211 + (158 - 211) * k), Math.round(153 + (11 - 153) * k)]; }
  const k = (t - 0.5) / 0.5;
  return [Math.round(245 + (244 - 245) * k), Math.round(158 + (63 - 158) * k), Math.round(11 + (94 - 11) * k)];
}

function renderOverlay(target, image, result, overlays, selected, scale = 1) {
  const w = image.width, h = image.height;
  target.width = w; target.height = h;
  const c = target.getContext("2d");
  const base = new ImageData(new Uint8ClampedArray(image.data), w, h);
  c.putImageData(base, 0, 0);
  if (!result) return;
  const { labels, cells } = result;
  const byId = new Map(cells.map((x) => [x.id, x]));

  if (overlays.heat || overlays.cyto) {
    const img = c.getImageData(0, 0, w, h);
    const px = img.data;
    for (let i = 0; i < labels.length; i++) {
      const l = labels[i];
      if (overlays.heat && l && byId.has(l)) {
        const col = heatColor(byId.get(l).atypiaScore);
        for (let k = 0; k < 3; k++) px[i * 4 + k] = px[i * 4 + k] * 0.4 + col[k] * 0.6;
      } else if (overlays.cyto && !l && result.owner[i]) {
        const o = result.owner[i];
        const col = [(o * 97) % 200 + 30, (o * 57) % 200 + 30, (o * 137) % 200 + 30];
        for (let k = 0; k < 3; k++) px[i * 4 + k] = px[i * 4 + k] * 0.75 + col[k] * 0.25;
      }
    }
    c.putImageData(img, 0, 0);
  }

  if (overlays.contours) {
    const img = c.getImageData(0, 0, w, h);
    const px = img.data;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x, l = labels[i];
      if (!l || !byId.has(l)) continue;
      if (labels[i - 1] !== l || labels[i + 1] !== l || labels[i - w] !== l || labels[i + w] !== l) {
        const col = overlays.heat ? [255, 255, 255] : CLASS_COLOR[byId.get(l).classification];
        px[i * 4] = col[0]; px[i * 4 + 1] = col[1]; px[i * 4 + 2] = col[2];
      }
    }
    c.putImageData(img, 0, 0);
  }

  c.lineWidth = 1.5 / scale;
  for (const cell of cells) {
    if (overlays.boxes) {
      c.strokeStyle = "rgba(34,211,238,.9)";
      c.strokeRect(cell.bbox.x - 2, cell.bbox.y - 2, cell.bbox.w + 4, cell.bbox.h + 4);
    }
    if (overlays.ids && scale >= 0.75) {
      c.font = "600 10px system-ui, sans-serif";
      c.fillStyle = "rgba(255,255,255,.95)";
      c.strokeStyle = "rgba(0,0,0,.6)";
      c.lineWidth = 2.5;
      const tx = cell.bbox.x + cell.bbox.w + 2, ty = cell.bbox.y + 4;
      c.strokeText(String(cell.id), tx, ty);
      c.fillText(String(cell.id), tx, ty);
    }
    if (cell.mitotic && overlays.contours) {
      c.strokeStyle = "#a855f7"; c.lineWidth = 2;
      c.beginPath(); c.arc(cell.cx, cell.cy, Math.max(cell.bbox.w, cell.bbox.h) * 0.75, 0, Math.PI * 2); c.stroke();
    }
  }
  if (selected) {
    const cell = byId.get(selected);
    if (cell) {
      c.strokeStyle = "#22d3ee"; c.lineWidth = 2.5;
      c.setLineDash([5, 3]);
      c.strokeRect(cell.bbox.x - 5, cell.bbox.y - 5, cell.bbox.w + 10, cell.bbox.h + 10);
      c.setLineDash([]);
    }
  }
}

function draw() {
  renderOverlay(canvas, state.image, state.result, state.overlays, state.selected);
}

/* ---------------- panels ---------------- */

function renderSlides() {
  const box = $("#slides");
  box.innerHTML = db.slides.map((s) => {
    const locked = !isPro() && !FREE_SLIDES.includes(s.id);
    return '<button class="slide-btn' + (!state.upload && state.slideId === s.id ? " on" : "") + '" data-slide="' + s.id + '"><canvas width="64" height="48" data-thumb="' + s.id + '"></canvas><span><b>' + esc(s.name) + '</b><small>' + (FREE_SLIDES.includes(s.id) ? "Free slide" : "Pro slide") + "</small></span>" + (locked && gate ? gate.pill : "") + "</button>";
  }).join("");
  $$("[data-slide]", box).forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.slide;
    if (!isPro() && !FREE_SLIDES.includes(id)) { needPro(db.slides.find((s) => s.id === id).name + " slide"); return; }
    state.slideId = id; state.upload = null;
    setSource(); renderSlides(); analyze();
  }));
  $$("[data-thumb]", box).forEach((cv) => {
    const s = db.slides.find((x) => x.id === cv.dataset.thumb);
    if (!state.thumbCache[s.id]) {
      const im = generateSlide(s, 128, 96);
      state.thumbCache[s.id] = im;
    }
    const im = state.thumbCache[s.id];
    cv.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(im.data), im.width, im.height), 0, 0);
  });
}

function riskColor(v) { return v <= 35 ? "var(--ok)" : v <= 62 ? "var(--warn)" : "var(--bad)"; }

function renderSummary() {
  const s = state.result.summary;
  const pro = isPro();
  $("#summary").innerHTML =
    '<div class="metric risk"><div class="gauge" style="--p:' + s.atypiaRiskIndex + ";--c:" + riskColor(s.atypiaRiskIndex) + '"><span>' + s.atypiaRiskIndex + '</span></div><div><small>Atypia Risk Index (0–100)</small><b>' + esc(s.slideClassLabel) + '</b><br><small>' + s.cellCount + " nuclei · " + state.result.ms + ' ms · <span class="tag benign">' + s.benignCount + ' benign</span> <span class="tag atypical">' + s.atypicalCount + ' atypical</span> <span class="tag suspicious">' + s.suspiciousCount + " suspicious</span></small></div></div>" +
    '<div class="metric"><small>Mean N:C ratio</small><b>' + fmt(s.meanNcRatio) + "</b></div>" +
    (pro
      ? '<div class="metric"><small>Mean chromatin</small><b>' + fmt(s.meanChromatin) + '</b></div><div class="metric"><small>Mean circularity</small><b>' + fmt(s.meanCircularity) + '</b></div><div class="metric"><small>Pleomorphism index</small><b>' + fmt(s.pleomorphismIndex) + '</b></div><div class="metric"><small>Boundary irregularity</small><b>' + fmt(s.meanBoundaryIrregularity) + '</b></div><div class="metric"><small>Mitotic figures</small><b>' + s.mitoticCount + "</b></div>"
      : '<div class="metric cf-locked-item"><small>Chromatin · circularity · pleomorphism · mitoses</small><b>' + (gate ? gate.pill : "🔒 Pro") + "</b></div>");
  const locked = $("#summary .cf-locked-item");
  if (locked) locked.addEventListener("click", () => needPro("Extended morphometry summary"));
}

function renderTable() {
  const cells = state.result.cells;
  const pro = isPro();
  $("#cell-count").textContent = cells.length + " nuclei";
  $("#cells-table").innerHTML = "<thead><tr><th>#</th><th>Area</th><th>N:C</th>" + (pro ? "<th>Chrom.</th><th>Circ.</th>" : "") + "<th>Score</th><th>Class</th></tr></thead><tbody>" +
    cells.map((c) => '<tr data-cell="' + c.id + '"' + (state.selected === c.id ? ' class="sel"' : "") + "><td>" + c.id + (c.mitotic ? " 🟣" : "") + "</td><td>" + c.area + "</td><td>" + fmt(c.ncRatio) + "</td>" + (pro ? "<td>" + fmt(c.chromatinHeterogeneity) + "</td><td>" + fmt(c.circularity) + "</td>" : "") + "<td>" + c.atypiaScore + '</td><td><span class="tag ' + c.classification + '">' + esc(c.classificationLabel) + "</span></td></tr>").join("") + "</tbody>";
  $$("[data-cell]").forEach((tr) => tr.addEventListener("click", () => selectCell(+tr.dataset.cell)));
}

const RADAR_AXES = [
  ["ncRatio", "N:C ratio"],
  ["chromatin", "Chromatin"],
  ["enlargement", "Enlargement"],
  ["irregularity", "Irregularity"],
  ["sizeDeviation", "Size deviation"],
  ["mitosis", "Mitotic"],
];

function radarSVG(cell) {
  const cx = 160, cy = 118, R = 74, n = RADAR_AXES.length;
  const pt = (i, v) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
  let svg = '<svg class="radar" viewBox="0 0 320 236" role="img" aria-label="Morphometry radar chart">';
  for (const r of [0.25, 0.5, 0.75, 1]) svg += '<polygon points="' + RADAR_AXES.map((_, i) => pt(i, r).map((v) => v.toFixed(1)).join(",")).join(" ") + '" fill="none" stroke="rgba(143,176,184,.3)"/>';
  RADAR_AXES.forEach(([k, label], i) => {
    const [x, y] = pt(i, 1);
    svg += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="rgba(143,176,184,.3)"/>';
    const [lx, ly] = pt(i, 1.2);
    const anchor = Math.abs(lx - cx) < 4 ? "middle" : lx > cx ? "start" : "end";
    svg += '<text x="' + lx.toFixed(1) + '" y="' + (ly + 4).toFixed(1) + '" fill="#8fb0b8" font-size="10" text-anchor="' + anchor + '">' + label + "</text>";
  });
  const col = cell.classification === "benign" ? "#34d399" : cell.classification === "atypical" ? "#f59e0b" : "#f43f5e";
  svg += '<polygon points="' + RADAR_AXES.map(([k], i) => pt(i, Math.max(0.03, cell.components[k])).map((v) => v.toFixed(1)).join(",")).join(" ") + '" fill="' + col + '" fill-opacity=".35" stroke="' + col + '" stroke-width="2"/>';
  RADAR_AXES.forEach(([k], i) => { const [x, y] = pt(i, Math.max(0.03, cell.components[k])); svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3" fill="' + col + '"/>'; });
  return svg + "</svg>";
}

function renderInspector() {
  const box = $("#inspector");
  const cell = state.result && state.result.cells.find((c) => c.id === state.selected);
  if (!cell) { box.innerHTML = '<p class="muted">Click a nucleus on the slide to see its measurements, radar chart, and explanation.</p>'; return; }
  const pro = isPro();
  const col = cell.classification === "benign" ? "#34d399" : cell.classification === "atypical" ? "#f59e0b" : "#f43f5e";
  let html = '<div class="inspector-head"><div class="score-badge" style="background:' + col + '">' + cell.atypiaScore + '</div><div><b>Nucleus #' + cell.id + '</b><br><span class="tag ' + cell.classification + '">' + esc(cell.classificationLabel) + "</span>" + (cell.mitotic ? ' <span class="tag suspicious">mitotic figure?</span>' : "") + "</div></div>";
  html += '<div class="kv"><span>Nuclear area</span><b>' + cell.area + " px²</b><span>Cytoplasm territory</span><b>" + cell.cytoplasmArea + " px²</b><span>N:C ratio</span><b>" + fmt(cell.ncRatio) + "</b>";
  if (pro) html += "<span>Chromatin heterogeneity</span><b>" + fmt(cell.chromatinHeterogeneity) + "</b><span>Chromatin entropy</span><b>" + fmt(cell.chromatinEntropy) + "</b><span>Circularity</span><b>" + fmt(cell.circularity) + "</b><span>Boundary irregularity</span><b>" + fmt(cell.boundaryIrregularity) + "</b><span>Convexity</span><b>" + fmt(cell.convexity) + "</b><span>Enlargement vs median</span><b>" + fmt(cell.enlargement) + "×</b>";
  html += "</div>";
  if (pro) {
    html += radarSVG(cell);
    html += '<div class="contrib">' + cell.contributions.map((c) => '<div class="crow"><span>' + esc(RADAR_AXES.find((a) => a[0] === c.feature)?.[1] || c.feature) + '</span><i style="width:' + Math.min(100, c.contribution * 3.5) + '%"></i><span>' + c.contribution.toFixed(1) + "</span></div>").join("") + "</div>";
    html += '<p class="explain">' + esc(cell.explanation) + "</p>";
  } else {
    html += gate ? gate.panel("Radar chart & explanation", "Chromatin, boundary irregularity, radar chart, feature contributions, and a plain-English explanation.") : "";
  }
  box.innerHTML = html;
  const p = box.querySelector("[data-cf-locked]");
  if (p) p.addEventListener("click", () => needPro("Radar chart & explanation"));
}

function renderRanges() {
  const rr = db.referenceRanges;
  const names = { ncRatio: "N:C ratio", chromatin: "Chromatin", circularity: "Circularity", boundary: "Boundary irreg.", enlargement: "Enlargement", pleomorphism: "Pleomorphism" };
  $("#ranges").innerHTML = "<thead><tr><th>Feature</th><th>Benign</th><th>Borderline</th><th>Suspicious</th></tr></thead><tbody>" +
    Object.keys(rr).map((k) => "<tr><td>" + names[k] + "</td><td>" + rr[k].benign.join("–") + "</td><td>" + rr[k].borderline.join("–") + "</td><td>" + rr[k].suspicious.join("–") + "</td></tr>").join("") + "</tbody>";
}

/* ---------------- selection ---------------- */

function selectCell(id) {
  state.selected = id;
  draw(); renderTable(); renderInspector();
  const row = $('#cells-table tr[data-cell="' + id + '"]');
  if (row) row.scrollIntoView({ block: "nearest" });
}

function cellAt(evt) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.floor((evt.clientX - rect.left) * (canvas.width / rect.width));
  const y = Math.floor((evt.clientY - rect.top) * (canvas.height / rect.height));
  if (!state.result || x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return 0;
  const labels = state.result.labels;
  let l = labels[y * canvas.width + x];
  if (!l && state.result.owner) l = state.result.owner[y * canvas.width + x];
  return state.result.cells.some((c) => c.id === l) ? l : 0;
}

/* ---------------- gating ---------------- */

function applyGating() {
  const locked = !isPro();
  if (gate) {
    for (const id of ["#ov-heat", "#ov-boxes", "#ov-cyto"]) gate.markTab($(id).closest("label"), locked);
    for (const id of ["#export-csv", "#export-json", "#compare-btn"]) gate.markTab($(id), locked);
    gate.markTab($("#upload-box label"), locked);
    if (locked) gate.overlay($("#tuning"), "Segmentation tuning", "Adjust threshold bias, minimum nucleus area, and watershed splitting.");
    else gate.removeOverlay($("#tuning"));
  }
  $("#tune-lock").innerHTML = locked && gate ? gate.pill : "";
  $("#upload-note").textContent = locked ? "Custom image upload is a Pro feature. Images never leave your device." : "Images never leave your device.";
  if (locked) {
    if (state.upload || !FREE_SLIDES.includes(state.slideId)) { state.upload = null; state.slideId = "benign-epithelial"; if (db) { setSource(); analyze(); } }
    state.overlays.heat = false; state.overlays.boxes = false; state.overlays.cyto = false;
    $("#ov-heat").checked = false; $("#ov-boxes").checked = false; $("#ov-cyto").checked = false;
    $("#compare").hidden = true;
  }
  if (db) { renderSlides(); if (state.result) { draw(); renderSummary(); renderTable(); renderInspector(); } }
}

/* ---------------- compare & export ---------------- */

function runCompare() {
  if (!isPro()) { needPro("Benign vs. atypical comparison"); return; }
  const a = db.slides.find((s) => s.id === "benign-epithelial");
  const b = db.slides.find((s) => s.id === "severe-nuclear-atypia");
  const ia = slideImage(a), ib = slideImage(b);
  const ra = analyzeImage(ia, {}, db), rb = analyzeImage(ib, {}, db);
  const ov = { contours: true, heat: true, ids: false };
  renderOverlay($("#cmp-a"), ia, ra, ov, null, 0.5);
  renderOverlay($("#cmp-b"), ib, rb, ov, null, 0.5);
  $("#cmp-a-cap").textContent = a.name + " · Atypia Risk Index " + ra.summary.atypiaRiskIndex + " (" + ra.summary.slideClassLabel + ")";
  $("#cmp-b-cap").textContent = b.name + " · Atypia Risk Index " + rb.summary.atypiaRiskIndex + " (" + rb.summary.slideClassLabel + ")";
  const rows = [["Nuclei detected", "cellCount", 0], ["Atypia Risk Index", "atypiaRiskIndex", 0], ["Mean N:C ratio", "meanNcRatio", 2], ["Mean chromatin", "meanChromatin", 2], ["Mean circularity", "meanCircularity", 2], ["Boundary irregularity", "meanBoundaryIrregularity", 2], ["Pleomorphism index", "pleomorphismIndex", 2], ["Suspicious nuclei", "suspiciousCount", 0]];
  $("#cmp-table").innerHTML = "<thead><tr><th>Metric</th><th>" + esc(a.name) + "</th><th>" + esc(b.name) + "</th></tr></thead><tbody>" + rows.map(([label, k, d]) => "<tr><td>" + label + "</td><td>" + (d ? fmt(ra.summary[k], d) : ra.summary[k]) + "</td><td>" + (d ? fmt(rb.summary[k], d) : rb.summary[k]) + "</td></tr>").join("") + "</tbody>";
  $("#compare").hidden = false;
  $("#compare").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function download(name, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ---------------- upload ---------------- */

async function handleUpload(file) {
  if (!file) return;
  if (!/^image\/(png|jpeg)$/.test(file.type)) { toast("Please choose a PNG or JPEG image"); return; }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const maxDim = (db.defaults && db.defaults.maxDimension) || 720;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
    const off = document.createElement("canvas");
    off.width = w; off.height = h;
    const oc = off.getContext("2d", { willReadFrequently: true });
    oc.drawImage(img, 0, 0, w, h);
    const id = oc.getImageData(0, 0, w, h);
    state.upload = { name: file.name, imageData: { width: w, height: h, data: id.data } };
    setSource(); renderSlides(); analyze();
    toast("Analyzed " + file.name);
  } catch { toast("Could not read that image"); }
  finally { URL.revokeObjectURL(url); }
}

/* ---------------- wiring ---------------- */

function wire() {
  canvas.addEventListener("click", (e) => { const id = cellAt(e); if (id) selectCell(id); });
  canvas.addEventListener("mousemove", (e) => {
    const id = cellAt(e);
    const c = id && state.result.cells.find((x) => x.id === id);
    canvas.title = c ? "Nucleus #" + c.id + " · score " + c.atypiaScore + " · " + c.classificationLabel : "";
  });
  for (const [id, key, feature] of [["#ov-contours", "contours"], ["#ov-ids", "ids"], ["#ov-heat", "heat", "Per-cell atypia heatmap"], ["#ov-boxes", "boxes", "Bounding boxes"], ["#ov-cyto", "cyto", "Cytoplasm territories"]]) {
    $(id).addEventListener("change", (e) => {
      if (feature && !isPro()) { e.target.checked = false; needPro(feature); return; }
      state.overlays[key] = e.target.checked;
      draw();
    });
  }
  const tuneGuard = (feature) => { if (!isPro()) { needPro(feature); return false; } return true; };
  $("#bias").addEventListener("input", (e) => {
    if (!tuneGuard("Segmentation tuning")) { e.target.value = state.tuning.thresholdBias; return; }
    state.tuning.thresholdBias = +e.target.value;
    $("#bias-out").textContent = state.tuning.thresholdBias.toFixed(2);
    analyze(120);
  });
  $("#minarea").addEventListener("input", (e) => {
    if (!tuneGuard("Segmentation tuning")) { e.target.value = state.tuning.minArea; return; }
    state.tuning.minArea = +e.target.value;
    $("#minarea-out").textContent = state.tuning.minArea + " px²";
    analyze(120);
  });
  $("#split").addEventListener("change", (e) => {
    if (!tuneGuard("Segmentation tuning")) { e.target.checked = state.tuning.separateTouching; return; }
    state.tuning.separateTouching = e.target.checked;
    analyze();
  });
  $("#reset-tuning").addEventListener("click", () => {
    state.tuning = { thresholdBias: 0, minArea: 40, separateTouching: true };
    $("#bias").value = 0; $("#bias-out").textContent = "0.00"; $("#minarea").value = 40; $("#minarea-out").textContent = "40 px²"; $("#split").checked = true;
    analyze();
  });
  $("#tuning").addEventListener("click", (e) => { if (!isPro() && e.target.closest(".cf-lock-overlay")) needPro("Segmentation tuning"); });
  $("#upload").addEventListener("change", (e) => {
    if (!isPro()) { e.target.value = ""; needPro("Custom microscopy upload"); return; }
    handleUpload(e.target.files[0]);
    e.target.value = "";
  });
  $("#upload-box label").addEventListener("click", (e) => { if (!isPro()) { e.preventDefault(); needPro("Custom microscopy upload"); } });
  $("#compare-btn").addEventListener("click", runCompare);
  $("#compare-close").addEventListener("click", () => { $("#compare").hidden = true; });
  $("#export-csv").addEventListener("click", () => { if (!isPro()) { needPro("CSV report export"); return; } download("cytomorph-report.csv", toCSV(state.result, { slide: currentTitle() }), "text/csv"); });
  $("#export-json").addEventListener("click", () => { if (!isPro()) { needPro("JSON report export"); return; } download("cytomorph-report.json", JSON.stringify(toJSONReport(state.result, { slide: currentTitle() }), null, 2), "application/json"); });
}

async function main() {
  try { db = await loadData(); } catch (e) { $("#slide-desc").textContent = e.message; return; }
  wire();
  setSource();
  renderSlides();
  renderRanges();
  analyze();
  applyGating();
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("./sw.js").catch(() => {});
}

main();
