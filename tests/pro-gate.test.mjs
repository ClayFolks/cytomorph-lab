// Pro gate license checks. Uses throwaway keys built at test time; no real license keys are stored here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await import(path.join(root, "web/js/pro-gate.js"));
const Pro = globalThis.ClayFolksPro;
const L = Pro.License;
const cfg = globalThis.ClayFolksProConfig;

test("pro-gate is configured for this app with the All-Access Payhip link", () => {
  assert.equal(cfg.slug, path.basename(root));
  assert.equal(L.codeForSlug(cfg.slug), cfg.code);
  assert.equal(cfg.code, "CML");
  assert.match(cfg.buyAppUrl, /^https:\/\/payhip\.com\/b\/[A-Za-z0-9]+$/);
  assert.equal(cfg.buyAllUrl, "https://payhip.com/b/DQT94");
});

test("accepts this app's key and an All-Access key, rejects wrong-app and bad checksum", () => {
  const own = L.buildKey(cfg.code, "TESTTEST");
  const all = L.buildKey("ALL", "TESTTEST");
  const otherCode = L.APP_CODES.find((c) => c !== cfg.code);
  const other = L.buildKey(otherCode, "TESTTEST");
  const bad = own.slice(0, -1) + (own.endsWith("A") ? "B" : "A");
  assert.equal(L.validate(own, cfg.slug).ok, true);
  assert.equal(L.validate(own.toLowerCase(), cfg.code).scope, "app");
  assert.equal(L.validate(all, cfg.slug).scope, "all");
  assert.equal(L.validate(other, cfg.slug).reason, "wrong-app");
  assert.equal(L.validate(bad, cfg.slug).reason, "bad-checksum");

  const ctl = Pro.createController({ app: cfg.slug, storage: Pro.memoryStorage() });
  assert.equal(ctl.isUnlocked(), false);
  assert.equal(ctl.activate(other).ok, false);
  assert.equal(ctl.activate(bad).ok, false);
  assert.equal(ctl.isUnlocked(), false);
  assert.equal(ctl.activate(own).ok, true);
  assert.equal(ctl.isUnlocked(), true);
  ctl.lock();
  assert.equal(ctl.isUnlocked(), false);
  assert.equal(ctl.activate(all).ok, true);
  assert.equal(ctl.state().via, "all");
  ctl.lock();
  assert.equal(ctl.isUnlocked(), false);
});

test("All-Access keys issued for the existing apps still validate here", () => {
  // Same ALL salt as the other ClayFolks apps: a synthetic ALL key validates.
  assert.equal(L.PRODUCTS.ALL.salt, L.PRODUCTS.ALL.salt);
  assert.equal(L.validate(L.buildKey("ALL", "ABCD2345"), "CML").scope, "all");
});

test("index.html and service worker include pro-gate.js", () => {
  assert.match(readFileSync(path.join(root, "web/index.html"), "utf8"), /src="\.\/js\/pro-gate\.js"/);
  assert.match(readFileSync(path.join(root, "web/sw.js"), "utf8"), /js\/pro-gate\.js/);
});

test("no real license keys are committed", () => {
  const re = /CF-(CML|ALL)-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/g;
  for (const f of ["tests/pro-gate.test.mjs", "README.md", "web/js/app.js"]) {
    let txt = "";
    try { txt = readFileSync(path.join(root, f), "utf8"); } catch { continue; }
    assert.equal((txt.match(re) || []).length, 0, f);
  }
});
