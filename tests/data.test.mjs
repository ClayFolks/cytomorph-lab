import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const db = JSON.parse(readFileSync(path.join(root, "data/slides.json"), "utf8"));

test("canonical data and shared engine are synced to web/ and mobile/", () => {
  const canonical = readFileSync(path.join(root, "data/slides.json"), "utf8");
  assert.equal(readFileSync(path.join(root, "web/data/slides.json"), "utf8"), canonical);
  assert.equal(readFileSync(path.join(root, "mobile/data/slides.json"), "utf8"), canonical);
  assert.equal(readFileSync(path.join(root, "mobile/src/morphology.js"), "utf8"), readFileSync(path.join(root, "web/js/morphology.js"), "utf8"));
  assert.equal(readFileSync(path.join(root, "mobile/src/pro-gate.js"), "utf8"), readFileSync(path.join(root, "web/js/pro-gate.js"), "utf8"));
});

test("six slide presets with two free slides and valid parameters", () => {
  assert.equal(db.slides.length, 6);
  assert.deepEqual(db.slides.filter((s) => s.tier === "free").map((s) => s.id), ["benign-epithelial", "severe-nuclear-atypia"]);
  const ids = new Set();
  for (const s of db.slides) {
    assert.ok(s.id && s.name && s.description && s.params);
    assert.ok(!ids.has(s.id));
    ids.add(s.id);
    assert.ok(s.params.count > 10 && s.params.nucRadius.length === 2);
  }
  for (const id of ["benign-epithelial", "reactive-hyperplasia", "mild-dysplasia", "severe-nuclear-atypia", "mitotic-rich-cluster", "pleomorphic-field"]) assert.ok(ids.has(id), id);
});

test("features, reference ranges, scoring weights, and disclaimer are present", () => {
  assert.match(db.disclaimer, /For Research & Educational Use Only — Not for Clinical Diagnosis\./);
  assert.ok(db.features.length >= 6);
  for (const k of ["ncRatio", "chromatin", "circularity", "boundary", "pleomorphism"]) assert.ok(db.referenceRanges[k], k);
  const sum = Object.values(db.scoring.weights).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, "weights sum to 1");
});

test("research-use disclaimer is visible in the web page and mobile app", () => {
  assert.match(readFileSync(path.join(root, "web/index.html"), "utf8"), /For Research &amp; Educational Use Only — Not for Clinical Diagnosis\./);
  assert.match(readFileSync(path.join(root, "mobile/App.js"), "utf8"), /Not for Clinical Diagnosis/);
});
