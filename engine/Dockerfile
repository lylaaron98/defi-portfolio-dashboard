# The engine with its simulator, for `make simulate`. It holds no settings, rules or prices.
FROM python:3.13-slim
RUN pip install --no-cache-dir uv==0.14.0
WORKDIR /app/engine
ENV UV_COMPILE_BYTECODE=1 UV_NO_CACHE=1 PYTHONDONTWRITEBYTECODE=1
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-default-groups --group simulator --no-install-project
COPY src src
COPY private-example private-example
RUN uv sync --locked --no-default-groups --group simulator
USER nobody
ENTRYPOINT ["/app/engine/.venv/bin/python", "-m", "trade_engine"]
