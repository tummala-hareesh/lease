# 08 — B6 spikes: browser OCR and Ontario DL barcode: summary

Run 2026-12-13 (browser engines) and 2026-12-14 (Python cross-check, scoring). Synthetic fixtures only. Full method
and tables: `deep-dive.md`. Raw results: `spikes/ocr/results.json`, `spikes/pdf417/results.json`. Reproduce with
`spikes/ocr/run.sh` and `spikes/pdf417/run.sh`.

## Spike A: PP-OCRv5 on onnxruntime-web (ADR-003 a)
**Verdict: adopt.** On phone photos (the case that needs OCR) PP-OCRv5 roughly halves tesseract.js's error rate and
finds far more of the fields the signals need. The Python twin (RapidOCR, same ONNX files) gives nearly the same text,
so OCR parity at field-accuracy tolerance (ADR-007 7c) is realistic.

| Photos of IDs and documents (22) | PP-OCRv5 browser | RapidOCR Python | tesseract.js | ppu-paddle-ocr |
|---|---|---|---|---|
| Character error rate | **19 %** | 19 % | 44 % | 42 % |
| Key fields found verbatim | **86 %** | 86 % | 48 % | 44 % |
| MRZ lines exactly right | 46 % | 50 % | 33 % | 25 % |
| Median time per photo, desktop, 1 thread | 5.7 s | 3.3 s | 1.1 s | 3.6 s |
| Same, 4 threads (needs cross-origin isolation) | 3.4 s | — | — | — |
| Same, CPU slowed 4× (phone proxy) | 19.5 s | — | 1.6 s | — |

- **Cost:** 27.7 MB download (onnxruntime-web wasm + 12.7 MB of models), not the ≈15 MB ADR-003 assumed; about
  620 MB peak renderer memory. Load it only when the first photo or scan is added, and cache it.
- **Parity, browser vs Python:** mean text similarity 0.96, 90 % of lines identical, mean |ΔCER| 0.004 (max 0.054).
- **Use our own runner** (`spikes/ocr/ppocr.js`, mirrors RapidOCR step for step). The `ppu-paddle-ocr` wrapper scores
  no better than tesseract.
- **Risk for signals:** OCR gets only about half of MRZ lines exactly right, with either engine. A check-digit failure
  on an OCR'd MRZ is far more likely an OCR error than a forgery. D-MRZ-01/02 on OCR input therefore need MRZ-aware
  repair first (alphabet `A-Z0-9<`, O/0 and I/1 by position, check digits). Without repair they must **abstain** on
  OCR'd MRZ. They must not fire.

## Spike B: zxing-wasm for the Ontario DL PDF417 barcode (ADR-004 D-DL-02)
**Verdict: works; D-DL-02 stays in the catalogue** (observe mode first, like every new rule).

| 35 photos of DL backs (5 personas × 7 conditions) | zxing-wasm, browser | zxing-cpp, Python (no sweep) |
|---|---|---|
| Decoded exactly: clean, low-res, JPEG noise, blur | 20/20 | 20/20 |
| Decoded exactly: tilt, blur+tilt | **10/10** with the rotation sweep (0/10 without) | 0/10 |
| Decoded: "hard" (12° perspective, blur, 60 % size) | 0/5 | 0/5 |
| Misreads (wrong payload returned) | 0 | 0 |
| AAMVA fields (DL number, surname, DOB, expiry) match the persona | 30/30 | — |

- **Cost:** 0.96 MB download, about 160 ms to start; a tilted photo takes 1–3 s with the sweep (CPU slowed 4×).
- **The sweep is the trick:** zxing-cpp's PDF417 detector tolerates only about 2° of skew, so on a miss the image is
  retried rotated by ±2…±20°. **Python needs the same sweep** for parity (it decoded 20/35 without it).
- A blurred, steeply angled, low-resolution photo fails cleanly (no misread): ask for a clearer photo.

## What this changes
1. B11/B12 OCR: replace `@paddlejs-models/ocr` with the PP-OCRv5 runner, lazy-loaded, with tesseract.js as fallback
   when WebAssembly threads or memory are unavailable. Turn on cross-origin isolation only if it does not break the
   CDN scripts (jsPDF, pdf.js).
2. Stage 2 for photos: MRZ repair before D-MRZ-01/02; until it is in place, those rules abstain on OCR'd MRZ.
3. D-DL-02: port the zxing-wasm decode + rotation sweep and an AAMVA parser to `js/pipeline`, the same sweep in
   Python (zxing-cpp), then compare barcode ↔ front fields.
