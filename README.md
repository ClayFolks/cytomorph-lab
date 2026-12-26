# CytoMorph Lab

A browser-native **cell morphology and nuclear atypia analyzer**. CytoMorph Lab segments nuclei in real time on an HTML5 canvas, measures quantitative morphometric features for every detected nucleus, and combines them into an explainable **Atypia Risk Index (0–100)**. Analyze one of 6 built-in, procedurally generated synthetic cytology/histopathology slides or upload your own microscopy image (PNG/JPEG). Everything runs locally in the browser; images never leave your device.

> **For Research & Educational Use Only — Not for Clinical Diagnosis.**
> The built-in slides are synthetic illustrations, and the scores are educational morphometry, not medical results.

**Live Demo:** [https://clayfolks.github.io/cytomorph-lab/](https://clayfolks.github.io/cytomorph-lab/)

## Free vs. Pro

The analyzer is free for its core features (about 25% of the features). Pro unlocks the rest with a ClayFolks license key.

**Free for everyone:**

- 2 built-in slides: Benign epithelial and Severe nuclear atypia
- Basic segmentation with colored contours and cell IDs
- Basic N:C (nuclear-to-cytoplasmic) ratio readout per cell and slide mean
- Slide summary with nucleus counts and the Atypia Risk Index
- Cell inspector with plain measurements and reference ranges

**Pro unlocks:**

- Custom microscopy image upload (PNG/JPEG), analyzed locally
- All 6 built-in slides (adds Reactive hyperplasia, Mild dysplasia, Mitotic-rich cluster, and Pleomorphic field)
- Chromatin heterogeneity, circularity, boundary irregularity, pleomorphism, and mitotic-figure readouts
- Morphometry radar chart, feature contributions, and plain-English explanations per nucleus
- Per-cell atypia heatmap, bounding boxes, and cytoplasm territory overlays
- Segmentation threshold tuning (threshold bias, minimum nucleus area, watershed splitting)
- Benign vs. atypical side-by-side comparison
- CSV and JSON report export

- [$4.99 CytoMorph Lab Pro License](https://payhip.com/b/y7GnI)
- [$24.99 ClayFolks Bundle 2 (10 New Apps)](https://payhip.com/b/SZ2GI)
- [$29.99 ClayFolks All-Access Pass](https://payhip.com/b/DQT94)

To activate, click **Unlock Pro** in the top bar and paste the license key from your Payhip download. A CytoMorph Lab key (`CF-CML-…`) or an All-Access Pass key (`CF-ALL-…`) unlocks Pro. The key is checked on your device, and Pro stays unlocked in that browser until you click **Clear / Lock**.

## How the analysis works

1. **Stain separation:** each pixel is converted to a hematoxylin-style optical-density value, so purple/blue nuclei stand out from pink cytoplasm and the pale background.
2. **Segmentation:** Otsu thresholding on the smoothed optical density, morphological cleanup, and marker-controlled watershed with persistence filtering to separate touching nuclei without splitting irregular lobes.
3. **Cytoplasm territories:** tissue pixels (including pale eosin cytoplasm) are assigned to the nearest nucleus, which gives each cell's cytoplasm area.
4. **Morphometry per nucleus:**
   - **Nuclear-to-cytoplasmic (N:C) ratio**: nucleus area divided by its cytoplasm territory.
   - **Chromatin heterogeneity**: intensity entropy, coefficient of variation, and local texture inside the nucleus.
   - **Nuclear area and pleomorphism index**: area, enlargement versus the slide median, and the slide-level coefficient of variation of nuclear area.
   - **Circularity and boundary irregularity**: 4π·area/perimeter² from a traced contour, plus convexity deficit and a divider-method (fractal-like) roughness estimate.
   - **Mitotic figures**: compact, markedly darker nuclei with heterogeneous chromatin.
5. **Explainable scoring:** weighted feature contributions produce a per-nucleus atypia score (benign-appearing / atypical / suspicious) and a slide-level Atypia Risk Index, with a plain-English explanation of which features raised or lowered the score.

## Screenshots

| Benign epithelial (free tier) | Pleomorphic field with heatmap and radar (Pro) |
| --- | --- |
| ![Benign epithelial slide with segmentation contours and cell IDs](docs/screenshots/benign.png) | ![Pleomorphic field with atypia heatmap, bounding boxes, and cell inspector radar chart](docs/screenshots/pro-heatmap-inspector.png) |

| Severe nuclear atypia with inspector | Benign vs. atypical comparison |
| --- | --- |
| ![Severe nuclear atypia slide with a selected suspicious nucleus](docs/screenshots/severe.png) | ![Side-by-side comparison of benign and severe atypia slides](docs/screenshots/compare.png) |

| Mobile layout |
| --- |
| <img src="docs/screenshots/mobile.png" alt="CytoMorph Lab on a phone-sized screen" width="320"> |

## Stack and Project Structure

- `web/`: Zero-build plain HTML, CSS, Canvas, and ES-module JavaScript PWA with relative paths, `manifest.webmanifest`, offline `sw.js`, and `js/pro-gate.js` license unlock.
- `web/js/morphology.js`: Shared segmentation, morphometry, scoring, synthetic slide generator, and report exporters (no DOM dependency).
- `data/`: Canonical JSON (`slides.json`: 6 slide presets, feature definitions, reference ranges, scoring weights), synced to `web/data/` and `mobile/data/` via `npm run sync`.
- `api/`: Zero-dependency Node.js RESTful API (`/api/health`, `/api/slides`, `/api/slides/:id`, `/api/reference`, `POST /api/analyze`, `POST /api/score`) that also serves `/web`.
- `mobile/`: React Native (Expo) companion with Slides, Results, Cells, and Pro tabs, running the same engine on generated slides.
- `tests/`: Node built-in test runner suite covering segmentation accuracy, feature sanity, score separation between benign and atypical slides, reports, REST API, data sync, PWA/manifest checks, Pro license validation (synthetic test keys only), disclaimers, and credit rules.

## Running Locally

### 1. Web app and REST API
```bash
npm test
npm start
# Open http://localhost:3000
```

### 2. Analyze via the REST API
```bash
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"slideId":"severe-nuclear-atypia"}'

curl -X POST "http://localhost:3000/api/analyze?format=csv" \
  -H "Content-Type: application/json" \
  -d '{"slideId":"benign-epithelial"}'

curl -X POST http://localhost:3000/api/score \
  -H "Content-Type: application/json" \
  -d '{"ncRatio":0.8,"chromatinHeterogeneity":0.75,"circularity":0.6,"boundaryIrregularity":0.3,"enlargement":1.8}'
```

### 3. Sync canonical data
```bash
npm run sync
```

### 4. React Native (Expo) mobile app
```bash
cd mobile
npm install
npm start
```

## License

MIT License. Copyright (c) 2026 ClayFolks. See [LICENSE](LICENSE) for details.
