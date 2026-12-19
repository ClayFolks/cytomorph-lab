// Made by Farbod Yekta.
/**
 * CytoMorph Lab REST API (Node built-in http, zero dependencies).
 * Serves slide presets and morphometry reference ranges, generates synthetic slides,
 * runs segmentation + morphometry scoring (POST /api/analyze), scores individual
 * feature sets (POST /api/score), and hosts the static /web PWA via "npm start".
 *
 * For Research & Educational Use Only — Not for Clinical Diagnosis.
 */
import http from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { analyzeImage, generateSlide, scoreCell, toCSV, toJSONReport, DEFAULT_SCORING } from "../web/js/morphology.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const DISCLAIMER = "For Research & Educational Use Only — Not for Clinical Diagnosis.";

export function loadData(dir) {
  return JSON.parse(readFileSync(path.join(dir || path.join(root, "data"), "slides.json"), "utf8"));
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJSON(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("Request body too large"), { status: 413, code: "payload_too_large" }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch { reject(Object.assign(new Error("Body must be valid JSON"), { status: 400, code: "bad_request" })); }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res, pathname) {
  const webRoot = path.join(root, "web");
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(webRoot, rel));
  if (!file.startsWith(webRoot) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
}

const bad = (message) => Object.assign(new Error(message), { status: 400, code: "bad_request" });

function stripCell(c) {
  const { contour, ...rest } = c;
  return rest;
}

function imageFromBody(body) {
  const width = Number(body.width), height = Number(body.height);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 8 || height < 8) throw bad("width and height must be integers >= 8");
  if (width * height > 1500 * 1500) throw bad("image too large (max 1500 x 1500)");
  let bytes;
  if (typeof body.rgbaBase64 === "string") bytes = Buffer.from(body.rgbaBase64, "base64");
  else if (Array.isArray(body.rgba)) bytes = Uint8Array.from(body.rgba);
  else throw bad("Provide rgbaBase64 or an rgba array of width*height*4 bytes");
  if (bytes.length !== width * height * 4) throw bad("pixel data length must equal width*height*4");
  return { width, height, data: new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.length) };
}

export function createServer(options) {
  const opts = options || {};
  const db = opts.data || loadData();

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type",
      });
      res.end();
      return;
    }

    try {
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        if (req.method !== "GET" && req.method !== "POST") {
          return sendJSON(res, 405, { error: "method_not_allowed", message: "Use GET or POST" });
        }

        if (pathname === "/api/health" && req.method === "GET") {
          return sendJSON(res, 200, { ok: true, service: "cytomorph-lab", slides: db.slides.length, disclaimer: DISCLAIMER });
        }

        if ((pathname === "/api/slides" || pathname === "/api/slides-data") && req.method === "GET") {
          if (pathname === "/api/slides-data") return sendJSON(res, 200, db);
          return sendJSON(res, 200, { count: db.slides.length, slides: db.slides.map(({ params, ...s }) => s), disclaimer: DISCLAIMER });
        }

        const m = pathname.match(/^\/api\/slides\/([\w-]+)$/);
        if (m && req.method === "GET") {
          const s = db.slides.find((x) => x.id === m[1]);
          if (!s) return sendJSON(res, 404, { error: "not_found", message: "Unknown slide" });
          return sendJSON(res, 200, s);
        }

        if (pathname === "/api/reference" && req.method === "GET") {
          return sendJSON(res, 200, { features: db.features, referenceRanges: db.referenceRanges, scoring: db.scoring, disclaimer: DISCLAIMER });
        }

        if (pathname === "/api/analyze" && req.method === "POST") {
          const body = await readBody(req);
          let image, slideName = null;
          if (body.slideId) {
            const s = db.slides.find((x) => x.id === body.slideId);
            if (!s) return sendJSON(res, 404, { error: "not_found", message: "Unknown slide" });
            const width = body.width === undefined ? 720 : Number(body.width);
            const height = body.height === undefined ? 540 : Number(body.height);
            if (!Number.isInteger(width) || !Number.isInteger(height) || width < 64 || height < 64 || width > 1500 || height > 1500) throw bad("width/height must be integers between 64 and 1500");
            image = generateSlide(s, width, height);
            slideName = s.name;
          } else {
            image = imageFromBody(body);
          }
          const options = {};
          if (body.thresholdBias !== undefined) {
            options.thresholdBias = Number(body.thresholdBias);
            if (!Number.isFinite(options.thresholdBias) || Math.abs(options.thresholdBias) > 0.5) throw bad("thresholdBias must be between -0.5 and 0.5");
          }
          if (body.minArea !== undefined) {
            options.minArea = Number(body.minArea);
            if (!Number.isFinite(options.minArea) || options.minArea < 1) throw bad("minArea must be a positive number");
          }
          if (body.separateTouching !== undefined) options.separateTouching = Boolean(body.separateTouching);
          const result = analyzeImage(image, options, db);
          if (body.format === "csv" || url.searchParams.get("format") === "csv") {
            res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "access-control-allow-origin": "*" });
            res.end(toCSV(result, { slide: slideName || "uploaded image" }));
            return;
          }
          const report = toJSONReport(result, { slide: slideName || "uploaded image" });
          report.cells = result.cells.map(stripCell);
          report.width = image.width;
          report.height = image.height;
          report.threshold = result.threshold;
          return sendJSON(res, 200, report);
        }

        if (pathname === "/api/score" && req.method === "POST") {
          const body = await readBody(req);
          const f = body.features || body;
          const need = ["ncRatio", "chromatinHeterogeneity", "circularity", "boundaryIrregularity"];
          for (const k of need) if (!Number.isFinite(Number(f[k]))) throw bad("features." + k + " must be a number");
          const cell = {
            ncRatio: Number(f.ncRatio),
            chromatinHeterogeneity: Number(f.chromatinHeterogeneity),
            circularity: Number(f.circularity),
            boundaryIrregularity: Number(f.boundaryIrregularity),
            enlargement: Number.isFinite(Number(f.enlargement)) ? Number(f.enlargement) : 1,
            sizeDeviation: Number.isFinite(Number(f.sizeDeviation)) ? Number(f.sizeDeviation) : 0,
            mitotic: Boolean(f.mitotic),
          };
          return sendJSON(res, 200, { ...scoreCell(cell, db.scoring || DEFAULT_SCORING), disclaimer: DISCLAIMER });
        }

        return sendJSON(res, 404, { error: "not_found", message: "Unknown API route" });
      }

      if (opts.static === false) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
      serveStatic(req, res, url.pathname);
    } catch (err) {
      const status = err.status || 500;
      sendJSON(res, status, { error: err.code || "internal_error", message: status === 500 ? "Unexpected server error" : err.message });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createServer().listen(port, () => {
    console.log("CytoMorph Lab running at http://localhost:" + port);
  });
}
