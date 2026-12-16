# OCR models (B6b)

Served by this site to the browser photo reader (`js/pipeline/ocr.js`); the self-host downloads the same files
(`selfhost/lease_pipeline/ocr.py`, `make ocr-fixtures`, the Docker image). Both check the sha256 below before use.

| File | Role | sha256 |
|---|---|---|
| `ch_PP-OCRv5_det_mobile.onnx` | text detection (DBNet), PP-OCRv5 mobile | `4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae` |
| `latin_PP-OCRv5_rec_mobile.onnx` | text recognition (SVTR/CTC), Latin script incl. French accents | `b20bd37c168a570f583afbc8cd7925603890efbcdc000a59e22c269d160b5f5a` |
| `latin_PP-OCRv5_rec_mobile.dict.txt` | the rec model's character list (its ONNX metadata key `character`) | `3c0a8a79b612653c25f765271714f71281e4e955962c153e272b7b8c1d2b13ff` |

Source: RapidOCR v3.10.0 model release (ModelScope `RapidAI/RapidOCR`), ONNX conversions of PaddleOCR PP-OCRv5.
Licence: Apache-2.0 (PaddleOCR weights; RapidOCR conversion). Research: spike 08 (measured OCR results; notes kept outside the repo, code in `spikes/`).
