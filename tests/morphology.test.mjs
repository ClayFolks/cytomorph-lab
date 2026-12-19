import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeImage, generateSlide, scoreCell, toCSV, toJSONReport, otsu, convexHull, mulberry32 } from "../web/js/morphology.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const db = JSON.parse(readFileSync(path.join(root, "data/slides.json"), "utf8"));
const slide = (id) => db.slides.find((s) => s.id === id);
const run = (id, opts = {}) => analyzeImage(generateSlide(slide(id), 720, 540), opts, db);

const results = {};
for (const s of db.slides) results[s.id] = run(s.id);

test("slide generation is deterministic for a seed", () => {
  const a = generateSlide(slide("benign-epithelial"), 320, 240);
  const b = generateSlide(slide("benign-epithelial"), 320, 240);
  assert.deepEqual(Array.from(a.data), Array.from(b.data));
  const r1 = mulberry32(5), r2 = mulberry32(5);
  assert.equal(r1(), r2());
});

test("segmentation finds roughly the right number of nuclei on every slide", () => {
  for (const s of db.slides) {
    const img = generateSlide(s, 720, 540);
    const r = results[s.id];
    assert.ok(r.cells.length >= img.groundTruthCells * 0.75, s.id + " found " + r.cells.length + " of " + img.groundTruthCells);
    assert.ok(r.cells.length <= img.groundTruthCells * 1.3, s.id + " over-segmented: " + r.cells.length + " of " + img.groundTruthCells);
  }
});

test("every cell has finite, plausible morphometric features", () => {
  for (const s of db.slides) {
    for (const c of results[s.id].cells) {
      for (const k of ["area", "ncRatio", "circularity", "boundaryIrregularity", "chromatinHeterogeneity", "atypiaScore"]) assert.ok(Number.isFinite(c[k]), s.id + " " + k);
      assert.ok(c.area >= 40);
      assert.ok(c.ncRatio > 0 && c.ncRatio < 7);
      assert.ok(c.circularity > 0 && c.circularity <= 1);
      assert.ok(c.boundaryIrregularity >= 0 && c.boundaryIrregularity <= 1);
      assert.ok(c.chromatinHeterogeneity >= 0 && c.chromatinHeterogeneity <= 1);
      assert.ok(c.atypiaScore >= 0 && c.atypiaScore <= 100);
      assert.ok(["benign", "atypical", "suspicious"].includes(c.classification));
      assert.ok(c.explanation.length > 20);
      assert.equal(c.contributions.length, 6);
    }
  }
});

test("benign slides score low and atypical slides score high on the Atypia Risk Index", () => {
  const benign = results["benign-epithelial"].summary;
  const reactive = results["reactive-hyperplasia"].summary;
  const mild = results["mild-dysplasia"].summary;
  const severe = results["severe-nuclear-atypia"].summary;
  const pleo = results["pleomorphic-field"].summary;
  assert.ok(benign.atypiaRiskIndex <= 35, "benign " + benign.atypiaRiskIndex);
  assert.equal(benign.slideClass, "low");
  assert.ok(reactive.atypiaRiskIndex < mild.atypiaRiskIndex);
  assert.ok(mild.atypiaRiskIndex < severe.atypiaRiskIndex);
  assert.ok(severe.atypiaRiskIndex >= 60, "severe " + severe.atypiaRiskIndex);
  assert.ok(pleo.atypiaRiskIndex >= 60);
  assert.ok(results["mitotic-rich-cluster"].summary.atypiaRiskIndex >= 55);
});

test("morphometric trends match the slide design", () => {
  const b = results["benign-epithelial"].summary, s = results["severe-nuclear-atypia"].summary, p = results["pleomorphic-field"].summary;
  assert.ok(s.meanNcRatio > b.meanNcRatio, "N:C rises with atypia");
  assert.ok(s.meanCircularity < b.meanCircularity, "circularity drops with atypia");
  assert.ok(s.meanBoundaryIrregularity > b.meanBoundaryIrregularity, "boundary irregularity rises");
  assert.ok(s.meanChromatin > b.meanChromatin, "chromatin heterogeneity rises");
  assert.ok(p.pleomorphismIndex > b.pleomorphismIndex, "pleomorphism rises");
});

test("N:C ratio is meaningful (not clamped) on benign slides", () => {
  const ncs = results["benign-epithelial"].cells.map((c) => c.ncRatio);
  assert.ok(ncs.every((v) => v < 1), "benign N:C should be below 1");
  assert.ok(results["benign-epithelial"].cells.every((c) => c.cytoplasmArea > 50));
});

test("threshold tuning changes segmentation", () => {
  const base = run("benign-epithelial");
  const strict = run("benign-epithelial", { thresholdBias: 0.3 });
  assert.notEqual(base.threshold, strict.threshold);
  const big = run("benign-epithelial", { minArea: 2000 });
  assert.ok(big.cells.length < base.cells.length);
});

test("scoreCell ranks benign-like features below suspicious-like features", () => {
  const benign = scoreCell({ ncRatio: 0.2, chromatinHeterogeneity: 0.3, circularity: 0.95, boundaryIrregularity: 0.05, enlargement: 1, sizeDeviation: 0.05, mitotic: false }, db.scoring);
  const bad = scoreCell({ ncRatio: 0.9, chromatinHeterogeneity: 0.85, circularity: 0.55, boundaryIrregularity: 0.4, enlargement: 2.2, sizeDeviation: 0.9, mitotic: true }, db.scoring);
  assert.equal(benign.classification, "benign");
  assert.equal(bad.classification, "suspicious");
  assert.ok(bad.atypiaScore > benign.atypiaScore);
  assert.match(benign.explanation, /benign/i);
});

test("CSV and JSON reports include the disclaimer and one row per cell", () => {
  const r = results["benign-epithelial"];
  const csv = toCSV(r, { slide: "Benign epithelial" });
  assert.match(csv, /Not for Clinical Diagnosis/);
  const rows = csv.trim().split("\n").filter((l) => !l.startsWith("#"));
  assert.equal(rows.length, r.cells.length + 1);
  const j = toJSONReport(r, { slide: "Benign epithelial" });
  assert.match(j.disclaimer, /Not for Clinical Diagnosis/);
  assert.equal(j.cells.length, r.cells.length);
  assert.ok(!("contour" in j.cells[0]));
});

test("otsu and convex hull helpers behave", () => {
  const vals = [...Array(100).fill(10), ...Array(100).fill(200)];
  const t = otsu(vals);
  assert.ok(t > 10 && t < 200);
  const hull = convexHull([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5]]);
  assert.equal(hull.length, 4);
});
