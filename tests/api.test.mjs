import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../api/server.js";
import { generateSlide } from "../web/js/morphology.js";
import { readFileSync } from "node:fs";

const db = JSON.parse(readFileSync(new URL("../data/slides.json", import.meta.url), "utf8"));
let server;
let base;
before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = "http://127.0.0.1:" + server.address().port;
});
after(() => server.close());
const post = (p, body) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("GET /api/health", async () => {
  const b = await (await fetch(base + "/api/health")).json();
  assert.equal(b.ok, true);
  assert.equal(b.service, "cytomorph-lab");
  assert.equal(b.slides, 6);
});

test("GET slides and reference ranges", async () => {
  const list = await (await fetch(base + "/api/slides")).json();
  assert.equal(list.count, 6);
  assert.equal((await fetch(base + "/api/slides/mild-dysplasia")).status, 200);
  assert.equal((await fetch(base + "/api/slides/nope")).status, 404);
  const ref = await (await fetch(base + "/api/reference")).json();
  assert.ok(ref.referenceRanges.ncRatio && ref.features.length >= 6);
});

test("POST /api/analyze analyzes a built-in slide", async () => {
  const b = await (await post("/api/analyze", { slideId: "severe-nuclear-atypia" })).json();
  assert.ok(b.summary.cellCount > 30);
  assert.ok(b.summary.atypiaRiskIndex >= 60);
  assert.equal(b.cells.length, b.summary.cellCount);
  assert.match(b.disclaimer, /Not for Clinical Diagnosis/);
  const low = await (await post("/api/analyze", { slideId: "benign-epithelial" })).json();
  assert.ok(low.summary.atypiaRiskIndex < b.summary.atypiaRiskIndex);
});

test("POST /api/analyze accepts raw RGBA pixels and returns CSV", async () => {
  const img = generateSlide(db.slides[0], 360, 270);
  const b = await (await post("/api/analyze", { width: 360, height: 270, rgbaBase64: Buffer.from(img.data).toString("base64") })).json();
  assert.ok(b.summary.cellCount > 5);
  const csv = await post("/api/analyze?format=csv", { slideId: "benign-epithelial" });
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(await csv.text(), /^# CytoMorph Lab report/);
});

test("POST /api/score scores a feature set", async () => {
  const b = await (await post("/api/score", { ncRatio: 0.85, chromatinHeterogeneity: 0.8, circularity: 0.6, boundaryIrregularity: 0.35, enlargement: 2 }) ).json();
  assert.equal(b.classification, "suspicious");
  assert.equal((await post("/api/score", { ncRatio: 0.2 })).status, 400);
});

test("API validates input and rejects unknown routes", async () => {
  assert.equal((await post("/api/analyze", {})).status, 400);
  assert.equal((await post("/api/analyze", { slideId: "nope" })).status, 404);
  assert.equal((await post("/api/analyze", { width: 10, height: 10, rgba: [1, 2, 3] })).status, 400);
  assert.equal((await fetch(base + "/api/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" })).status, 400);
  assert.equal((await fetch(base + "/api/health", { method: "DELETE" })).status, 405);
  assert.equal((await fetch(base + "/api/unknown")).status, 404);
});

test("serves the static web app and pro-gate.js", async () => {
  const r = await fetch(base + "/");
  assert.equal(r.status, 200);
  assert.match(await r.text(), /CytoMorph/);
  const g = await fetch(base + "/js/pro-gate.js");
  assert.equal(g.status, 200);
  assert.match(g.headers.get("content-type"), /javascript/);
});
