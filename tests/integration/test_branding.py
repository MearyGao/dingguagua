"""The login surface is public. Changing it needs app_config."""

from html import escape
from io import BytesIO
from pathlib import Path
from random import Random

from PIL import Image

from octop.api.app import _LOGO_FILES, _branded_asset, _branded_dashboard
from octop.infra.branding import MAX_BYTES

ADMIN = "/api/admin/app-config/branding"
PUBLIC = "/api/branding"
DEFAULT = {
    "mark": False,
    "mascot": False,
    "desktop": False,
    "use_mark": False,
    "revision": "",
    "show_version": False,
    "page_title": "",
    "light": False,
    "dark": False,
}


def png(width=100, height=100, *, animated=False):
    output = BytesIO()
    frames = [Image.new("RGB", (width, height), "red")] if animated else []
    Image.new("RGB", (width, height), "blue").save(
        output, "PNG", save_all=animated, append_images=frames
    )
    return output.getvalue()


async def test_before_setup(app_client):
    client, _, _home = app_client
    assert (await client.get(PUBLIC)).json() == DEFAULT
    assert (await client.get(PUBLIC + "/manifest.webmanifest")).status_code == 200
    assert (await client.get(PUBLIC + "/image?slot=mark")).status_code == 404
    assert (await client.put(ADMIN, data={"show_version": "false"})).status_code == 503


async def test_public_page_title_and_logo_updates_are_independent(env, tmp_path):
    client, server, admin = env
    index = tmp_path / "index.html"
    index.write_text("<title>鼎呱呱</title>", encoding="utf-8")

    async def save(**kwargs):
        response = await client.put(ADMIN, headers=admin, **kwargs)
        assert response.status_code == 200, response.text
        assert (await client.get(PUBLIC)).json() == response.json()
        return response.json()

    title = '研发中心 & </title><script>alert("X")</script>'
    fields = {"show_version": "false"}
    view = await save(data={**fields, "page_title": f"  {title}  "})
    assert view == {**DEFAULT, "page_title": title}
    assert _branded_dashboard(index, server).body.decode() == f"<title>{escape(title)}</title>"

    # Old clients omit page_title. Title-only changes keep image URLs stable.
    manifest = await client.get(PUBLIC + "/manifest.webmanifest")
    assert manifest.json()["name"] == title
    assert manifest.json()["icons"][0]["src"] == "../../pwa-192.png"
    uploaded = await save(data=fields, files={"mark": ("icon.png", png())})
    assert uploaded["page_title"] == title and uploaded["revision"]
    updated = await save(data={**fields, "page_title": "星" * 64})
    assert updated == {**uploaded, "page_title": "星" * 64}
    cleared = await save(data={**fields, "page_title": ""}, files={"clear": (None, "dark")})
    assert cleared == {**uploaded, "page_title": ""}
    assert await save(data={**fields, "page_title": title, "reset": "true"}) == view
    assert await save(data={**fields, "reset": "true"}) == view
    assert await save(data={**fields, "page_title": ""}) == DEFAULT
    assert _branded_dashboard(index, server) is None


async def test_mascot_upload_and_clear_leave_the_logo_and_name_independent(env):
    client, _, admin = env
    fields = {"show_version": "false", "page_title": "团队助手"}
    response = await client.put(
        ADMIN,
        headers=admin,
        data=fields,
        files={"mark": ("icon.png", png()), "mascot": ("assistant.png", png(480, 720))},
    )
    assert response.status_code == 200, response.text
    view = (await client.get(PUBLIC)).json()
    assert view["page_title"] == fields["page_title"]
    assert view["mark"] and view["mascot"]
    mark = await client.get(PUBLIC + "/image?slot=mark")
    mascot = await client.get(PUBLIC + "/image?slot=mascot")
    assert mascot.status_code == 200
    assert mascot.headers["content-type"] == "image/png"
    with Image.open(BytesIO(mascot.content)) as image:
        assert image.size == (480, 720)
    assert mascot.content != mark.content

    response = await client.put(
        ADMIN, headers=admin, data={"show_version": "false", "clear": "mascot"}
    )
    assert response.status_code == 200, response.text
    assert response.json() == {**view, "mascot": False, "revision": response.json()["revision"]}
    assert (await client.get(PUBLIC + "/image?slot=mascot")).status_code == 404
    assert (await client.get(PUBLIC + "/image?slot=mark")).content == mark.content


