# LEASE self-host (optional Python backend)

The browser app runs everything on the device by default. This folder is the **optional** self-hosted
pipeline and API for people who want to run it on their own machine (ADR-001). It never phones home, and
Docker publishes it on `127.0.0.1` only.

*Automated signals for review. Not a determination of authenticity.* The service shows evidence and
signals; the landlord decides.

## One click

From the repo root (or the VS Code **Run Task** menu: "LEASE: bench", "LEASE: start self-host",
"LEASE: stop self-host", "LEASE: all tests"):

| Command | What it does | Needs |
|---|---|---|
| `make bench` | `uv sync` and run the Python tests | [uv](https://docs.astral.sh/uv/) |
| `make selfhost` | Build and start the API in Docker, wait for `/health`, then print http://localhost:8000/docs | Docker with Compose v2 |
| `make selfhost-down` | Stop it | Docker |
| `make selfhost-smoke` | POST one persona to the running server and compare the answer with its golden evidence file | python3 |
| `make test` | `node --test tests/*.test.js` plus `make bench` | Node 18+, uv |
| `make schema` | Regenerate `schema/*.json` from the Pydantic contract | uv |
| `make fixtures` | Regenerate the synthetic `fixtures/` tree (6 personas + variants, deterministic) | uv |
| `make fixtures-check` | Fail if the committed `fixtures/` differ from a fresh render | uv |
| `make goldens` | Regenerate the golden evidence files in `tests/parity/` (stage 8 snapshot + one per fixture folder); review the diff | uv |
| `make goldens-check` | Fail if the committed golden evidence files differ from what the pipeline produces | uv |

`GET /health` returns `{status, rulesetVersion, stageVersions}`. The partner API from research 07 is under `/v1`
(demo keys `lk_test_org_a`, `lk_test_org_b`, `lk_test_readonly_a`; in-memory store).

## Use it from the browser app (B12)

In LEASE, **Settings > Self-host server**: tick *Use my self-host server*, enter the address (e.g.
`http://localhost:8000`) and press **Test connection** (it calls `GET /health` and shows the server's ruleset next to
the app's). Off by default; the setting is saved with the other settings and so is in your backups. With it off, or
with an invalid address, nothing is sent anywhere.

When it is on, each document the landlord adds to a screening is sent to `POST /v1/documents/read` (stages 0-3: admit,
classify, extract, normalize) and the screening keeps only the returned Document and Fields; stages 4-8 (the checks and
the evidence file) still run in the browser, which gives the same result as Python (`tests/parity`). If the server
cannot read the file (not running, wrong token, not allowed for this site), the browser reads it itself and says so on
the document card. `selfhost/tests/test_read_endpoint.py`: reading every fixture file through the endpoint and then
evaluating gives each folder's golden evidence file.

| `POST /v1/documents/read` part | Content |
|---|---|
| `request` (text field, JSON) | `consent` (required, as below) and `document`: `{id, name?, type?}` (`type` = the type the landlord gave the file; it wins over the classifier). Unknown keys are refused. |
| `file` (exactly one) | The document. |

Answers: `200` with `{document, fields}` (contract JSON) or `{refused}` (stage 0 or the consent re-check refused the
file); `401`, `411`, `413` (over 21 MB), `415`, `422` (`validation-error`, or `invalid-document` for an unknown type).

`POST /v1/evidence-file` runs stages 0-8 (`lease_pipeline.pipeline.run`) on one application's files and returns the
sealed evidence file, the same JSON `js/pipeline/run.js` gives in the browser. Client: `js/selfhost-client.js`.

| Part (`multipart/form-data`) | Content |
|---|---|
| `request` (text field, JSON) | `consent` (required: purposes `identity`, `credit`, `references`, `income`, `employment`, `public`; none = every file refused unread), `documents` (one `{id, name?, type?}` per file part, same order; `type` = the type the landlord gave the file, it wins over the classifier; omitted: `doc1`, `doc2`, ... and the part's file name), `policy` (unit policy, `{version, requiredDocs}`), `header` (`{ref, applicant, unit}`), `now` (UTC, `2026-04-15T12:00:00.000Z`; default: server time), `auditLog` (your log, to chain this run's events onto). Unknown keys are refused. |
| `files` (one part per file) | The files, in the order the landlord added them. |

Answers: `200` the evidence file; errors are RFC 9457 problem details: `401` token missing or wrong, `411` no
Content-Length, `413` more than 100 MB, `415` not multipart, `422` invalid `request`, `documents` not matching the
files, more than 30 files, or an application the pipeline refuses (duplicate id, unknown document type or policy
type). A file stage 0 will not read (no consent, over 20 MB or 30 pages, not PDF/JPEG/PNG, encrypted...) is listed
under `refused` in the evidence file, not an error.

Nothing is kept: the bytes are read into memory (never spooled to a temp file), run and dropped with the request; no
store, no log line with content.

| Environment | Default | Meaning |
|---|---|---|
| `LEASE_SELFHOST_TOKEN` | unset (open) | Require `Authorization: Bearer <token>` on `/v1/evidence-file` and `/v1/documents/read`. Set it before exposing the server beyond `127.0.0.1`, and enter the same token in the app's Settings. `/health` stays open. |
| `LEASE_ALLOWED_ORIGINS` | the public app (`https://lease-ontario.vercel.app`, and its old address `https://tenant-screening-rose.vercel.app` during the switch) and `http://localhost` / `http://127.0.0.1` on any port | Comma-separated browser origins allowed by CORS. Set it to the address you open LEASE from if you host the app yourself. Replaces the default; a wildcard is refused. |

Browsers block plain `http://` servers from an `https://` page unless the server is on this computer (`localhost`), so
a server on another machine needs `https://`. A public page calling `localhost` may trigger the browser's local-network
permission prompt: allow it.

Photos are read with OCR (B6b): RapidOCR 3.10.1 with the PP-OCRv5 models, the same model files the browser uses
(`lease_pipeline/ocr.py`, sha256-pinned). The Docker image includes them (downloaded and checked at build time). For a
smaller image without OCR, where photos abstain as before: `LEASE_EXTRAS=barcode docker compose -f
selfhost/docker-compose.yml build`. Locally: `cd selfhost && uv sync --extra ocr && .venv/bin/python -m
lease_pipeline.ocr --fetch` (models go to `~/.cache/lease/ocr`, or `$LEASE_OCR_MODELS`); `LEASE_OCR=off` turns OCR off.
OCR output differs slightly between machines, so `make selfhost-smoke` compares photo values within a tolerance
(`scripts/smoke_evidence.py`), and everything else exactly.

The back of a driver's licence is read from its PDF417 barcode (B6d): zxing-cpp 3.2.2 (`lease_pipeline/barcode.py`, the
`barcode` extra, in the Docker image), with a rotation sweep for tilted photos. `LEASE_BARCODE=off` turns it off; without
it, a licence back gives only its OCR'd text and D-DL-02 abstains.

## Layout

```
lease_pipeline/
  contract/   Pydantic v2 models (ADR-002): Document, Field, Comparison, Evidence, Signal, Assessment
  stages/     the nine stages, admit ... report; each has STAGE_VERSION and a pure run()
  pipeline.py run(files, *, consent, policy, now) -> evidence file: stages 0-8 end to end (= js/pipeline/run.js)
  audit.py    hash-chained audit log, same entries and hashes as js/audit.js (ADR-006 6a)
  goldens.py  `make goldens`: tests/parity/report-case.json and tests/parity/evidence/*.json
  rules/      RULESET_VERSION (ON-2026.12) and rules, starting with D-MRZ-01 (MRZ check digits)
api/          FastAPI app (grown from docs/research/07-fastapi-integration-api/reference-service);
              routers/evidence.py = POST /v1/evidence-file and /v1/documents/read, cors.py = allowed browser origins
scripts/      export_schema.py -> ../schema/ (JSON Schema draft 2020-12, one file per model + index.json);
              smoke_evidence.py: `make selfhost-smoke` (stdlib only)
tests/        pytest: API compliance (ADR-005), contract, stages, rules, schema freshness, tooling
```

## Rules the code enforces

- The contract has no outcome, decision, approve/reject, fee, deposit, score, ratio, threshold,
  rent-to-income or SIN field (`tests/test_contract_compliance.py`). Unknown fields are rejected.
- SINs are removed at normalization, by field name and by value shape (`stages/normalize.py`).
- Passed and abstained signals carry 0 points, and every signal carries a question for the applicant.
- A user correction keeps `originalValue`.
- `schema/` must match the models. If `tests/test_schema_export.py` says it is stale, run `make schema` and commit.
- `fixtures/` must match the generator (`lease_pipeline/fixtures_gen`). If `make fixtures-check` fails, run
  `make fixtures` and commit. Everything in it is synthetic; IDs carry "SPECIMEN – SYNTHETIC TEST DOCUMENT".
- The golden evidence files (`tests/parity/evidence/`, one per fixture folder) must match the pipeline, and
  `js/pipeline/run.js` must give the same JSON (`tests/test_pipeline_parity.py`). When a stage changes on purpose
  (e.g. stage 6 cross-document signals lands), run `make goldens`, review the diff and commit.
- Dependencies use permissive licences only. No AGPL/GPL components such as PyMuPDF (`tests/test_tooling.py`).
