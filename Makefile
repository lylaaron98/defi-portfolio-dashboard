.PHONY: setup check format engine up down migrate web-check

# Settings come from .env where there is one, and from the environment on GitHub.
RUN = uv run --locked $(if $(wildcard .env),--env-file ../.env)

setup: ## Install the engine and its tools
	cd engine && uv sync --locked

check: ## Everything the engine check runs on a pull request. Needs `make up` first
	cd engine && $(RUN) ruff check . && $(RUN) ruff format --check . && $(RUN) mypy && $(RUN) pytest

format: ## Tidy the engine code
	cd engine && $(RUN) ruff check --fix . && $(RUN) ruff format .

engine: ## Check the settings and show the mode
	cd engine && $(RUN) python -m trade_engine

up: ## Start the local database
	docker compose up -d --wait

down: ## Stop the local database, keeping its data
	docker compose down

migrate: ## Bring the tables up to date, in the hosted database if .env has one
	cd engine && $(RUN) alembic upgrade head

web-check: ## The app's own checks
	cd web && npm run lint && npm run typecheck && npm run test:unit
