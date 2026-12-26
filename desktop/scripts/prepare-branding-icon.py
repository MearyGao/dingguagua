"""Replace packaged desktop icon resources with the published brand PNG."""

from __future__ import annotations

import os
import re
import subprocess
import tempfile
import urllib.request
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
RESOURCES = ROOT / "desktop" / "src" / "resources"
MAX_IMAGE_BYTES = 2 * 1024 * 1024


def main() -> None:
    url = os.environ["BRANDING_URL"]
    revision = os.environ["BRANDING_REVISION"]
    platform = os.environ["BRANDING_PLATFORM"]
    if not re.fullmatch(r"[0-9a-f]{20}", revision):
        raise SystemExit("invalid branding revision")
    if platform not in {"darwin-arm64", "darwin-amd64", "windows-amd64", "windows-arm64"}:
        raise SystemExit(f"unsupported branded installer platform: {platform}")
    if not url.startswith(("https://", "http://")):
        raise SystemExit("branding image URL must use HTTP or HTTPS")

    request = urllib.request.Request(url, headers={"Accept": "image/png"})
    with urllib.request.urlopen(request, timeout=30) as response:
        if response.headers.get_content_type() != "image/png":
            raise SystemExit("branding endpoint did not return PNG")
        data = response.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise SystemExit("branding PNG exceeds 2 MiB")

    with Image.open(BytesIO(data), formats=("PNG",)) as source:
        if (
            source.width != source.height
            or max(source.size) > 4096
            or getattr(source, "is_animated", False)
        ):
            raise SystemExit("branding PNG must be static, square, and at most 4096 × 4096")
        image = ImageOps.exif_transpose(source).convert("RGBA").resize(
            (1024, 1024), Image.Resampling.LANCZOS
        )
        if not image.getbbox():
            raise SystemExit("branding PNG is empty")
        image.save(RESOURCES / "icon.png", format="PNG")
        if platform.startswith("windows-"):
            image.save(RESOURCES / "icon.ico", format="ICO", sizes=[
                (16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)
            ])
        else:
            with tempfile.TemporaryDirectory(prefix="octop-iconset-") as temp:
                iconset = Path(temp) / "dingguagua.iconset"
                iconset.mkdir()
                for size in (16, 32, 64, 128, 256, 512):
                    image.resize((size, size), Image.Resampling.LANCZOS).save(
                        iconset / f"icon_{size}x{size}.png"
                    )
                    if size <= 256:
                        image.resize((size * 2, size * 2), Image.Resampling.LANCZOS).save(
                            iconset / f"icon_{size}x{size}@2x.png"
                        )
                subprocess.run(
                    ["iconutil", "-c", "icns", str(iconset), "-o", str(RESOURCES / "icon.icns")],
                    check=True,
                )


if __name__ == "__main__":
    main()
