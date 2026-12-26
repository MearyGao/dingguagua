"""Liveness probe (no auth)."""

from __future__ import annotations

import os
from typing import Any

from fastapi import APIRouter, Depends, Response

from octop import __version__
from octop.api.deps import get_server

router = APIRouter()


@router.get("", summary="Health check")
async def health(response: Response, server: Any = Depends(get_server)) -> dict[str, Any]:
    """Report availability and the deployed version without requiring sign-in."""
    response.headers["Cache-Control"] = "no-store"
    return {
        "ok": True,
        "started_at": server._started_at,
        "db": server.database_bound,
        "version": __version__,
        "release_id": os.environ.get("DINGGUAGUA_RELEASE_ID", "").strip() or None,
    }
