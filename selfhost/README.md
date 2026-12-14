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
| `make test` | `node --test tests/*.test.js` plus `make bench` | Node 18+, uv |
| `make schema` | Regenerate `schema/*.json` from the Pydantic contract | uv |
| `make fixtures` | Regenerate the synthetic `fixtures/` tree (6 personas + variants, deterministic) | uv |
| `make fixtures-check` | Fail if the committed `fixtures/` differ from a fresh render | uv |
| `make goldens` | Regenerate the golden evidence files in `tests/parity/` (stage 8 snapshot + one per fixture folder); review the diff | uv |
| `make goldens-check` | Fail if the committed golden evidence files differ from what the pipeline produces | uv |

`GET /health` returns `{status, rulesetVersion, stageVersions}`. The partner API from research 07 is under `/v1`
(demo keys `lk_test_org_a`, `lk_test_org_b`, `lk_test_readonly_a`; in-memory store).

OCR models are optional so the default image builds fast. To include RapidOCR + onnxruntime:
`docker compose -f selfhost/docker-compose.yml build --build-arg EXTRAS=barcode,ocr`, or locally
`cd selfhost && uv sync --extra ocr`.

## Layout

```
lease_pipeline/
  contract/   Pydantic v2 models (ADR-002): Document, Field, Comparison, Evidence, Signal, Assessment
  stages/     the nine stages, admit ... report; each has STAGE_VERSION and a pure run()
  pipeline.py run(files, *, consent, policy, now) -> evidence file: stages 0-8 end to end (= js/pipeline/run.js)
  audit.py    hash-chained audit log, same entries and hashes as js/audit.js (ADR-006 6a)
  goldens.py  `make goldens`: tests/parity/report-case.json and tests/parity/evidence/*.json
  rules/      RULESET_VERSION (ON-2026.12) and rules, starting with D-MRZ-01 (MRZ check digits)
api/          FastAPI app (grown from docs/research/07-fastapi-integration-api/reference-service)
scripts/      export_schema.py -> ../schema/ (JSON Schema draft 2020-12, one file per model + index.json)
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