async def test_desktop_icon_upload_is_independent_from_the_web_logo(env):
    client, _, admin = env
    response = await client.put(
        ADMIN,
        headers=admin,
        data={"show_version": "false"},
        files={"mark": ("logo.png", png()), "desktop": ("desktop.png", png())},
    )
    assert response.status_code == 200, response.text
    view = response.json()
    assert view["mark"] is True
    assert view["desktop"] is True
    mark = await client.get(PUBLIC + "/image?slot=mark")
    desktop = await client.get(PUBLIC + "/image?slot=desktop")
    assert mark.status_code == desktop.status_code == 200
    assert mark.headers["content-type"] == desktop.headers["content-type"] == "image/png"
    assert mark.content != desktop.content

    response = await client.put(
        ADMIN, headers=admin, data={"show_version": "false"}, files={"clear": (None, "desktop")}
    )
    assert response.status_code == 200
    assert response.json()["mark"] is True
    assert response.json()["desktop"] is False
    default_desktop = await client.get(PUBLIC + "/image?slot=desktop")
    assert default_desktop.status_code == 200
    assert default_desktop.content != desktop.content
    default_icon = (
        Path(__file__).resolve().parents[2] / "src/octop/dashboard/desktop-icon-default.png"
    )
    assert default_desktop.content == default_icon.read_bytes()
    assert (await client.get(PUBLIC + "/image?slot=mark")).status_code == 200


async def test_invalid_page_title_does_not_publish_other_changes(env):
    client, _, admin = env
    for title in ("A" * 65, "two\nlines", "null\x00byte"):
        response = await client.put(
            ADMIN,
            headers=admin,
            data={"page_title": title, "show_version": "false"},
            files={"mark": ("icon.png", png())},
        )
        assert response.status_code == 400
        assert response.json()["error"]["details"]["slot"] == "page_title"
        assert (await client.get(PUBLIC)).json() == DEFAULT


async def test_permissions_and_publication(env_admin_alice, tmp_path):
    client, server, admin, alice = env_admin_alice
    for headers, status in (({}, 401), (alice, 403)):
        assert (
            await client.put(ADMIN, headers=headers, data={"show_version": "false"})
        ).status_code == status
    assert (await client.get(PUBLIC + "/image?slot=jwt")).status_code == 422

    async def save(**kwargs):
        response = await client.put(ADMIN, headers=admin, **kwargs)
        assert response.status_code == 200, response.text
        assert response.json() == (await client.get(PUBLIC)).json()
        return response.json()

    hidden = {"show_version": "false"}
    assert await save(data=hidden) == {**DEFAULT, "show_version": False}
    view = await save(
        data=hidden, files={"mark": ("icon.png", png()), "dark": ("dark.png", png(1506, 578))}
    )
    assert view["dark"] and not view["light"] and view["revision"]
    assert (await client.get(ADMIN + "/archive", headers=admin)).status_code == 404
    index = tmp_path / "index.html"
    index.write_text(
        '<img src="/prefix/logo_horizontal_white.svg"><img src="/prefix/logo_horizontal_dark.svg"><link href="/prefix/manifest.json">'
    )
    assert len(_LOGO_FILES) == 11
    for slot in _LOGO_FILES.values():
        asset = _branded_asset(slot, server)
        if slot == "light":
            assert asset is None
        else:
            assert asset is not None and asset.media_type == "image/png"
    html = _branded_dashboard(index, server).body
    assert b"/prefix/api/branding/image?slot=dark" in html
    assert b"/prefix/logo_horizontal_dark.svg" in html
    assert b"/prefix/api/branding/manifest.webmanifest" in html

    manifest = (await client.get(PUBLIC + "/manifest.webmanifest")).json()
    for icon in manifest["icons"]:
        assert view["revision"] in icon["src"]
        url = PUBLIC + "/" + icon["src"]
        res = await client.get(url)
        assert res.headers["content-type"] == "image/png"
        size = int(icon["sizes"].split("x")[0])
        assert Image.open(BytesIO(res.content)).size == (size, size)
        assert (
            await client.get(url, headers={"If-None-Match": res.headers["etag"]})
        ).status_code == 304

    assert await save(data={"show_version": "true"}) == {**view, "show_version": True}
    published = await client.get(PUBLIC + "/image?slot=dark")
    assert published.status_code == 200
    assert Image.open(BytesIO(published.content)).size == (753, 289)
    cleared = await save(data={**hidden, "clear": "dark"})
    assert cleared["revision"] != view["revision"] and not cleared["dark"]
    assert (await client.get(PUBLIC + "/image?slot=dark")).status_code == 404
    assert await save(data={**hidden, "reset": "true"}) == {**DEFAULT, "show_version": False}
    assert (await client.get(PUBLIC + "/image?slot=mark")).status_code == 404
    assert _branded_asset("mark", server) is None


