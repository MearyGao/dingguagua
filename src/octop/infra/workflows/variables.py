"""Restricted lookups and branch rules over workflow JSON values."""

import json
import re
from collections.abc import Iterator, Mapping, Sequence
from enum import Enum
from typing import Any

from octop.infra.workflows.models import Rule, WorkflowEdge

_SEGMENT = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_-]*")
_PROMPT_SLOT = re.compile(r"{{\s*([^{}]*?)\s*}}")


class WorkflowReferenceError(ValueError):
    """A variable path is malformed or has no value in this execution."""


class _Missing(Enum):
    VALUE = 0


MISSING = _Missing.VALUE


def split_path(path: str) -> list[str]:
    """Split a dotted path. The segments can only select JSON keys or array indices."""
    parts = path.split(".")
    if len(path) > 1000 or not all(_SEGMENT.fullmatch(part) for part in parts):
        raise WorkflowReferenceError("Invalid variable path")
    return parts


def reference_parts(path: str) -> list[str]:
    """Check the supported workflow roots and the public node output namespace."""
    parts = split_path(path)
    if parts[0] in {"input", "system"}:
        return parts
    if parts[0] == "nodes" and len(parts) >= 3 and parts[2] == "output":
        return parts
    raise WorkflowReferenceError("Use an input, system, or node output reference")


def lookup_value(path: str, value: Any) -> Any:
    """Read a dotted path in a JSON value, retaining a distinct missing value."""
    for part in split_path(path):
        if isinstance(value, dict):
            value = value.get(part, MISSING)
        elif isinstance(value, list) and part.isdigit() and int(part) < len(value):
            value = value[int(part)]
        else:
            return MISSING
    return value


def resolve_path(path: str, context: Mapping[str, Any]) -> Any:
    reference_parts(path)
    return lookup_value(path, dict(context))


def iter_references(value: Any) -> Iterator[str]:
    """Find mapping references without interpreting plain literals as expressions."""
    if isinstance(value, dict):
        if "$ref" in value:
            ref = value["$ref"]
            if set(value) != {"$ref"} or not isinstance(ref, str):
                raise WorkflowReferenceError("A reference must contain exactly one $ref path")
            yield ref
            return
        for child in value.values():
            yield from iter_references(child)
    elif isinstance(value, list):
        for child in value:
            yield from iter_references(child)


def _required_value(path: str, context: Mapping[str, Any]) -> Any:
    value = resolve_path(path, context)
    if value is MISSING:
        raise WorkflowReferenceError(f"Variable is missing: {path}")
    return value


def resolve_mapping(value: Any, context: Mapping[str, Any]) -> Any:
    """Replace explicit references in arbitrarily nested JSON parameters."""
    if isinstance(value, dict):
        if "$ref" in value:
            return _required_value(next(iter_references(value)), context)
        return {key: resolve_mapping(child, context) for key, child in value.items()}
    if isinstance(value, list):
        return [resolve_mapping(child, context) for child in value]
    return value


def prompt_references(prompt: str) -> Iterator[str]:
    for match in _PROMPT_SLOT.finditer(prompt):
        yield match[1]


def render_prompt(prompt: str, context: Mapping[str, Any]) -> str:
    def substitute(match: re.Match[str]) -> str:
        value = _required_value(match[1], context)
        return value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)

    return _PROMPT_SLOT.sub(substitute, prompt)


def _number(value: Any) -> bool:
    return type(value) in (int, float)


def json_equal(left: Any, right: Any) -> bool:
    if _number(left) and _number(right):
        return bool(left == right)
    if type(left) is not type(right):
        return False
    if isinstance(left, list):
        return len(left) == len(right) and all(
            json_equal(a, b) for a, b in zip(left, right, strict=True)
        )
    if isinstance(left, dict):
        return left.keys() == right.keys() and all(
            json_equal(left[key], right[key]) for key in left
        )
    return bool(left == right)


def evaluate_rule(rule: Rule, context: Mapping[str, Any]) -> bool:
    value = resolve_path(rule.path, context)
    operator = rule.operator
    if operator == "exists":
        return value is not MISSING
    if value is MISSING:
        return False
    if operator in {"empty", "not_empty"}:
        empty = value is None or isinstance(value, (str, list, dict)) and len(value) == 0
        return empty if operator == "empty" else not empty
    expected = resolve_mapping(rule.value, context)
    if operator == "eq":
        return json_equal(value, expected)
    if operator == "ne":
        return not json_equal(value, expected)
    if operator == "contains":
        if isinstance(value, list):
            return any(json_equal(item, expected) for item in value)
        return isinstance(value, (str, dict)) and isinstance(expected, str) and expected in value
    if not (
        _number(value) and _number(expected) or isinstance(value, str) and isinstance(expected, str)
    ):
        return False
    if operator == "gt":
        return bool(value > expected)
    if operator == "gte":
        return bool(value >= expected)
    if operator == "lt":
        return bool(value < expected)
    return bool(value <= expected)


def choose_condition_edge(
    edges: Sequence[WorkflowEdge], context: Mapping[str, Any]
) -> WorkflowEdge:
    """Select the first matching ordered edge, then the explicit fallback."""
    default = None
    for edge in edges:
        if edge.is_default:
            default = edge
        elif edge.condition is not None and edge.condition.rules:
            combine = all if edge.condition.mode == "all" else any
            if combine(evaluate_rule(rule, context) for rule in edge.condition.rules):
                return edge
    if default is None:
        raise ValueError("Condition has no default edge")
    return default
