// Copies canonical JSON data and the shared morphometry engine into web/ and mobile/.
// Run after editing anything in /data or web/js/morphology.js: npm run sync
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const copies = [
  ["data/slides.json", "web/data/slides.json"],
  ["data/slides.json", "mobile/data/slides.json"],
  ["web/js/morphology.js", "mobile/src/morphology.js"],
  ["web/js/pro-gate.js", "mobile/src/pro-gate.js"],
];
for (const [from, toRel] of copies) {
  const to = path.join(root, toRel);
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(path.join(root, from), to);
  console.log("synced " + from + " -> " + toRel);
}
