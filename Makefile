.PHONY: help install dev-fake dev-backend dev-frontend demo lint format test coverage test-e2e

PYTHON ?= python3
VENV := $(CURDIR)/backend/.venv
BIN := $(VENV)/bin

# In GitHub Codespaces the browser has a public address, which the forwarder may not pass on.
ifneq ($(and $(CODESPACE_NAME),$(GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN)),)
CODESPACE_ORIGIN := ,https://$(CODESPACE_NAME)-5173.$(GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN)
endif

# Local values only. A real installation takes its own from .env.
DEV_ENV := ENVIRONMENT=development \
	PAPERLESS_URL=http://localhost:8010 \
	SECRET_KEY=local-development-only-not-a-secret \
	ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173$(CODESPACE_ORIGIN)

help: ## List the targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

$(VENV): backend/pyproject.toml
	$(PYTHON) -m venv $(VENV)
	$(BIN)/pip install --quiet -e "backend[dev]"
	touch $(VENV)

install: $(VENV) ## Install backend and frontend dependencies
	cd frontend && npm ci

dev-fake: $(VENV) ## Fake Paperless-ngx on :8010 (demo/demo, reader/reader, mfa/mfa + 123456)
	cd backend && $(BIN)/python -m fake_paperless --port 8010

dev-backend: $(VENV) ## Gateway on :8000 with auto-reload
	cd backend && $(DEV_ENV) $(BIN)/uvicorn --factory app.main:create_app --reload --reload-dir app --port 8000

dev-frontend: ## Vite on :5173, proxies /api to :8000
	cd frontend && npm run dev -- --host 127.0.0.1

demo: $(VENV) ## The built client with the fake, as in production, on :8989 (run "npm run build:demo" in frontend/ first)
	@bash scripts/demo.sh run

lint: $(VENV) ## Everything CI checks without running tests
	cd backend && $(BIN)/ruff format --check . && $(BIN)/ruff check .
	cd frontend && npm run lint

format: $(VENV) ## Format the backend
	cd backend && $(BIN)/ruff format . && $(BIN)/ruff check --fix .

test: $(VENV) ## Backend and frontend tests
	cd backend && $(BIN)/python -m pytest -q
	cd frontend && npm run test:run

coverage: $(VENV) ## Both test suites again, with how much of the code they reach
	cd backend && $(BIN)/python -m pytest -q --cov
	cd frontend && npm run coverage

test-e2e: $(VENV) ## Build, then browser tests against the fake (once: npx playwright install chromium)
	cd frontend && npm run test:e2e
