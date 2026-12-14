# LEASE one-click local tooling (ADR-003 "Local Python ecosystem"). Run from the repo root.
#   make bench          uv venv + pytest for selfhost/ (no Docker)
#   make selfhost       build + start the self-host API in Docker, wait for /health
#   make selfhost-down  stop it
#   make selfhost-smoke POST one persona to the running self-host, compare with its golden evidence file
#   make test           browser-app node tests + Python tests
#   make schema         regenerate schema/*.json from the Pydantic contract
#   make fixtures       regenerate the synthetic fixtures/ tree (deterministic, ADR-007)
#   make fixtures-check fail if the committed fixtures/ are not what the generator produces
#   make bench-report   metrics over the fixtures (classify accuracy; extract+normalize field accuracy, JS = Python)
#   make goldens        regenerate the golden evidence files (stage 8 snapshot + one per fixture folder); review the diff
#   make goldens-check  fail if the committed golden evidence files are not what the pipeline produces

UV       ?= uv
NODE     ?= node
COMPOSE  ?= docker compose -f selfhost/docker-compose.yml
URL      ?= http://localhost:8000
# After `uv sync`, call the venv directly (works even where a sandboxed uv cannot write to stdout).
VENV_BIN := .venv/bin

.PHONY: bench bench-report selfhost selfhost-down selfhost-smoke test schema fixtures fixtures-check goldens goldens-check

bench:
	cd selfhost && $(UV) sync && $(VENV_BIN)/pytest -q

bench-report:
	cd selfhost && $(UV) sync -q && $(VENV_BIN)/python scripts/bench_report.py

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

selfhost-down:
	$(COMPOSE) down

# Plain python3 (stdlib only): runs on the CI host against the container, no venv needed.
selfhost-smoke:
	python3 selfhost/scripts/smoke_evidence.py --url $(URL)

test:
	$(NODE) --test tests/*.test.js
	$(MAKE) bench

schema:
	cd selfhost && $(UV) sync -q && $(VENV_BIN)/python scripts/export_schema.py

fixtures:
	cd selfhost && $(UV) sync -q && $(VENV_BIN)/python -m lease_pipeline.fixtures_gen

fixtures-check:
	cd selfhost && $(UV) sync -q && $(VENV_BIN)/python -m lease_pipeline.fixtures_gen --check

goldens:
	cd selfhost && $(UV) sync -q && $(VENV_BIN)/python -m lease_pipeline.goldens

goldens-check:
	cd selfhost && $(UV) sync -q && $(VENV_BIN)/python -m lease_pipeline.goldens --check
