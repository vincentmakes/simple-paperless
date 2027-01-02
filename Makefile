.PHONY: help install lock dev-fake dev-backend dev-frontend demo lint format test contract apple coverage test-e2e site site-serve

PYTHON ?= python3
VENV := $(CURDIR)/backend/.venv
BIN := $(VENV)/bin
SITE_VENV := $(CURDIR)/website/.venv
SITE_PYTHON := $(SITE_VENV)/bin/python

# In GitHub Codespaces the browser has a public address, which the forwarder may not pass on.
ifneq ($(and $(CODESPACE_NAME),$(GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN)),)
CODESPACE_ORIGIN := ,https://$(CODESPACE_NAME)-5173.$(GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN)
endif

# Local values only. A real installation takes its own from .env.
DEV_ENV := ENVIRONMENT=development \
	PAPERLESS_URL=http://localhost:8010 \
	SECRET_KEY=local-development-only-not-a-secret \
	ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173$(CODESPACE_ORIGIN) \
	SSO_PROVIDER_ID=fake-sso \
	SSO_CLIENT_SECRET=fake-sso-secret

# --universal: one file for every platform and for every Python from 3.11 (requires-python) on.
LOCK := uv pip compile --quiet --universal --python-version 3.11 --generate-hashes \
	--custom-compile-command "make lock" $(LOCK_ARGS)

help: ## List the targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  %-14s %s\n", $$1, $$2}'

# Only the dependencies: the app, the fake and the tests run from backend/, not from an installed
# package. Building one would fetch a setuptools that no lock pins.
$(VENV): backend/requirements-dev.txt
	$(PYTHON) -m venv $(VENV)
	$(BIN)/pip install --quiet --require-hashes -r backend/requirements-dev.txt
	touch $(VENV)

install: $(VENV) ## Install backend and frontend dependencies
	cd frontend && npm ci

# The versions in the files are kept where they still fit; LOCK_ARGS=--upgrade takes the newest
# ones. The runtime lock follows the dev lock, so that what is tested is what the image installs.
lock: ## Write the lockfiles of the backend and the website (LOCK_ARGS=--upgrade for newer versions)
	@command -v uv >/dev/null || { echo "'make lock' needs uv: https://docs.astral.sh/uv/" >&2; exit 1; }
	cd backend && $(LOCK) --extra dev --output-file requirements-dev.txt pyproject.toml
	cd backend && $(LOCK) --constraints requirements-dev.txt --output-file requirements.txt pyproject.toml
	cd website && $(LOCK) --output-file requirements.txt requirements.in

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

# The cases are not in the repository: the tests they are recorded from are.
contract: $(VENV) ## Record the API tests as cases for the gateway of the Apple app
	cd backend && $(BIN)/python -m pytest -q tests/api --contract-dir=$(CURDIR)/apple/contract/cases

# The Xcode project is made here and not committed. Everything else that it needs is in apple/project.yml.
apple: ## Build the client and write the Xcode project of the Apple app (on a Mac, needs XcodeGen)
	cd frontend && npm run build
	bash apple/scripts/write-version.sh
	@if command -v xcodegen >/dev/null; then \
		cd apple && xcodegen generate && \
		echo "Next: open apple/SimplePaperless.xcodeproj. To sign the app, copy apple/Local.xcconfig.example to apple/Local.xcconfig first and put in your team."; \
	else \
		echo "The Xcode project needs XcodeGen: run 'brew install xcodegen' on a Mac with Xcode 16 or later, then 'make apple' again." >&2; \
		exit 1; \
	fi

coverage: $(VENV) ## Both test suites again, with how much of the code they reach
	cd backend && $(BIN)/python -m pytest -q --cov
	cd frontend && npm run coverage

test-e2e: $(VENV) ## Build, then browser tests against the fake (once: npx playwright install chromium)
	cd frontend && npm run test:e2e

# An environment of its own: the website needs none of the gateway's packages.
$(SITE_VENV): website/requirements.txt
	$(PYTHON) -m venv $(SITE_VENV)
	$(SITE_PYTHON) -m pip install --quiet --require-hashes -r website/requirements.txt
	touch $(SITE_VENV)

site: $(SITE_VENV) ## Build and check the website and the documentation
	$(SITE_PYTHON) -m unittest discover -s website/tools -p 'test_*.py'
	PYTHON=$(SITE_PYTHON) bash website/build.sh
	$(SITE_PYTHON) website/tools/check_site.py website/_site

site-serve: ## Serve what "make site" built on :8080
	@test -d website/_site || { echo "Nothing is built yet: run 'make site' first" >&2; exit 1; }
	$(PYTHON) -m http.server 8080 --bind 127.0.0.1 --directory website/_site
