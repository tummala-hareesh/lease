# LEASE one-click local tooling (ADR-003 "Local Python ecosystem"). Run from the repo root.
#   make bench          uv venv + pytest for selfhost/ (no Docker)
#   make selfhost       build + start the self-host API in Docker, wait for /health
#   make fraud-check    the same with OCRia-nano reading photos (weights pulled under their own licence)
#   make selfhost-down  stop it
#   make selfhost-smoke POST one persona to the running self-host, compare with its golden evidence file
#   make test           browser-app node tests + Python tests
#   make schema         regenerate schema/*.json from the Pydantic contract
#   make fixtures       regenerate the synthetic fixtures/ tree (deterministic, ADR-007)
#   make fixtures-check fail if the committed fixtures/ are not what the generator produces
#   make bench-report   metrics over the fixtures (classify accuracy; extract+normalize field accuracy, JS = Python)
#   make goldens        regenerate the golden evidence files (stage 8 snapshot + one per fixture folder); review the diff
#   make goldens-check  fail if the committed golden evidence files are not what the pipeline produces
#   make ocr-fixtures   OCR every fixture photo with RapidOCR (uv extra `ocr` + pinned models) -> fixtures/**/ocr/*.json
#                       (engine output the goldens read; rerun only when a photo, the models or RapidOCR change)
#   make e2e            browser smoke test (Playwright, Chromium): the app served as static files, p01 uploaded end to
#                       end, a tamper variant, data saved before B11. Skipped with a message if Chromium cannot start.

UV       ?= uv
NODE     ?= node
COMPOSE  ?= docker compose -f selfhost/docker-compose.yml
URL      ?= http://localhost:8000
# After `uv sync`, call the venv directly (works even where a sandboxed uv cannot write to stdout).
VENV_BIN := .venv/bin

.PHONY: fraud-check barcode-fixtures ocr-fixtures bench bench-report selfhost selfhost-down selfhost-smoke test schema fixtures fixtures-check goldens goldens-check e2e

bench:
	cd selfhost && $(UV) sync --inexact && $(VENV_BIN)/pytest -q

barcode-fixtures:
	cd selfhost && $(UV) sync -q --inexact --extra barcode && $(VENV_BIN)/python -m lease_pipeline.fixtures_gen.barcodes

ocr-fixtures:
	cd selfhost && $(UV) sync -q --inexact --extra ocr && $(VENV_BIN)/python -m lease_pipeline.ocr --fetch && \
	  $(VENV_BIN)/python -m lease_pipeline.fixtures_gen.ocr_layers

bench-report:
	cd selfhost && $(UV) sync -q --inexact && $(VENV_BIN)/python scripts/bench_report.py

selfhost:
	$(COMPOSE) up --build -d
	@echo "Waiting for $(URL)/health ..."
	@for i in $$(seq 1 60); do \
	  if curl -fsS $(URL)/health >/dev/null 2>&1; then \
	    curl -fsS $(URL)/health; echo; \
	    echo "LEASE self-host is up: $(URL)/docs"; exit 0; \
	  fi; sleep 2; \
	done; \
	echo "LEASE self-host did not become healthy in 120 s; logs:"; $(COMPOSE) logs --tail=50; exit 1

# The same server with OCRia-nano reading the photos (its weights are pulled at build time, under their own licence).
fraud-check:
	LEASE_OCR_ENGINE=ocria-nano $(MAKE) selfhost

selfhost-down:
	$(COMPOSE) down

# Plain python3 (stdlib only): runs on the CI host against the container, no venv needed.
selfhost-smoke:
	python3 selfhost/scripts/smoke_evidence.py --url $(URL)

test:
	$(NODE) --test tests/*.test.js
	python3 -m unittest discover -s scripts -q
	$(MAKE) bench

schema:
	cd selfhost && $(UV) sync -q --inexact && $(VENV_BIN)/python scripts/export_schema.py

fixtures:
	cd selfhost && $(UV) sync -q --inexact && $(VENV_BIN)/python -m lease_pipeline.fixtures_gen

fixtures-check:
	cd selfhost && $(UV) sync -q --inexact && $(VENV_BIN)/python -m lease_pipeline.fixtures_gen --check

goldens:
	cd selfhost && $(UV) sync -q --inexact && $(VENV_BIN)/python -m lease_pipeline.goldens

goldens-check:
	cd selfhost && $(UV) sync -q --inexact && $(VENV_BIN)/python -m lease_pipeline.goldens --check

# npm ci needs the registry once; the Chromium install may fail offline: then the test skips and says so
# (tests/e2e/global-setup.js). CI installs the browser in its own step and sets LEASE_E2E_REQUIRE_BROWSER=1.
e2e:
	cd tests/e2e && npm ci --no-audit --no-fund --omit=optional
	cd tests/e2e && (npx playwright install chromium || echo "LEASE e2e: could not install Chromium; the browser smoke test will be skipped.")
	cd tests/e2e && npx playwright test
