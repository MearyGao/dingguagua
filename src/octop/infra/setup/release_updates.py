"""Read the canonical Dingguagua GitHub Release update catalog."""

from __future__ import annotations

import hashlib
import json
import urllib.request
from dataclasses import dataclass
from typing import Any

from packaging.version import InvalidVersion, Version

_REPOSITORY = "MearyGao/dingguagua"
_RELEASES_API = f"https://api.github.com/repos/{_REPOSITORY}/releases?per_page=100"
_MANIFEST_NAME = "dingguagua-update-manifest.json"
_USER_AGENT = "dingguagua-updater/1.0"


@dataclass(frozen=True)
class ReleaseManifest:
    version: str
    tag: str
    prerelease: bool
    release_url: str
    notes: str | None
    server: dict[str, str]
    desktop: dict[str, dict[str, str]]


def _request_json(url: str, timeout: float) -> Any:
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/vnd.github+json", "User-Agent": _USER_AGENT},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def _manifest_asset(release: dict[str, Any]) -> dict[str, Any] | None:
    assets = release.get("assets")
    if not isinstance(assets, list):
        return None
    for asset in assets:
        if isinstance(asset, dict) and asset.get("name") == _MANIFEST_NAME:
            return asset
    return None


def _valid_asset(asset: Any) -> bool:
    if not isinstance(asset, dict):
        return False
    url = asset.get("url")
    digest = asset.get("sha256")
    name = asset.get("name")
    return (
        isinstance(url, str)
        and url.startswith(f"https://github.com/{_REPOSITORY}/releases/download/")
        and isinstance(name, str)
        and len(name) > 3
        and isinstance(digest, str)
        and len(digest) == 64
        and all(char in "0123456789abcdefABCDEF" for char in digest)
    )


def _parse_manifest(payload: Any, release: dict[str, Any]) -> ReleaseManifest | None:
    if not isinstance(payload, dict):
        return None
    version = payload.get("version")
    tag = payload.get("tag")
    release_url = payload.get("release_url")
    server = payload.get("server")
    desktop = payload.get("desktop")
    if not all(isinstance(value, str) and value for value in (version, tag, release_url)):
        return None
    version_text = str(version)
    tag_text = str(tag)
    release_url_text = str(release_url)
    try:
        if Version(version_text) != Version(str(release.get("tag_name", "")).removeprefix("v")):
            return None
    except InvalidVersion:
        return None
    if not isinstance(server, dict) or not _valid_asset(server):
        return None
    if not isinstance(desktop, dict) or any(
        not _valid_asset(desktop.get(platform)) for platform in ("windows-amd64", "darwin-arm64")
    ):
        return None
    return ReleaseManifest(
        version=version_text,
        tag=tag_text,
        prerelease=bool(release.get("prerelease")),
        release_url=release_url_text,
        notes=release.get("body") if isinstance(release.get("body"), str) else None,
        server=server,
        desktop=desktop,
    )


def _release_asset(release: dict[str, Any], prefix: str, suffix: str) -> dict[str, str] | None:
    assets = release.get("assets")
    if not isinstance(assets, list):
        return None
    for asset in assets:
        if not isinstance(asset, dict):
            continue
        name = asset.get("name")
        url = asset.get("browser_download_url")
        digest = asset.get("digest")
        if (
            isinstance(name, str)
            and name.startswith(prefix)
            and name.endswith(suffix)
            and isinstance(url, str)
            and isinstance(digest, str)
            and digest.startswith("sha256:")
        ):
            return {
                "name": name,
                "url": url,
                "sha256": digest.removeprefix("sha256:"),
            }
    return None


def _parse_release_assets(release: dict[str, Any]) -> ReleaseManifest | None:
    tag = release.get("tag_name")
    if not isinstance(tag, str):
        return None
    version = tag.removeprefix("v")
    try:
        Version(version)
    except InvalidVersion:
        return None
    desktop = {
        "windows-amd64": _release_asset(release, "dingguagua-desktop-windows-amd64-", ".exe"),
        "darwin-arm64": _release_asset(release, "dingguagua-desktop-darwin-arm64-", ".dmg"),
    }
    if any(asset is None for asset in desktop.values()):
        return None
    return ReleaseManifest(
        version=version,
        tag=tag,
        prerelease=bool(release.get("prerelease")),
        release_url=str(release.get("html_url", "")),
        notes=release.get("body") if isinstance(release.get("body"), str) else None,
        server={},
        desktop={key: value for key, value in desktop.items() if value is not None},
    )


def fetch_release_manifests(timeout: float = 10) -> list[ReleaseManifest]:
    """Fetch and validate the latest stable and prerelease manifests."""
    releases = _request_json(_RELEASES_API, timeout)
    if not isinstance(releases, list):
        raise ValueError("GitHub releases response was not a list")
    usable = [
        release for release in releases if isinstance(release, dict) and not release.get("draft")
    ]
    selected_releases = []
    for prerelease in (False, True):
        selected = next(
            (item for item in usable if bool(item.get("prerelease")) is prerelease), None
        )
        if selected is not None:
            selected_releases.append(selected)
    manifests: list[ReleaseManifest] = []
    for release in selected_releases:
        asset = _manifest_asset(release)
        if asset is None or not isinstance(asset.get("browser_download_url"), str):
            fallback = _parse_release_assets(release)
            if fallback is not None:
                manifests.append(fallback)
            continue
        raw = _request_json(str(asset["browser_download_url"]), timeout)
        manifest = _parse_manifest(raw, release)
        if manifest is not None:
            manifests.append(manifest)
    manifests.sort(key=lambda item: Version(item.version), reverse=True)
    return manifests


def fetch_server_wheel(version: str, timeout: float = 30) -> tuple[bytes, str]:
    """Download the versioned server wheel and verify its manifest digest."""
    for manifest in fetch_release_manifests(timeout):
        if manifest.version != version:
            continue
        asset = manifest.server
        if not asset:
            continue
        request = urllib.request.Request(asset["url"], headers={"User-Agent": _USER_AGENT})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            content = response.read()
        if hashlib.sha256(content).hexdigest().lower() != asset["sha256"].lower():
            raise ValueError("server wheel SHA-256 did not match the release manifest")
        return content, asset["name"]
    raise LookupError(f"version {version} has no server wheel in GitHub Releases")
