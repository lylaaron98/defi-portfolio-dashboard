.PHONY: setup check format engine up down web-check

setup: ## Install the engine and its tools
	cd engine && uv sync --locked

check: ## Everything the engine check runs on a pull request
	cd engine && uv run --locked ruff check . && uv run --locked ruff format --check . && uv run --locked mypy && uv run --locked pytest

format: ## Tidy the engine code
	cd engine && uv run --locked ruff check --fix . && uv run --locked ruff format .

engine: ## Check the settings and show the mode
	cd engine && uv run --locked python -m trade_engine

up: ## Start the local database
	docker compose up -d --wait

down: ## Stop the local database, keeping its data
	docker compose down

web-check: ## The app's own checks
	cd web && npm run lint && npm run typecheck && npm run test:unit