async def test_rejected_uploads_do_not_publish(env):
    client, _, admin = env
    for binary in (
        b"<svg/>",
        b"x" * (MAX_BYTES + 1),
        png(4097, 1),
        png(753, 289, animated=True),
        png(753, 289)[:30],
    ):
        result = await client.put(
            ADMIN,
            headers=admin,
            data={"show_version": "false"},
            files={"mark": ("m.png", png()), "light": ("x.png", binary)},
        )
        assert result.status_code == 400, result.text
        assert (await client.get(PUBLIC)).json() == DEFAULT


async def test_independent_slots_and_optional_reuse(env, tmp_path):
    client, server, admin = env
    index = tmp_path / "index.html"
    index.write_text(
        '<img src="/logo_horizontal_dark.png"><img src="/logo_horizontal_white.png"><link href="/favico.svg"><link href="/manifest.json">'
    )

    async def save(**fields):
        files = {
            slot: (slot + ".png", fields.pop(slot))
            for slot in ("mark", "light", "dark")
            if slot in fields
        }
        response = await client.put(
            ADMIN, headers=admin, data={"show_version": "false", **fields}, files=files
        )
        assert response.status_code == 200, response.text
        return response.json()

    mark = await save(mark=png())
    assert mark["mark"] and not mark["use_mark"]
    assert _branded_asset("light", server) is _branded_asset("dark", server) is None
    assert _branded_dashboard(index, server).body.count(b"logo_horizontal") == 2

    reused = await save(use_mark="true")
    assert reused["revision"] != mark["revision"]
    assert _branded_asset("light", server).body == _branded_asset("mark", server).body
    assert await save(use_mark="false") == mark

    # Clear only the main icon, retain a custom wordmark and leave the favicon built in.
    light = await save(light=png(753, 289), clear="mark")
    assert light["light"] and not light["mark"] and not light["dark"]
    assert _branded_asset("mark", server) is None
    assert _branded_asset("dark", server) is None
    html = _branded_dashboard(index, server).body
    assert b"slot=light" in html and b"/favico.svg" in html and b"/manifest.json" in html
    assert all(
        "image?" not in icon["src"]
        for icon in (await client.get(PUBLIC + "/manifest.webmanifest")).json()["icons"]
    )
    original = _branded_asset("light", server).body
    await save(mark=png(), dark=png(753, 289))
    assert _branded_asset("light", server).body == original
    assert await save(reset="true") == DEFAULT
    assert (await save(dark=png(753, 289)))["dark"]
    assert await save(clear="dark") == DEFAULT


async def test_wordmarks_match_built_in_canvases_even_for_large_pngs(env):
    client, _, admin = env
    public = Path(__file__).resolve().parents[2] / "dashboard" / "public"
    with Image.open(public / "logo_horizontal_dark.png") as source:
        size = source.size
    with Image.open(public / "logo_horizontal_white.png") as source:
        assert source.size == size
    raw = BytesIO()
    Image.frombytes("RGB", size, Random(42).randbytes(size[0] * size[1] * 3)).save(raw, "PNG")
    assert len(raw.getvalue()) > 512 * 1024
    result = await client.put(
        ADMIN,
        headers=admin,
        data={"show_version": "true"},
        files={"light": ("large.png", raw.getvalue())},
    )
    assert result.status_code == 200
    image = await client.get(PUBLIC + "/image?slot=light")
    assert len(image.content) <= 512 * 1024
    assert Image.open(BytesIO(image.content)).size == size


async def test_bad_ratios_are_rejected_before_publishing(env):
    client, _, admin = env
    stored = await client.put(
        ADMIN, headers=admin, data={"show_version": "true"}, files={"mark": ("icon.png", png())}
    )
    assert stored.status_code == 200
    for slot, width, height in (
        ("mark", 640, 960),
        ("mark", 100, 99),
        ("mark", 500, 100),
        ("light", 200, 100),
        ("dark", 500, 100),
        ("light", 753, 288),
        ("dark", 754, 289),
        ("light", 300, 300),
    ):
        result = await client.put(
            ADMIN,
            headers=admin,
            data={"show_version": "false"},
            files={slot: ("poster.png", png(width, height))},
        )
        assert result.status_code == 400
        details = result.json()["error"]["details"]
        assert details["slot"] == slot
        assert f"{width} × {height}" in details["detail"]
        assert (await client.get(PUBLIC)).json() == stored.json()

    # EXIF rotation changes which edge is the width.
    buf = BytesIO()
    image = Image.new("RGB", (753, 289), "red")
    exif = Image.Exif()
    exif[274] = 6
    image.save(buf, "JPEG", exif=exif)
    result = await client.put(
        ADMIN,
        headers=admin,
        data={"show_version": "false"},
        files={"light": ("rotated.jpg", buf.getvalue())},
    )
    assert result.status_code == 400 and "289 × 753" in result.json()["error"]["details"]["detail"]
    assert (await client.get(PUBLIC)).json() == stored.json()
