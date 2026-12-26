.PHONY: setup check check-costs format engine up down migrate download download-options check-prices check-options rebuild live live-sign-in news news-test groups groups-out delete-source backup restore check-rule simulate simulate-position simulate-swap results result web-check

# Settings come from .env where there is one, and from the environment on GitHub.
RUN = uv run --locked $(if $(wildcard .env),--env-file ../.env)
# `SOURCE=name` after some commands uses that price source once, whatever .env says.
PICKED = $(if $(SOURCE),--source "$(SOURCE)")
# For the pool simulations.
POOLED = $(if $(POOL),--pool "$(POOL)") $(if $(DOLLARS),--dollars $(DOLLARS))

setup: ## Install the engine and its tools
	cd engine && uv sync --locked --group simulator

check: ## Everything the engine check runs on a pull request. Needs `make up` first
	cd engine && $(RUN) ruff check . && $(RUN) ruff format --check . && $(RUN) --group simulator mypy && $(RUN) --group simulator pytest

format: ## Tidy the engine code
	cd engine && $(RUN) ruff check --fix . && $(RUN) ruff format .

engine: ## Check the settings and show the mode and price source
	cd engine && $(RUN) python -m trade_engine

up: ## Start the local database
	docker compose up -d --wait

down: ## Stop the local database, keeping its data
	docker compose down

migrate: ## Bring the tables up to date, in every database .env has settings for
	cd engine && $(RUN) alembic upgrade head

download: ## Download past prices from the chosen source, or carry on where it stopped
	@cd engine && $(RUN) python -m trade_engine download $(PICKED)

download-options: ## The same for options, after the share prices
	@cd engine && $(RUN) python -m trade_engine download-options

check-prices: ## List every gap and odd price in what's stored, apart from options
	@cd engine && $(RUN) python -m trade_engine check-prices $(PICKED)

check-options: ## The same for options, held up against their share's prices
	@cd engine && $(RUN) python -m trade_engine check-options

check-costs: ## Check your fee settings, and show what example trades would cost
	@cd engine && $(RUN) python -m trade_engine check-costs

rebuild: ## Make the price table again from the original downloads
	cd engine && $(RUN) python -m trade_engine rebuild

live: ## Show prices as they change, without storing them: make live NAMES="SPY QQQ"
	@cd engine && $(RUN) python -m trade_engine live $(or $(NAMES),QQQ SPY)

live-sign-in: ## Approve reading live prices, in a browser
	@cd engine && $(RUN) python -m trade_engine live-sign-in

news: ## Collect official news and send alerts, until stopped
	@cd engine && $(RUN) python -m trade_engine news

news-test: ## Send a test alert, or say what's left to set up
	@cd engine && $(RUN) python -m trade_engine news-test

groups: ## Sign in to read your Telegram groups, and pick which to show
	@cd engine && $(RUN) python -m trade_engine groups

groups-out: ## End that sign-in and forget it
	@cd engine && $(RUN) python -m trade_engine groups-out

delete-source: ## Delete everything from one source, after asking: make delete-source SOURCE=name
	@test -n "$(SOURCE)" || { echo "Name the source: make delete-source SOURCE=name"; exit 1; }
	@cd engine && $(RUN) python -m trade_engine delete-source "$(SOURCE)"

backup: ## Back up the databases, originals and private folder, and keep the last seven
	@cd engine && $(RUN) python -m trade_engine backup

restore: ## Put a backup into an empty setup: make restore, or make restore BACKUP=file-name
	@cd engine && $(RUN) python -m trade_engine restore $(if $(BACKUP),"$(BACKUP)")

check-rule: ## See if a trading rule can be used: make check-rule RULE=name
	@test -n "$(RULE)" || { echo "Name the rule: make check-rule RULE=example"; exit 1; }
	@cd engine && $(RUN) python -m trade_engine check-rule "$(RULE)"

simulate: ## Test a trading rule on the stored prices: make simulate RULE=name, and FINAL=yes for the final check
	@test -n "$(RULE)" || { echo "Name the rule: make simulate RULE=example"; exit 1; }
	@docker compose run --rm --build simulator simulate "$(RULE)" $(if $(FINAL),--final) $(PICKED)

simulate-position: ## See what money in a pool would have made: POOL=ETH/USDC DOLLARS=1000 FROM=2026-12-01 TO=2026-12-24
	@cd engine && $(RUN) python -m trade_engine simulate-position $(POOLED) $(if $(FROM),--from "$(FROM)") $(if $(TO),--to "$(TO)")

simulate-swap: ## See what a swap would have cost: POOL=ETH/USDC DOLLARS=1000 AT=2026-12-24, and SELL=yes to sell
	@cd engine && $(RUN) python -m trade_engine simulate-swap $(POOLED) $(if $(AT),--at "$(AT)") $(if $(SELL),--sell)

results: ## List saved results to compare: make results, or make results RULE=name
	@cd engine && $(RUN) python -m trade_engine results $(if $(RULE),"$(RULE)")

result: ## Check one saved result: make result NUMBER=1, and TRADES=yes for every trade
	@test -n "$(NUMBER)" || { echo "Give its number: make result NUMBER=1"; exit 1; }
	@cd engine && $(RUN) python -m trade_engine result "$(NUMBER)" $(if $(TRADES),--trades)

web-check: ## The app's own checks
	cd web && npm run lint && npm run typecheck && npm run test:unit
