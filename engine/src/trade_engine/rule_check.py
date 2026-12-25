"""Reads a rule's code, without running it, for anything a rule may not use.

A rule may only use the parts of Python and of the engine listed here. That keeps out providers,
simulators, files and the internet, and anything that could give another answer next time, such as
the clock or a random number. It catches mistakes. It can't stop code written to get around it, so
only run rules you wrote or have read.
"""

import ast
from collections.abc import Iterator

ENGINE = "trade_engine"
ENGINE_PARTS = frozenset({"instruments", "levels", "market_hours", "rule"})
PYTHON_PARTS = frozenset(
    {
        "abc",
        "bisect",
        "collections",
        "dataclasses",
        "datetime",
        "decimal",
        "enum",
        "fractions",
        "functools",
        "heapq",
        "itertools",
        "math",
        "operator",
        "statistics",
        "typing",
        "zoneinfo",
    }
)
# These reach outside the rule, or give a different answer each time Python starts.
_CALLS = frozenset(
    {"__import__", "breakpoint", "compile", "eval", "exec", "getcontext", "globals", "hash", "id"}
    | {"input", "open", "setcontext"}
)
_CLOCKS = frozenset({"now", "today", "utcnow"})


def problems(code: ast.Module) -> list[str]:
    """What the rule may not use, each with its line. Empty when it's fine."""
    return [f"line {line}: {problem}" for line, problem in sorted(set(_problems(code)))]


def _problems(code: ast.Module) -> Iterator[tuple[int, str]]:
    for node in ast.walk(code):
        match node:
            case ast.Import(names=names):
                for name in names:
                    if name.name.partition(".")[0] == ENGINE:
                        yield node.lineno, f"write `from {ENGINE}.rule import ...` instead"
                    elif not _is_python_part(name.name):
                        yield node.lineno, _not_allowed(name.name)
            case ast.ImportFrom(module=module, level=level):
                if level or module is None:
                    yield node.lineno, "a rule has to be in one file, so it can't use another"
                elif not (_is_python_part(module) or _is_engine_part(module)):
                    yield node.lineno, _not_allowed(module)
            case ast.Call(func=ast.Name(id=name)) if name in _CALLS:
                yield node.lineno, f"a rule can't use {name}()"
            case ast.Call(func=ast.Attribute(attr=name)) if name in _CLOCKS:
                yield node.lineno, f"a rule can't use {name}(). The time is in minute.known_at"
            case ast.Call(func=ast.Attribute(attr="getcontext" | "setcontext" as name)):
                yield node.lineno, f"a rule can't use {name}()"
            case _:
                pass


def _is_python_part(module: str) -> bool:
    return module.partition(".")[0] in PYTHON_PARTS


def _is_engine_part(module: str) -> bool:
    engine, _, part = module.partition(".")
    return engine == ENGINE and part in ENGINE_PARTS


def _not_allowed(module: str) -> str:
    return f"a rule can't use {module}"
