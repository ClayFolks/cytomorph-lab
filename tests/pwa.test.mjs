import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const web = path.join(root, "web");
const manifest = JSON.parse(readFileSync(path.join(web, "manifest.webmanifest"), "utf8"));
const mobileApp = JSON.parse(readFileSync(path.join(root, "mobile/app.json"), "utf8"));
const CREDIT = ["Made", "by", "Farbod", "Yekta."].join(" ");

function pngSize(file) {
  const buf = readFileSync(file);
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

function walkFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === "screenshots" || name === ".expo") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

test("manifest is installable and uses relative paths", () => {
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  const sizes = manifest.icons.map((i) => i.sizes);
  assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
  for (const icon of manifest.icons) {
    assert.ok(!icon.src.startsWith("/"), "icon path must be relative: " + icon.src);
    assert.ok(existsSync(path.join(web, icon.src)), icon.src + " should exist");
  }
});

test("PNG icons have the declared 192x192 and 512x512 dimensions", () => {
  assert.deepEqual(pngSize(path.join(web, "icons/icon-192.png")), [192, 192]);
  assert.deepEqual(pngSize(path.join(web, "icons/icon-512.png")), [512, 512]);
  assert.ok(existsSync(path.join(web, "icons/icon.svg")));
  assert.ok(existsSync(path.join(root, "mobile/assets/icon.png")));
});

test("service worker precaches files that exist", () => {
  const sw = readFileSync(path.join(web, "sw.js"), "utf8");
  const list = sw
    .match(/const SHELL = \[([\s\S]*?)\]/)[1]
    .match(/"([^"]+)"/g)
    .map((s) => s.slice(1, -1));
  assert.ok(list.length >= 10);
  for (const p of list.filter((x) => x !== "./")) {
    assert.ok(existsSync(path.join(web, p)), p + " should exist in web/");
  }
});

test("web files use only relative local asset paths and zero external CDNs", () => {
  const html = readFileSync(path.join(web, "index.html"), "utf8");
  const refs = Array.from(html.matchAll(/(?:href|src)="([^"#]+)"/g)).map((m) => m[1]);
  assert.ok(refs.length >= 4);
  for (const r of refs) {
    assert.ok(!r.startsWith("/"), r + " must be relative");
    if (r.startsWith("http")) {
      assert.match(r, /^https:\/\/payhip\.com\/b\//, r + " external links must be Payhip purchase links");
      continue;
    }
    assert.ok(existsSync(path.join(web, r)), r + " should exist");
  }
  const css = readFileSync(path.join(web, "css/styles.css"), "utf8");
  assert.ok(!/@import|url\(\s*['"]?http/i.test(css), "css must not load external resources");
  for (const f of ["web/js/app.js", "web/js/morphology.js"]) {
    const src = readFileSync(path.join(root, f), "utf8");
    for (const m of src.matchAll(/from\s+"([^"]+)"/g)) assert.ok(m[1].startsWith("."), f + " import must be relative");
  }
  for (const m of html.matchAll(/<script[^>]*src="([^"]+)"/g)) assert.ok(!/^https?:/.test(m[1]));
});

test("hidden name credit exists in source comments only", () => {
  const html = readFileSync(path.join(web, "index.html"), "utf8");
  assert.ok(html.includes("<!-- " + CREDIT + " -->"), "index.html needs hidden credit comment");
  // The comment must live in <head>, never in visible body text.
  const head = html.slice(0, html.indexOf("</head>"));
  assert.ok(head.includes("<!-- " + CREDIT + " -->"));
  for (const f of ["web/js/app.js", "web/js/morphology.js", "api/server.js", "mobile/App.js"]) {
    assert.ok(readFileSync(path.join(root, f), "utf8").includes("// " + CREDIT), f + " needs hidden credit comment");
  }
});

test("name credit appears only in manifests, hidden comments, and this test", () => {
  assert.ok(manifest.description.includes(CREDIT), "web manifest must include credit");
  assert.ok(mobileApp.expo.description.includes(CREDIT), "mobile app.json must include credit");

  const allowed = new Set([
    "web/manifest.webmanifest",
    "mobile/app.json",
    "web/index.html",
    "web/js/app.js",
    "web/js/morphology.js",
    "web/js/pro-gate.js",
    "web/icons/icon.svg",
    "web/css/styles.css",
    "mobile/src/morphology.js",
    "mobile/src/pro-gate.js",
    "api/server.js",
    "mobile/App.js",
    "tests/pwa.test.mjs",
  ]);
  const hits = [];
  for (const full of walkFiles(root)) {
    if (/\.(png|jpg|jpeg|zip|ico|hbc)$/.test(full)) continue;
    const content = readFileSync(full, "utf8");
    if (/Farbod|Yekta/i.test(content)) hits.push(path.relative(root, full).split(path.sep).join("/"));
  }
  for (const h of hits) assert.ok(allowed.has(h), "unexpected name reference in " + h);
  for (const h of ["web/manifest.webmanifest", "mobile/app.json"]) assert.ok(hits.includes(h), h + " should carry credit");

  // Visible surfaces must not show the name.
  const body = readFileSync(path.join(web, "index.html"), "utf8").replace(/<!--[\s\S]*?-->/g, "");
  assert.ok(!/Farbod|Yekta/i.test(body), "name must not be visible in index.html");
  for (const f of ["README.md", "LICENSE", "package.json", "mobile/package.json"]) {
    if (existsSync(path.join(root, f))) assert.ok(!/Farbod|Yekta/i.test(readFileSync(path.join(root, f), "utf8")), f);
  }
  assert.ok(readFileSync(path.join(root, "LICENSE"), "utf8").includes("Copyright (c) 2026 ClayFolks"));
  assert.match(readFileSync(path.join(web, "index.html"), "utf8"), /<footer[\s\S]*ClayFolks[\s\S]*<\/footer>/);
});

test("no forbidden topics or secrets in project files", () => {
  const forbidden = [
    /\bislam/i, /\bmuslim/i, /\bramadan/i, /sheriff/i, /\bpolice\b/i, /\bacademy\b/i,
    /\bfacebook\b/i, /\bMeta\b/, /api[_-]?key\s*[:=]/i, /secret\s*[:=]/i, /password\s*[:=]/i, /ghp_[A-Za-z0-9]{20,}/,
  ];
  for (const full of walkFiles(root)) {
    if (/\.(png|jpg|jpeg|zip|ico|hbc)$/.test(full) || full.endsWith("package-lock.json")) continue;
    const rel = path.relative(root, full);
    if (rel === path.join("tests", "pwa.test.mjs")) continue;
    const content = readFileSync(full, "utf8");
    for (const re of forbidden) assert.ok(!re.test(content), rel + " matches forbidden pattern " + re);
  }
});
