# Juno — orchestration for the full observability stack + both sample agents.
#
# Quick start:
#   cp .env.example .env
#   make up
#   make run-python   # or make run-ts
# Then open Grafana at http://localhost:3000 (dashboard "Juno Agent Observability").

.DEFAULT_GOAL := help

COMPOSE ?= docker compose
PY_DIR  := agents/python
TS_DIR  := agents/typescript

.PHONY: help up down logs ps run-python run-ts install-python install-ts \
        test test-python test-ts lint clean

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

up: ## Start the full stack (detached)
	$(COMPOSE) up -d

down: ## Stop the stack
	$(COMPOSE) down

logs: ## Tail stack logs
	$(COMPOSE) logs -f

ps: ## Show stack status
	$(COMPOSE) ps

install-python: ## Install the Python agent (editable + dev deps)
	cd $(PY_DIR) && python -m pip install -e ".[dev]"

install-ts: ## Install the TypeScript agent deps
	cd $(TS_DIR) && npm install

run-python: ## Run the Python sample agent against the collector
	@set -a; [ -f .env ] && . ./.env; set +a; \
		cd $(PY_DIR) && python -m juno_agent.main

run-ts: ## Run the TypeScript sample agent against the collector
	@set -a; [ -f .env ] && . ./.env; set +a; \
		cd $(TS_DIR) && npm run dev

test: test-python test-ts ## Run both detector test suites

test-python: ## Run the Python pytest suite
	cd $(PY_DIR) && python -m pytest -q

test-ts: ## Run the TypeScript vitest suite
	cd $(TS_DIR) && npm test

lint: ## Best-effort lint (ruff for py, tsc --noEmit for ts) if available
	-cd $(PY_DIR) && python -m ruff check . 2>/dev/null || echo "ruff not installed, skipping"
	-cd $(TS_DIR) && npx tsc --noEmit 2>/dev/null || echo "tsc not available, skipping"

clean: ## Stop the stack AND remove volumes
	$(COMPOSE) down -v
