"""Tests for GitHub Release update compatibility."""

from __future__ import annotations

from typing import Any

from octop.infra.setup import release_updates


def _asset(name: str, digest: str) -> dict[str, str]:
    return {
        "name": name,
        "browser_download_url": f"https://github.com/MearyGao/dingguagua/releases/download/v1.0.7/{name}",
        "digest": f"sha256:{digest}",
    }


def test_parse_release_assets_supports_releases_without_manifest() -> None:
    release: dict[str, Any] = {
        "tag_name": "v1.0.7",
        "html_url": "https://github.com/MearyGao/dingguagua/releases/tag/v1.0.7",
        "prerelease": False,
        "assets": [
            _asset("dingguagua-desktop-windows-amd64-1.0.7.exe", "a" * 64),
            _asset("dingguagua-desktop-darwin-arm64-1.0.7.dmg", "b" * 64),
        ],
    }

    manifest = release_updates._parse_release_assets(release)

    assert manifest is not None
    assert manifest.version == "1.0.7"
    assert manifest.server == {}
    assert manifest.desktop["windows-amd64"]["sha256"] == "a" * 64
    assert manifest.desktop["darwin-arm64"]["name"].endswith(".dmg")


def test_fetch_release_manifests_falls_back_to_release_assets(
    monkeypatch: Any,
) -> None:
    release: dict[str, Any] = {
        "tag_name": "v1.0.7",
        "html_url": "https://github.com/MearyGao/dingguagua/releases/tag/v1.0.7",
        "prerelease": False,
        "draft": False,
        "assets": [
            _asset("dingguagua-desktop-windows-amd64-1.0.7.exe", "a" * 64),
            _asset("dingguagua-desktop-darwin-arm64-1.0.7.dmg", "b" * 64),
        ],
    }
    monkeypatch.setattr(release_updates, "_request_json", lambda url, timeout: [release])

    manifests = release_updates.fetch_release_manifests()

    assert [manifest.version for manifest in manifests] == ["1.0.7"]
